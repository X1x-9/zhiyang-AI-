import { tool } from "ai";
import { z } from "zod";
import type { PlanAgentToolLog } from "./plan-engine";
import { hasFoodConflict, mentionedFoods } from "./food-rules";
import { costLabel, menuById, type DietDecision } from "./meal-planner";

export function makeMenuTools(decision: DietDecision, logs: PlanAgentToolLog[]) {
  let compared = false;
  let chosen: string | undefined;
  const log = (name: string, ok: boolean, summary: string) => {
    logs.push({ name, status: ok ? "OK" : "REJECTED", summary });
  };
  const options = decision.options;
  const idSchema = z.object({ id: z.string().min(1).max(2).describe("对比结果中的候选编号") });
  const validated = (id: string) => options.find(o => o.id === id && o.meals.length &&
    (decision.budget === null || (o.cost !== null && o.cost <= decision.budget)) &&
    o.meals.every(m => {
      const recipe = menuById.get(m.recipeId);
      return recipe && !hasFoodConflict({ excluded: decision.blocked }, recipe.ingredients);
    }));
  const tools = {
    getUserPreferences: tool({
      description: "读取用户已确认的饮食约束、偏好、场景、预算。不能修改记忆。",
      inputSchema: z.object({}),
      execute: async () => {
        log("getUserPreferences", true, decision.scene + " · " + decision.constraints.length + " 项条件");
        return { constraints: decision.constraints, budget: decision.budget, excluded: decision.excluded };
      },
    }),
    searchMealCandidates: tool({
      description: "在本次已通过筛选的组合中，查找某餐可选的菜品及其完整方案编号。",
      inputSchema: z.object({ label: z.enum(["早餐", "午餐", "加餐", "晚餐"]) }),
      execute: async ({ label }) => {
        const items = options.flatMap(o => o.meals.filter(m => m.label === label).map(m => ({ id: o.id, title: m.title, cost: m.cost })));
        log("searchMealCandidates", true, label + " · " + items.length + " 个选项");
        return items;
      },
    }),
    checkMealConflicts: tool({
      description: "检查指定候选中是否含已排除的食材。不能判断商家的实际配料和交叉接触。",
      inputSchema: idSchema,
      execute: async ({ id }) => {
        const ok = Boolean(validated(id));
        log("checkMealConflicts", ok, ok ? id + " 已通过已知配料检查" : "未知编号或条件冲突");
        return { accepted: ok };
      },
    }),
    estimateDailyCost: tool({
      description: "查询候选的分餐参考费用及每日合计，缺价时返回 null，不得自行估价。",
      inputSchema: idSchema,
      execute: async ({ id }) => {
        const option = validated(id);
        log("estimateDailyCost", Boolean(option), option ? id + " · " + costLabel(option.cost) : "未找到合规方案");
        return option ? { total: option.cost, meals: option.meals.map(m => ({ label: m.label, cost: m.cost })) } : { error: "未知编号" };
      },
    }),
    compareMealPlans: tool({
      description: "对比本次已通过限制筛选的全天候选，含各餐菜名、估算费用和营养。先比较再选。",
      inputSchema: z.object({}),
      execute: async () => {
        compared = true;
        log("compareMealPlans", true, "比较 " + options.length + " 套组合，排除 " + decision.excluded + " 个冲突餐食");
        return { constraints: decision.constraints, budget: decision.budget,
          options: options.map(o => ({ id: o.id, label: o.label, cost: o.cost, kcal: o.energy, proteinG: o.protein,
            meals: o.meals.map(m => ({ label: m.label, title: m.title, cost: m.cost })), reasons: o.reasons })) };
      },
    }),
    chooseMealPlan: tool({
      description: "只可从 compareMealPlans 返回的完整候选中选择一次，不能改份量和数字。失败可修正后重试。",
      inputSchema: idSchema,
      execute: async ({ id }) => {
        const option = validated(id);
        if (!compared || !option || chosen) {
          const reason = !compared ? "请先比较候选" : chosen ? "已选定，不能重复覆盖" : "没有这个合规候选";
          log("chooseMealPlan", false, reason);
          return { accepted: false, reason };
        }
        chosen = id;
        log("chooseMealPlan", true, id + " · " + option.label + " · " + costLabel(option.cost));
        return { accepted: true, id, reasons: option.reasons };
      },
    }),
  };
  return { tools, choice: () => chosen, conflicts: (note: string) =>
    hasFoodConflict({ excluded: decision.blocked }, mentionedFoods(note.replace(/一方面|另一方面|下面|全面|里面|前面|上面|后面|面向|面临|方面/g, ""))) };
}
