import { hasFoodConflict, mealRules, mentionedFoods, type FoodKey } from "./food-rules";
import { budgetOf, fitsScene, menuById, priceKey, type MenuOption } from "./meal-planner";
import type { PlanDocument, PlanMeal } from "./plan-engine";
import type { SpaceProfile } from "./space";
import type { AdjustmentMeal, DynamicPlanAdjustment } from "./plan-adjustment";

const stale = "用餐条件已改变，请按当前资料重新生成计划。";
export function menuProblem(plan: PlanDocument, profile: SpaceProfile | null): string | null {
  if (!profile) return "请先保存个人资料，再生成计划。";
  if (plan.diet.notice) return plan.diet.notice;
  const rules = mealRules(profile, plan.revisionState?.diet?.extraAvoid ?? "");
  if (rules.unknown.length) return "暂时无法确认忌口范围，请先核对我的空间里的食材名称。";
  const budget = budgetOf(profile);
  const decision = plan.diet.decision;
  if (!decision) {
    // Legacy snapshots contain prose only. Do not certify them against new constraints.
    return rules.excluded.length || budget !== null || (profile.dining && profile.dining.scene !== "auto")
      ? "历史版本缺少食材或价格明细，请按当前资料重新生成。" : null;
  }
  const currentRules = { excluded: Array.from(new Set([...rules.excluded, ...decision.blocked])) };
  if (!decision.options.length || decision.priceKey !== priceKey(profile)) return stale;
  if (decision.city !== undefined && decision.city !== profile.city.trim()) return "所在城市已变化，请重新生成计划以更新价格。";
  const selected = decision.options.find(o => o.id === decision.selected);
  if (!selected || !plan.diet.meals.length || !sameMenu(plan.diet.meals, selected)) return stale;
  if (budget !== decision.budget || rules.excluded.some(k => !decision.blocked.includes(k))) return stale;
  if (decision.swaps?.some(m => {
    const recipe = menuById.get(m.recipeId);
    return !recipe || !fitsScene(profile, recipe) || hasFoodConflict(currentRules, recipe.ingredients);
  })) return stale;
  for (const option of decision.options) {
    let total = 0;
    for (const meal of option.meals) {
      const recipe = menuById.get(meal.recipeId);
      if (!recipe || !fitsScene(profile, recipe) || recipe.title !== meal.title) return stale;
      if (hasFoodConflict(currentRules, [...recipe.ingredients, ...mentionedFoods(meal.title + " " + meal.detail + " " + meal.swap)])) {
        return "候选餐食与当前忌口冲突，请重新生成。";
      }
      if (budget !== null) {
        if (meal.cost === null || meal.cost < 0 || !Number.isFinite(meal.cost)) return stale;
        total += Math.round(meal.cost * 100);
      }
    }
    if (budget !== null && (total > Math.round(budget * 100) || option.cost !== total / 100)) return stale;
  }
  return null;
}

function sameMenu(meals: PlanMeal[], option: MenuOption) {
  return meals.length === option.meals.length && meals.every((m, i) => {
    const other = option.meals[i];
    return m.recipeId === other.recipeId && m.title === other.title && m.label === other.label &&
      m.detail === other.detail && m.swap === other.swap && m.cost === other.cost;
  });
}

export function visiblePlan(plan: PlanDocument | null, profile: SpaceProfile | null): PlanDocument | null {
  if (!plan) return null;
  const problem = menuProblem(plan, profile);
  if (!problem) return plan;
  return {
    ...plan,
    diet: { meals: [], avoidNote: problem, budgetNote: "", notice: problem },
    agent: null,
    coaching: undefined,
    revision: undefined,
  };
}

export function withoutOneTime(profile: SpaceProfile) {
  const d = profile.dining;
  if (!d || !d.memories.some(item => item.scope === "once")) return profile;
  return { ...profile, dining: { ...d, memories: d.memories.filter(item => item.scope !== "once") } };
}

export function conflictInText(plan: PlanDocument, text: string) {
  const decision = plan.diet.decision;
  return Boolean(decision && hasFoodConflict({ excluded: decision.blocked }, mentionedFoods(text)));
}

export function allowedSwaps(plan: PlanDocument, label: string, ingredients: FoodKey[]) {
  const decision = plan.diet.decision;
  if (!decision) return [];
  const original = plan.diet.meals.find(m => m.label === label);
  if (!original) return [];
  return [...decision.options.flatMap(o => o.meals), ...(decision.swaps ?? [])].filter(m => {
    if (m.label !== label || m.title === original.title) return false;
    const recipe = menuById.get(m.recipeId);
    if (!recipe || hasFoodConflict({ excluded: decision.blocked }, recipe.ingredients) ||
      !ingredients.every(k => recipe.ingredients.includes(k))) return false;
    // Replacing a single meal must not use savings already allocated to another meal.
    return decision.budget === null || (original.cost != null && m.cost !== null && m.cost <= original.cost);
  });
}

export function adjustmentProblem(plan: PlanDocument, adjustment: DynamicPlanAdjustment): string | null {
  if (plan.diet.notice || plan.version !== adjustment.baseVersion) return stale;
  const check = (m: AdjustmentMeal) => {
    if (conflictInText(plan, [m.title, m.detail, m.swap, m.change].join(" "))) return false;
    const original = plan.diet.meals.find(x => x.label === m.label);
    if (!original) return false;
    if (m.title === original.title && m.swap === original.swap && m.detail.startsWith(original.detail)) return true;
    return allowedSwaps(plan, m.label, []).some(x => m.title === x.title && m.detail === x.detail && m.swap === x.swap);
  };
  return [...adjustment.remainingToday, ...adjustment.nextDayMeals].every(check) ? null :
    "临时调整与已核对的配料或预算不一致，请重新确认。";
}
