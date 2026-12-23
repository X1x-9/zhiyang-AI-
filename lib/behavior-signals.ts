import type { PlanDocument } from "./plan-engine";
import type { SpaceMinutes } from "./space";
import type { WorkoutRecord } from "./workout";
import { hasFoodConflict, mentionedFoods, type FoodKey } from "./food-rules";
import { menuById } from "./meal-planner";

type Removed = { food: string; count: number };
export type MealFeedback = { removed: Removed[]; campusChoices: number };
export type TrainingFeedback = { days: number; from: SpaceMinutes; to: SpaceMinutes };
export type HabitHints = { food: MealFeedback; training: TrainingFeedback | null };

const foodLabels: Partial<Record<FoodKey, string>> = {
  oats: "燕麦", pork: "猪肉", chicken: "鸡肉", beef: "牛肉", fish: "鱼", shell: "虾", tofu: "豆腐",
  egg: "鸡蛋", yogurt: "酸奶", milk: "牛奶", soymilk: "豆浆", mung: "绿豆", potato: "土豆", corn: "玉米",
  broccoli: "西兰花", apple: "苹果", banana: "香蕉", spinach: "菠菜", mushroom: "蘑菇", tomato: "番茄",
};

// Only an explicit switch or a named meal revision is evidence. Regeneration alone
// (including a model choice) and a missing log are not user feedback.
export function summarizeChoices(input: PlanDocument[]): MealFeedback {
  const plans = [...input].sort((a,b) => b.version - a.version).slice(0, 8);
  const frequencies = new Map<string, number>();
  let campusChoices = 0;
  for (const plan of plans) {
    const previous = plans.find(x => x.version === plan.revision?.basedOnVersion);
    const selected = plan.diet.decision;
    const request = plan.revision?.request ?? "";
    const explicit = selected?.selectedBy === "user";
    if (!previous || !selected || (!explicit && !/换|改为|改成|不想吃|不要吃/.test(request))) continue;
    const removed = new Set<string>();
    const menus = plan.diet.meals.filter(m => m.label !== "加餐").map(m => menuById.get(m.recipeId ?? ""));
    if (explicit && menus.length >= 3 && menus.every(r => r?.channel === "campus")) campusChoices++;
    for (const next of plan.diet.meals) {
      if (!explicit && !request.includes(next.label)) continue;
      const before = previous.diet.meals.find(x => x.label === next.label);
      const oldIngredients = menuById.get(before?.recipeId ?? "")?.ingredients ?? [];
      const ingredients = menuById.get(next.recipeId ?? "")?.ingredients;
      if (!ingredients) continue;
      for (const key of oldIngredients) {
        const name = foodLabels[key];
        if (name && !ingredients.includes(key) && !hasFoodConflict({ excluded: selected.blocked }, mentionedFoods(name))) removed.add(name);
      }
    }
    for (const food of removed) frequencies.set(food, (frequencies.get(food) ?? 0) + 1);
  }
  return {
    removed: [...frequencies].filter(([, count]) => count >= 2).map(([food, count]) => ({ food, count }))
      .sort((a,b) => b.count - a.count).slice(0, 3),
    campusChoices,
  };
}

export function summarizeTraining(records: WorkoutRecord[], minutes: SpaceMinutes | "", todayKey: string): TrainingFeedback | null {
  if (minutes !== "25" && minutes !== "40") return null;
  const days = new Set(records.filter(r => r.dateKey < todayKey && r.minutes === Number(minutes) &&
    r.steps.some(Boolean) && !r.steps.every(Boolean) && !r.completedAt).map(r => r.dateKey));
  return days.size >= 2 ? { days: days.size, from: minutes, to: minutes === "40" ? "25" : "15" } : null;
}
