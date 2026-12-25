import { activeMemories, sceneNames } from "./dining";
import { priceFor, type PriceBook } from "./regional-prices";
import { hasFoodConflict, mealRules, mentionedFoods, matchesSpecificFood, type FoodKey, type MealRules } from "./food-rules";
import { mealCatalog, priceList, type MealKind, type Part, type PriceSource, type Recipe } from "./meal-catalog";
import type { PlanMealSummary } from "./plan-context";
import type { DietSlot, SpaceProfile, SpaceTargets } from "./space";

export type PriceOrigin = PriceSource | "regional" | "recent" | "national";
export type PlannedSlot = DietSlot & {
  recipeId: string;
  cost: number | null;
  energy: number | null;
  protein: number | null;
  sources: PriceOrigin[];
  portions: { name: string; grams: number; cost: number | null; source?: PriceOrigin; unitPrice?: number | null }[];
};
export type MenuOption = {
  id: string;
  label: string;
  meals: PlannedSlot[];
  cost: number | null;
  energy: number | null;
  protein: number | null;
  reasons: string[];
};
export type DietDecision = {
  market?: PriceBook;
  city?: string;
  options: MenuOption[];
  swaps: PlannedSlot[];
  selected: string;
  selectedBy: "agent" | "rules" | "user";
  excluded: number;
  unpriced: number;
  scene: string;
  budget: number | null;
  blocked: FoodKey[];
  priceKey: string;
  notice: string;
  constraints: string[];
};
export type PlannedDiet = {
  meals: PlannedSlot[];
  avoidNote: string;
  budgetNote: string;
  decision: DietDecision;
};
type MealEdit = { index: number; label?: string; title: string; detail: string; swap: string };
export type MenuRequest = {
  market?: PriceBook | null;
  now?: Date;
  extraAvoid?: string;
  removeSnack?: boolean;
  edits?: MealEdit[];
  choice?: string;
  selectedBy?: DietDecision["selectedBy"];
  summary?: PlanMealSummary | null;
  previous?: string[];
};
const slotList: { label: string; time: string; kind: MealKind }[] = [
  { label: "早餐", time: "08:00", kind: "breakfast" },
  { label: "午餐", time: "12:30", kind: "main" },
  { label: "加餐", time: "16:00", kind: "snack" },
  { label: "晚餐", time: "19:00", kind: "main" },
];
export const menuById = new Map(mealCatalog.map(r => [r.id, r]));
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const costLabel = (value: number | null) => value === null ? "待核价" : "¥" + value.toFixed(2);
const sum = (nums: (number | null)[]) => nums.some(n => n === null) ? null : money(nums.reduce<number>((s, n) => s + (n ?? 0), 0));
export function priceKey(profile: SpaceProfile) {
  return JSON.stringify(Object.entries(profile.dining?.prices ?? {}).sort(([a], [b]) => a.localeCompare(b)));
}
export function budgetOf(profile: SpaceProfile) {
  return profile.budget.trim() && Number.isFinite(Number(profile.budget)) ? money(Number(profile.budget)) : null;
}
export function fitsScene(profile: SpaceProfile, recipe: Recipe) {
  const scene = profile.dining?.scene ?? "auto";
  if (scene === "home") return recipe.channel !== "campus" && !recipe.parts.some(p => p.id.startsWith("campus-"));
  if (scene === "campus") return recipe.channel === "campus" || (recipe.kind === "snack" && recipe.channel === "ready");
  if (scene === "ready" || profile.diet === "takeout") return recipe.channel !== "home";
  return true;
}

