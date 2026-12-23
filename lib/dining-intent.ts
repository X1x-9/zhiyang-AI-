import { addMemory, diningDefaults, maxMemories, type DiningScene, type FoodMemory } from "./dining";
import { mentionedFoods, readAvoidance } from "./food-rules";
import type { SpaceProfile } from "./space";

export type DiningIntent = {
  scene?: DiningScene;
  budget?: string;
  vegetarian?: boolean;
  allergies: string[];
  exclusions: string[];
  memories: FoodMemory[];
  uncertain: string[];
};
const trimItem = (s: string) => s.replace(/^(我对|对|吃|喝|选|用|含有|含|的|任何|有点|买)/, "").replace(/(的食物|就行|食品|了|吧|啦|的|过敏症|过敏反应|菜品|为主|一些|一点|都行|都不行|不能碰)$/, "").trim();
export function addFinding(intent: DiningIntent, value: string, kind: "allergy" | FoodMemory["kind"], scope: FoodMemory["scope"]) {
  for (const token of value.split(/[、和与及或/]/g)) {
    const food = trimItem(token);
    if (!food || food.length > 30 || !mentionedFoods(food).length || readAvoidance(food).unknown.length) {
      if (food && !intent.uncertain.includes(food)) intent.uncertain.push(food);
      continue;
    }
    if (kind === "allergy" || (kind === "avoid" && scope === "always")) {
      const list = kind === "allergy" ? intent.allergies : intent.exclusions;
      if (!list.includes(food)) list.push(food);
    } else if (!intent.memories.some(m => m.food === food)) intent.memories.push({ food, kind, scope });
  }
}

/** Recognizes high-confidence phrases without a model. Nothing is persisted by parsing. */
export function parseDiningText(raw: string): DiningIntent {
  const text = raw.normalize("NFKC").replace(/\s+/g, "");
  const intent: DiningIntent = { allergies: [], exclusions: [], memories: [], uncertain: [] };
  const clauses = text.split(/[,。!！?？;但]|而且|另外|同时/).filter(Boolean);
  for (const clause of clauses) {
    const scope = /这周|本周|这星期/.test(clause) ? "week" : /这次|本次|今天|下次|这一餐|明天/.test(clause) ? "once" : "always";
    if (/不过敏|没有.*过敏|没.*过敏|并非|不是.*过敏|不用避开|没有忌口|不过敏|不忌口|预算不限|没预算限制/.test(clause)) {
      intent.uncertain.push(clause);
      continue;
    }
    const amount = clause.match(/(?:预算|不超过|上限|每天|一天|控制在|最多|花费|不多于)[为是约:¥￥]*(\d{1,4}(?:\.\d{1,2})?)(?:元|块|以内|$)/);
    if (amount && Number(amount[1]) <= 1000) intent.budget = amount[1];
    if (/(?:不|别|没有|没法|不能|无法|不方便|不想).{0,3}(?:开火|做饭|做菜|下厨|厨房|烹饪)/.test(clause)) {
      if (!intent.scene || intent.scene === "home") intent.scene = "ready";
    } else if (/(食堂|饭堂)/.test(clause) && !/不.*[食饭]堂/.test(clause)) intent.scene = "campus";
    else if (/(自己做|家里做|在家做|下厨|有厨房|自己煮|自己做饭)/.test(clause)) intent.scene = "home";
    else if (/外卖|便利店|买现成|外带/.test(clause) && !/不.*(?:外卖|外带)/.test(clause)) intent.scene = "ready";
    if (/(?:素食|纯素|全素|吃素)/.test(clause) && !/不.*素/.test(clause)) intent.vegetarian = true;
    const allergy = clause.match(/(?:对|^我?)(.+?)(?:过敏|不耐受)/) ?? clause.match(/过敏(?:原)?[:是为]+(.+)/);
    if (allergy) {
      addFinding(intent, allergy[1], "allergy", "always");
      continue;
    }
    if (/过敏/.test(clause)) { intent.uncertain.push(clause); continue; }
    const pref = clause.match(/(尽量少吃|少吃|不喜欢|不爱吃|不太喜欢|少安排|不想吃|不要吃|不吃|不能吃|忌口|避开|忌|不喝|别放|不放|爱吃|喜欢|优先|多安排|多吃|想吃)[:是为]*(.+)/);
    if (pref) {
      const kind = /喜欢|少吃|不爱吃|少安排/.test(pref[1]) && pref[1] !== "喜欢" ? "limit"
        : /^(爱吃|喜欢|优先|多安排|多吃|想吃)$/.test(pref[1]) ? "prefer" : "avoid";
      addFinding(intent, pref[2], kind, scope);
    }
  }
  return intent;
}

export function mergeDiningText(profile: SpaceProfile, intent: DiningIntent, now = new Date()) {
  const d = profile.dining ?? diningDefaults();
  let memories = d.memories;
  for (const m of intent.memories) memories = addMemory(memories, m, now);
  const merge = (old: string, items: string[]) => [...new Set([...(items.length && /^(无|暂无|无忌口|没有|不限)$/.test(old) ? [] : old.split(/[、,，;；]/)), ...items].map(v => v.trim()).filter(Boolean))].join("、");
  const avoid = merge(profile.avoid, intent.exclusions);
  const allergies = merge(d.allergies, intent.allergies);
  if (memories.length > maxMemories || avoid.length > 80 || allergies.length > 100) return null;
  return { ...profile, budget: intent.budget ?? profile.budget, avoid, diet: intent.vegetarian ? "vegetarian" as const : profile.diet,
    dining: { ...d, allergies, scene: intent.scene ?? d.scene, memories } };
}