function portion(p: Part, scale: number, profile: SpaceProfile, market?: PriceBook | null) {
  const quote = priceList[p.id];
  const personal = profile.dining?.prices[p.id];
  const regional = priceFor(market ?? undefined, p.id);
  const price = personal ?? regional ?? quote.price;
  // Regional values are refined by provenance: national fallback for uncovered items,
  // recent crawl for items carried over from an earlier announcement or an outdated book.
  const source: PriceOrigin = personal !== undefined ? "own" : regional !== undefined ?
    market?.fallback?.[p.id] ? "national" : market?.stale || market?.recent?.[p.id] ? "recent" : "regional" : quote.source;
  const campus = p.id.startsWith("campus-");
  const fixedPortion = ["campus-bun", "campus-egg", "campus-drink", "home-yogurt", "home-milk"].includes(p.id);
  const grams = fixedPortion ? p.grams * Math.max(1, Math.round(scale)) :
    p.id === "home-egg" ? Math.max(1, Math.round(p.grams * scale / 50)) * 50 :
      Math.max(5, Math.round(p.grams * scale / 5) * 5);
  const ratio = grams / p.grams;
  const units = p.id === "campus-rice" ? 1 :
    campus ? Math.ceil(p.units * ratio) : p.units * ratio;
  return { name: p.name, grams, source, unitPrice: price, cost: price === null ? null : money(price * units), kcal: p.kcal * ratio, protein: p.protein * ratio };
}
type Candidate = { slot: PlannedSlot; recipe: Recipe; score: number };

function buildCandidate(recipe: Recipe, slot: typeof slotList[number], ratio: number, profile: SpaceProfile,
  rules: MealRules, targets: SpaceTargets | null, request: MenuRequest): Candidate {
  const desiredKcal = targets ? (targets.calorieLow + targets.calorieHigh) * ratio / 2 : null;
  const baseline = recipe.parts.reduce((s, p) => s + p.kcal, 0);
  const scale = desiredKcal ? Math.min(1.65, Math.max(0.65, desiredKcal / baseline)) : 1;
  const parts = recipe.parts.map(p => portion(p, scale, profile, request.market));
  const cost = sum(parts.map(p => p.cost));
  const energy = targets ? Math.round(parts.reduce((s, p) => s + p.kcal, 0)) : null;
  const protein = targets ? Math.round(parts.reduce((s, p) => s + p.protein, 0) * 10) / 10 : null;
  const detail = parts.map(p => p.name + (targets ? "约 " + p.grams + "g" : "")).join("、") + "。";
  const prep = recipe.channel === "home" ? "家常做法，蔬菜可蒸煮。" :
    recipe.channel === "campus" ? "按窗口选购，先核对配料和实际份量。" : "选购前核对包装配料。";
  const hit = (keys: FoodKey[]) => keys.some(k => recipe.ingredients.includes(k));
  const boostProtein = request.summary?.signals.some(s => s.type === "protein_focus") || profile.diet === "protein";
  let score = hit(rules.prefer) ? 24 : 0;
  if (hit(rules.limit)) score -= 36;
  if (request.previous?.includes(recipe.id)) score -= 5;
  if (recipe.kind === "breakfast") {
    if (hit(["rice", "potato"])) score -= 6;
    if (hit(["oats", "soymilk", "yogurt", "egg", "yam", "corn", "wheat"])) score += 4;
  }
  if (profile.diet === "light") score += recipe.channel === "home" ? 6 : hit(["chilli", "sauce"]) ? -6 : 0;
  if (profile.diet === "balanced" && recipe.channel === "home") score += 3;
  if (profile.diet === "takeout" && recipe.channel !== "home") score += 5;
  if (boostProtein && protein !== null && targets) score += Math.min(protein / (targets.proteinHigh * ratio), 1.3) * 7;
  if (energy && desiredKcal) score -= Math.abs(energy - desiredKcal) / desiredKcal * 45;
  if (cost === null) score -= 0.5;
  return { recipe, score, slot: {
    label: slot.label, time: slot.time, title: recipe.title, recipeId: recipe.id, detail: detail + prep,
    swap: "想换一道？在计划对话中说明餐次和想吃的食材。", energy, protein, cost,
    portions: parts.map(({ name, grams, cost, source, unitPrice }) => ({ name, grams, cost, source, unitPrice })),
    sources: Array.from(new Set(parts.filter(p => p.cost !== null).map(p => p.source))),
  } };
}

function fillSwapSuggestions(lists: Candidate[][], rules: MealRules) {
  for (const list of lists) {
    for (const item of list) {
      const excludingCurrent = list.filter(other => other.recipe.id !== item.recipe.id);
      const preferred = excludingCurrent.filter(other =>
        !other.recipe.ingredients.some(key => rules.limit.includes(key)));
      const pool = preferred.length ? preferred : excludingCurrent;
      const affordable = pool.filter(other => item.slot.cost === null ||
        (other.slot.cost !== null && other.slot.cost <= item.slot.cost));
      const ranked = [...(affordable.length ? affordable : pool)].sort((a, b) =>
        b.score - a.score || (a.slot.cost ?? Infinity) - (b.slot.cost ?? Infinity));
      const mainOf = (c: Candidate) => c.recipe.parts[c.recipe.kind === "breakfast" ? 1 : 0]?.name ?? c.recipe.parts[0].name;
      const diverse: Candidate[] = [];
      for (const other of ranked) {
        if (diverse.length < 2 && !diverse.some(d => mainOf(d) === mainOf(other))) diverse.push(other);
      }
      const chosen = diverse.length ? diverse : ranked.slice(0, 2);
      const picks = chosen.map(other => other.slot.cost === null ?
        other.recipe.title : `${other.recipe.title}（约 ${costLabel(other.slot.cost)}）`);
      item.slot.swap = picks.length
        ? `也可换成：${picks.join("、")}。`
        : "想换一道？在计划对话中说明想吃的食材。";
    }
  }
}

function candidatePool(list: Candidate[]) {
  // Keep a low-cost branch at every step. A tight budget must not fail solely due to beam pruning.
  const ranked = [...list].sort((a, b) => b.score - a.score);
  const cheapest = [...ranked].filter(x => x.slot.cost !== null).sort((a, b) => a.slot.cost! - b.slot.cost!);
  const protein = [...ranked].sort((a, b) => (b.slot.protein ?? 0) - (a.slot.protein ?? 0));
  const seen = new Set<string>();
  const different = ranked.filter(x => {
    const name = x.recipe.parts[0].name;
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  return Array.from(new Set([...ranked.slice(0, 10), ...different, ...cheapest.slice(0, 5), ...protein.slice(0, 3), ...protein.slice(-3)]));
}

type Path = { picks: Candidate[]; cost: number | null; score: number; protein: number; energy: number };
function combine(lists: Candidate[][], budget: number | null, targets: SpaceTargets | null) {
  let paths: Path[] = [{ picks: [], cost: 0, score: 0, protein: 0, energy: 0 }];
  // Lower bound for all remaining slots, used for exact budget pruning.
  const minimums = lists.map(list => Math.min(...list.map(x => x.slot.cost ?? Infinity)));
  for (let index = 0; index < lists.length; index++) {
    const pool = candidatePool(lists[index]);
    const restMin = minimums.slice(index + 1).reduce((total, n) => total + n, 0);
    const next: Path[] = [];
    for (const path of paths) for (const pick of pool) {
      const cost = path.cost === null || pick.slot.cost === null ? null : money(path.cost + pick.slot.cost);
      if (budget !== null && (cost === null || money(cost + restMin) > budget)) continue;
      const repeated = path.picks.some(other => other.recipe.id === pick.recipe.id);
      const sameMain = pick.recipe.kind === "main" && path.picks.some(other =>
        other.recipe.kind === "main" && other.recipe.parts[0].id === pick.recipe.parts[0].id);
      const overlap = pick.recipe.parts.filter(part => path.picks.some(other => other.recipe.parts.some(x => x.id === part.id))).length;
      const sameProtein = pick.recipe.ingredients.some(k => ["egg","tofu","beef","chicken","pork","fish","shell","yogurt"].includes(k)
        && path.picks.some(other => other.recipe.ingredients.includes(k)));
      const score = path.score + pick.score - (repeated ? 36 : sameMain ? 16 : 0) - overlap * 2 - (sameProtein ? 12 : 0);
      next.push({ picks: [...path.picks, pick], cost, score, energy: path.energy + (pick.slot.energy ?? 0),
        protein: path.protein + (pick.slot.protein ?? 0) });
    }
    if (targets && index === lists.length - 1) {
      for (const p of next) {
        const calGap = Math.max(0, p.energy - targets.calorieHigh, targets.calorieLow - p.energy);
        const proteinGap = Math.max(0, targets.proteinLow - p.protein, p.protein - targets.proteinHigh);
        p.score -= calGap / 8 + proteinGap * 1.4;
      }
    }
    next.sort((a, b) => b.score - a.score);
    const cheap = [...next].filter(p => p.cost !== null).sort((a, b) => a.cost! - b.cost!);
    paths = Array.from(new Set([...next.slice(0, 68), ...cheap.slice(0, 12)]));
  }
  return paths.sort((a, b) => b.score - a.score);
}

function optionsFor(paths: Path[], rules: MealRules, targets: SpaceTargets | null, request: MenuRequest) {
  const choices: MenuOption[] = [];
  function add(path: Path | undefined, label: string) {
    if (!path || choices.some(o => o.meals.every((m, i) => path.picks[i].recipe.id === m.recipeId))) return;
    const meals = path.picks.map(p => p.slot);
    const protein = targets ? Math.round(path.protein) : null;
    const reasons: string[] = [];
    if (rules.hard.length) reasons.push("已按标注的食材排除冲突组合");
    if (rules.prefer.some(key => path.picks.some(x => x.recipe.ingredients.includes(key)))) reasons.push("包含你偏好的食材");
    if (rules.limit.length && !path.picks.some(x => hasFoodConflict({ excluded: rules.limit }, x.recipe.ingredients))) reasons.push("避开了你想少吃的食材");
    if (targets) {
      reasons.push(path.energy >= targets.calorieLow && path.energy <= targets.calorieHigh ? "估算热量在参考区间内" : "估算热量与参考区间有差距");
      reasons.push(protein! >= targets.proteinLow && protein! <= targets.proteinHigh ? "估算蛋白质在参考区间内" : "估算蛋白质与参考区间有差距");
    }
    if (request.summary?.signals.some(s => s.type === "protein_focus")) reasons.push("参考已确认餐食的蛋白质记录排序");
    if (request.previous?.length) reasons.push("比较时降低了上版相同餐食的优先级");
    choices.push({ id: String.fromCharCode(65 + choices.length), label, meals, cost: path.cost,
      energy: targets ? path.energy : null, protein, reasons });
  }
  const best = paths[0];
  if (!best) return choices;
  add(best, "综合匹配");
  const near = paths.filter(p => p.score >= best.score - 13);
  const cheap = near.filter(p => p.cost !== null && (best.cost === null || p.cost < best.cost)).sort((a, b) => a.cost! - b.cost!);
  add(cheap[0], "费用更低");
  if (targets) add(near.filter(p => p.protein > best.protein).sort((a, b) => b.protein - a.protein)[0], "蛋白质更多");
  const variety = near.filter(p => p.picks.some((x, i) => x.recipe.kind === "main" && best.picks[i].recipe.parts[0].name !== x.recipe.parts[0].name));
  for (const path of [...variety, ...near]) {
    if (choices.length === 3) break;
    add(path, choices.length === 1 ? "换个搭配" : "另一种组合");
  }
  return choices;
}

export function budgetText(selected: MenuOption, budget: number | null) {
  return selected.cost === null ? "部分单价缺失，暂不估算全天费用。" :
    "全天参考 " + costLabel(selected.cost) + (budget === null ? "，未设预算上限。" : "，上限 " + costLabel(budget) + "。");
}

export function planMenu(profile: SpaceProfile, targets: SpaceTargets | null, request: MenuRequest = {}): PlannedDiet {
  const rules = mealRules(profile, request.extraAvoid, request.now);
  const budget = budgetOf(profile);
  const scene = sceneNames[profile.dining?.scene ?? "auto"];
  const constraints = [scene === "都可以" ? "用餐地点不限" : scene,
    ...(profile.diet === "vegetarian" ? ["按纯素食材筛选"] : []),
    ...rules.hard.map(x => "避开 " + x),
    ...activeMemories(profile.dining, request.now).filter(x => x.kind !== "avoid").map(x => (x.kind === "prefer" ? "偏好 " : "少选 ") + x.food),
  ];
  const decision: DietDecision = { scene, budget, constraints, excluded: 0, unpriced: 0, options: [], swaps: [], selected: "",
    city: profile.city.trim(), ...(request.market ? { market: request.market } : {}),
    selectedBy: "rules", blocked: rules.excluded, priceKey: priceKey(profile), notice: "" };
  const avoidNote = rules.allergy ? "仅按已知配料筛选。调味料、隐含配料和交叉接触需先向商家核实，不确定时请勿选用。" :
    "按食材表筛选，实际配料请核对包装或询问商家。";
  const blocked = (notice: string): PlannedDiet => ({
    meals: [], avoidNote, budgetNote: notice, decision: { ...decision, notice },
  });
  if (!profile.diet) return blocked("先选择饮食偏好。");
  if (rules.unknown.length) return blocked("暂时无法确认「" + rules.unknown.join("、") + "」的食材范围。请在我的空间用具体食材名分开填写。");
  const byScene = mealCatalog.filter(r => fitsScene(profile, r));
  const available = byScene.filter(r => !hasFoodConflict(rules, r.ingredients));
  decision.excluded = byScene.length - available.length;
  const slots = slotList.filter(s => !(request.removeSnack && s.kind === "snack"));
  const lists: Candidate[][] = [];
  const missing = new Set<string>();
  for (const [i, slot] of slots.entries()) {
    const edit = request.edits?.find(e => e.label ? e.label === slot.label : e.index === slotList.indexOf(slot));
    let recipes = available.filter(r => r.kind === slot.kind);
    if (edit) {
      const ingredients = mentionedFoods(edit.title);
      if (hasFoodConflict(rules, mentionedFoods([edit.title, edit.detail, edit.swap].join(" ")))) {
        return blocked(slot.label + "调整与现有忌口冲突，请换一种食材。");
      }
      if (!ingredients.length) return blocked("未能核实" + slot.label + "的食材，请换成具体的食物名称。");
      recipes = recipes.filter(r => matchesSpecificFood(edit.title, r.title) && ingredients.every(k => r.ingredients.includes(k)));
    }
    if (!recipes.length) return blocked(slot.label + "没有符合全部条件的组合。可换用餐场景或调整换餐要求，已保留忌口限制。");
    const ratio = (slots.length === 3 ? [0.3, 0.4, 0.3] : [0.25, 0.35, 0.1, 0.3])[i];
    const list = recipes.map(r => buildCandidate(r, slot, ratio, profile, rules, targets, request));
    for (const item of list) if (item.slot.cost === null) missing.add(item.recipe.id);
    decision.unpriced = missing.size;
    const priced = budget === null ? list : list.filter(p => p.slot.cost !== null);
    if (!priced.length) return blocked(slot.label + "缺少可核实的价格。请在我的空间补充单价，或清空预算上限后再试。");
    lists.push(priced);
  }
  fillSwapSuggestions(lists, rules);
  const paths = combine(lists, budget, targets);
  if (!paths.length) {
    const min = sum(lists.map(l => Math.min(...l.map(p => p.slot.cost ?? Infinity))));
    return blocked("当前组合最低参考费用为 " + costLabel(min) + "，超过每日上限 " + costLabel(budget) + "。可换场景或核对单价，未删减餐次。");
  }
  decision.options = optionsFor(paths, rules, targets, request);
  const selected = decision.options.find(o => o.id === request.choice) ?? decision.options[0];
  decision.selected = selected.id;
  decision.swaps = lists.flatMap(list => {
    const ranked = [...list].sort((a,b) => b.score - a.score);
    const byMain = new Map<string, Candidate>();
    for (const c of ranked) {
      const key = c.recipe.parts[c.recipe.kind === "breakfast" ? 1 : 0].name;
      const prev = byMain.get(key);
      if (!prev || (budget !== null && c.slot.cost! < prev.slot.cost! && c.score >= prev.score - 8)) byMain.set(key, c);
    }
    return [...byMain.values()].map(c => c.slot);
  });
  if (selected.id === request.choice) decision.selectedBy = request.selectedBy ?? "rules";
  const budgetNote = budgetText(selected, budget);
  return { meals: selected.meals, avoidNote, budgetNote, decision };
}
