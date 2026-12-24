import { tool } from "ai";
import { z } from "zod";
import { matchFood } from "./food-data";
import { costLabel, type DietDecision, type MenuOption, type PlannedSlot } from "./meal-planner";
import { priceList } from "./meal-catalog";
import type { PlanAgentToolLog } from "./plan-engine";
import { searchPrices } from "./price-search";
import { readPriceTrend } from "./price-store";
import { regionFor, type PriceBook } from "./regional-prices";
import { pricesFor } from "./retail-crawler";

type QuoteLite = { name: string; unit: string; price: number | null; source: string };
const quotes = priceList as Record<string, QuoteLite>;
const quoteOf = (id: string) => quotes[id];

export const SUPPORTED_REGIONS = ["重庆", "安徽", "江苏", "辽宁", "福建", "广东", "湖北", "四川", "贵州", "云南", "湖南", "陕西", "北京", "上海", "浙江"];

export function resolveItemId(query: string): string | undefined {
  const q = query.trim();
  if (!q) return undefined;
  const rows = searchPrices(q);
  const home = rows.find(row => row.id.startsWith("home-"));
  return (home ?? rows[0])?.id;
}

function round2(n: number) { return Math.round(n * 100) / 100; }
function round1(n: number) { return Math.round(n * 10) / 10; }

export type PriceOrigin = "regional" | "recent" | "national" | "reference" | "generic";
export const PRICE_ORIGIN_LABELS: Record<PriceOrigin, string> = {
  regional: "当地公告价",
  recent: "当地近期采集价",
  national: "全国近期采集中位价",
  reference: "内置参考价",
  generic: "内置通用估算价",
};
export type ItemPrice = {
  id: string; name: string; unit: string; price: number; referencePrice: number | null;
  origin: PriceOrigin; asOf?: string;
};
export type RegionalPricesResult = {
  status: "OK" | "NO_REGION" | "NO_DATA";
  city: string;
  region: string | null;
  area: string | null;
  date: string | null;
  period: string | null;
  weeklyDate: string | null;
  source: string | null;
  sourceUrl: string | null;
  stale: boolean;
  items: ItemPrice[];
  missing: { query: string; reason: string }[];
  note: string;
};

function emptyRegional(city: string, region: string | null, status: "NO_REGION" | "NO_DATA", note: string): RegionalPricesResult {
  return { status, city, region, area: null, date: null, period: null, weeklyDate: null, source: null, sourceUrl: null, stale: false, items: [], missing: [], note };
}

export function regionalResultFromBook(city: string, region: string | null, book: PriceBook, queries?: string[]): RegionalPricesResult {
  const items: ItemPrice[] = [];
  const missing: { query: string; reason: string }[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (seen.has(id)) return true;
    const q = quoteOf(id);
    const value = book.values[id];
    if (typeof value === "number" && Number.isFinite(value)) {
      const fallback = book.fallback?.[id];
      const weekly = book.weekly?.items.includes(id) ?? false;
      const carried = book.recent?.[id];
      const origin: PriceOrigin = fallback ? "national" : book.stale || carried ? "recent" : "regional";
      const asOf = fallback ? fallback.date : book.stale && !weekly ? book.date : carried ?? (weekly ? book.weekly!.date : book.date);
      items.push({ id, name: q?.name ?? id, unit: q?.unit ?? "500 克", price: round2(value), referencePrice: q?.price ?? null, origin, asOf });
      seen.add(id);
      return true;
    }
    if (typeof q?.price === "number" && Number.isFinite(q.price)) {
      items.push({ id, name: q.name, unit: q.unit, price: round2(q.price), referencePrice: q.price, origin: q.source === "generic" ? "generic" : "reference" });
      seen.add(id);
      return true;
    }
    return false;
  };
  if (queries?.length) {
    for (const raw of queries) {
      const query = raw.trim();
      if (!query) continue;
      const id = resolveItemId(query);
      if (!id) { missing.push({ query, reason: "未匹配到食材库中的食材" }); continue; }
      if (!add(id)) missing.push({ query, reason: "暂无可用的价格" });
    }
  } else {
    for (const id of Object.keys(book.values)) add(id);
  }
  const counts: Record<PriceOrigin, number> = { regional: 0, recent: 0, national: 0, reference: 0, generic: 0 };
  for (const item of items) counts[item.origin]++;
  const parts: string[] = [];
  if (counts.regional) parts.push(`${counts.regional} 项为 ${book.area} ${book.date} 公告公开参考价（${book.source}），由公告价格折算`);
  if (counts.recent) parts.push(`${counts.recent} 项为该地区近期采集价${book.stale ? `（最新公告已超出时效，数据截至 ${book.date}）` : "（最新公告未覆盖，沿用该地区最近一次采集）"}`);
  if (counts.national) parts.push(`${counts.national} 项该地区最新公告未覆盖，用其他已接入地区近期采集价的中位数补齐`);
  if (counts.reference) parts.push(`${counts.reference} 项没有地区数据，用内置参考价`);
  if (counts.generic) parts.push(`${counts.generic} 项没有地区数据，用内置通用估算价`);
  const note = parts.length
    ? `价格说明：${parts.join("；")}。只有「当地公告价」是该地区公示参考价，其余为跨区参考或估算，不是实时售价，实际以门店标价为准。`
    : "暂无可用价格。";
  return {
    status: "OK", city, region, area: book.area, date: book.date, period: book.period ?? null,
    weeklyDate: book.weekly?.date ?? null, source: book.source, sourceUrl: book.url, stale: !!book.stale, items, missing, note,
  };
}

export async function getRegionalFoodPrices(cityRaw: string, queries?: string[]): Promise<RegionalPricesResult> {
  const city = cityRaw.trim();
  const region = regionFor(city);
  if (!region) {
    return { ...emptyRegional(city, null, "NO_REGION", `没有匹配到已接入价格监测的城市或省份；已接入：${SUPPORTED_REGIONS.join("、")}。不得编造当地价格。`), missing: (queries ?? []).map(query => ({ query, reason: "未匹配到已接入的地区" })) };
  }
  const book = await pricesFor(city);
  if (!book) {
    return { ...emptyRegional(city, region, "NO_DATA", "该地区 90 天内没有可用的公开价格采集；可说明用内置通用参考价估算，但不得当作当地公开报价。"), missing: (queries ?? []).map(query => ({ query, reason: "暂无地区报价" })) };
  }
  return regionalResultFromBook(city, region, book, queries);
}

export type TrendPoint = { date: string; price: number; unit: string; sourceName: string };
export type TrendResult = {
  status: "OK" | "INSUFFICIENT" | "NO_REGION" | "NO_ITEM" | "UNAVAILABLE";
  city: string;
  region: string | null;
  item: { id: string; name: string; unit: string } | null;
  days: number;
  points: TrendPoint[];
  change: { from: number; to: number; delta: number; pct: number } | null;
  note: string;
};

export async function getFoodPriceTrend(cityRaw: string, itemQuery: string, days = 30): Promise<TrendResult> {
  const city = cityRaw.trim();
  const region = regionFor(city);
  const span = Math.min(90, Math.max(7, Math.round(Number.isFinite(days) ? days : 30)));
  const id = resolveItemId(itemQuery);
  const q = id ? quoteOf(id) : undefined;
  const item = id && q ? { id, name: q.name, unit: q.unit } : null;
  const base = { city, region: region || null, item, days: span, points: [] as TrendPoint[], change: null as TrendResult["change"] };
  if (!region) return { ...base, status: "NO_REGION", note: "没有匹配到已接入价格监测的地区。" };
  if (!id || !item) return { ...base, status: "NO_ITEM", note: "食材库中没有匹配到该食材，无法查询价格走势。" };
  let points: TrendPoint[] = [];
  try {
    points = await readPriceTrend(region, id, span);
  } catch {
    points = [];
  }
  try {
    const book = await pricesFor(city);
    const on = book?.weekly?.items.includes(id) ? book.weekly.date : book?.recent?.[id] ?? book?.date;
    // National fallback values are not this region's prices, so they never enter the local trend.
    if (book && on && book.values[id] !== undefined && !book.fallback?.[id] && !points.some(p => p.date === on)) {
      points = [...points, { date: on, price: book.values[id], unit: item.unit, sourceName: book.source }]
        .sort((a, b) => a.date.localeCompare(b.date));
    }
  } catch {
    // current price is optional when history is unavailable
  }
  if (points.length < 2) {
    return {
      ...base, points,
      status: points.length === 0 ? "UNAVAILABLE" : "INSUFFICIENT",
      note: points.length === 0 ? "暂时没有该食材的历史价格记录。" : "目前只有一期公开价格记录，至少需要两期才能判断走势；不推测趋势。",
    };
  }
  const first = points[0], last = points[points.length - 1];
  const delta = round2(last.price - first.price);
  const pct = first.price > 0 ? round1(delta / first.price * 100) : 0;
  return { ...base, status: "OK", points, change: { from: first.price, to: last.price, delta, pct },
    note: `按已采集的公开价格记录（${span} 天内 ${points.length} 期）计算，只反映历史公示价变化，不预测未来，也不代表每家门店实际售价。` };
}

export type AlternativePriceSource = "regional" | "national" | "reference";
export type AlternativeRow = {
  id: string; name: string; price: number; unit: string; priceSource: AlternativePriceSource;
  proteinPer100g: number; costPer100gProtein: number; savingPct: number;
};
export type AlternativesResult = {
  status: "OK" | "NO_ITEM" | "NO_PRICE" | "NO_NUTRITION" | "NO_ALTERNATIVE";
  city: string;
  area: string | null;
  date: string | null;
  item: { id: string; name: string; price: number | null; priceSource: AlternativePriceSource | null; proteinPer100g: number; costPer100gProtein: number | null } | null;
  alternatives: AlternativeRow[];
  note: string;
};

function gramsPerUnit(unit: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*克/.exec(unit);
  return m ? Number(m[1]) : null;
}
const costPer100gProtein = (price: number, grams: number, proteinPer100g: number) =>
  round2(price * 10000 / (grams * proteinPer100g));

export async function findAffordableAlternatives(cityRaw: string, itemQuery: string, limit = 4): Promise<AlternativesResult> {
  const city = cityRaw.trim();
  const max = Math.min(8, Math.max(1, Math.round(limit)));
  const empty = { city, area: null, date: null, item: null, alternatives: [] as AlternativeRow[] };
  const id = resolveItemId(itemQuery);
  const q = id ? quoteOf(id) : undefined;
  if (!id || !q) return { ...empty, status: "NO_ITEM", note: "食材库中没有匹配到该食材。" };
  const baseGrams = gramsPerUnit(q.unit);
  const baseMatch = matchFood(q.name);
  if (baseGrams === null || !baseMatch || !(baseMatch.food.per100.proteinG > 0)) {
    return { ...empty, status: "NO_NUTRITION", note: "该食材缺少可比的每 100 克蛋白质数据，无法计算替代。" };
  }
  let book: PriceBook | null = null;
  try { book = await pricesFor(city); } catch { book = null; }
  const priceOf = (itemId: string): { price: number; source: AlternativePriceSource } | null => {
    const regional = book?.values[itemId];
    if (typeof regional === "number" && Number.isFinite(regional)) {
      return { price: regional, source: book?.fallback?.[itemId] ? "national" : "regional" };
    }
    const ref = quoteOf(itemId)?.price;
    if (typeof ref === "number" && Number.isFinite(ref)) return { price: ref, source: "reference" };
    return null;
  };
  const basePrice = priceOf(id);
  const baseProtein = baseMatch.food.per100.proteinG;
  const baseCost = basePrice ? costPer100gProtein(basePrice.price, baseGrams, baseProtein) : null;
  const item = { id, name: q.name, price: basePrice ? round2(basePrice.price) : null, priceSource: basePrice?.source ?? null, proteinPer100g: baseProtein, costPer100gProtein: baseCost };
  if (!basePrice || baseCost === null) return { ...empty, item, status: "NO_PRICE", note: "该食材目前没有可用价格，无法比较。" };
  const category = baseMatch.food.category;
  const rows: AlternativeRow[] = [];
  for (const otherId of Object.keys(quotes)) {
    if (!otherId.startsWith("home-") || otherId === id) continue;
    const other = quoteOf(otherId);
    if (!other) continue;
    const grams = gramsPerUnit(other.unit);
    if (grams === null) continue;
    const match = matchFood(other.name);
    if (!match || match.food.category !== category || !(match.food.per100.proteinG > 0)) continue;
    const price = priceOf(otherId);
    if (!price) continue;
    const cost = costPer100gProtein(price.price, grams, match.food.per100.proteinG);
    if (!(cost < baseCost)) continue;
    rows.push({ id: otherId, name: other.name, price: round2(price.price), unit: other.unit, priceSource: price.source,
      proteinPer100g: match.food.per100.proteinG, costPer100gProtein: cost, savingPct: round1((1 - cost / baseCost) * 100) });
  }
  rows.sort((a, b) => a.costPer100gProtein - b.costPer100gProtein);
  const alternatives = rows.slice(0, max);
  if (!alternatives.length) return { ...empty, item, status: "NO_ALTERNATIVE", note: "同类食材中没有找到每 100 克蛋白质成本更低的替代。" };
  const pricedFrom = book ? `${book.area} ${book.date} 当地数据，未覆盖的按近期、全国中位或内置参考价补齐` : "内置参考价";
  return {
    status: "OK",
    city, area: book?.area ?? null, date: book?.date ?? null, item, alternatives,
    note: `按每 100 克蛋白质的估算成本（500 克单价折算）比较，价格来源：${pricedFrom}。属于估算与参考，不代表实际售价，也不构成医疗建议。`,
  };
}

export type MealBudgetOption = { id?: string; name: string; cost: number | null; kcal?: number | null; proteinG?: number | null };
export type MealBudgetResult = {
  status: "OK" | "NO_OPTIONS";
  budget: number | null;
  options: { name: string; cost: number | null; withinBudget: boolean | null; costPer100Kcal: number | null; proteinPerYuan: number | null }[];
  cheapest: string | null;
  bestProteinPerYuan: string | null;
  withinBudget: string[];
  overBudget: string[];
  note: string;
};

export function optimizeMealBudget(input: { options: MealBudgetOption[]; budget?: number | null }): MealBudgetResult {
  const budget = typeof input.budget === "number" && Number.isFinite(input.budget) ? input.budget : null;
  const rows = input.options.map(option => {
    const cost = typeof option.cost === "number" && Number.isFinite(option.cost) ? option.cost : null;
    const kcal = typeof option.kcal === "number" && Number.isFinite(option.kcal) && option.kcal > 0 ? option.kcal : null;
    const protein = typeof option.proteinG === "number" && Number.isFinite(option.proteinG) && option.proteinG > 0 ? option.proteinG : null;
    return {
      name: option.name, cost,
      withinBudget: cost === null || budget === null ? null : cost <= budget,
      costPer100Kcal: cost !== null && kcal ? round2(cost / kcal * 100) : null,
      proteinPerYuan: cost !== null && cost > 0 && protein ? round1(protein / cost) : null,
    };
  });
  if (!rows.length) {
    return { status: "NO_OPTIONS", budget, options: [], cheapest: null, bestProteinPerYuan: null, withinBudget: [], overBudget: [], note: "没有可比较的方案。" };
  }
  const priced = rows.filter(r => r.cost !== null);
  const cheapest = priced.length ? priced.reduce((a, b) => b.cost! < a.cost! ? b : a).name : null;
  const bestProtein = rows.filter(r => r.proteinPerYuan !== null).sort((a, b) => b.proteinPerYuan! - a.proteinPerYuan!)[0]?.name ?? null;
  const withinBudget = rows.filter(r => r.withinBudget === true).map(r => r.name);
  const overBudget = rows.filter(r => r.withinBudget === false).map(r => r.name);
  return {
    status: "OK", budget, options: rows, cheapest, bestProteinPerYuan: bestProtein, withinBudget, overBudget,
    note: budget === null ? "未提供预算上限，只按费用和营养数字比较；缺价(null)不参与排序。" : `已按每日 ${budget} 元预算标记；只做算术比较，不改变任何方案。`,
  };
}

export function makePlanPriceTools(decision: DietDecision, logs: PlanAgentToolLog[]) {
  const log = (name: string, ok: boolean, summary: string) => {
    logs.push({ name, status: ok ? "OK" : "REJECTED", summary });
  };
  const selected = (optionId?: string): MenuOption | undefined =>
    decision.options.find(o => o.id === (optionId ?? decision.selected)) ?? decision.options[0];
  const tools = {
    getRegionalFoodPrices: tool({
      description: "查询用户所在地（本次计划采用的）食材价格，可按食材名筛选；每项标明 origin：当地公告价 / 当地近期采集价 / 全国近期采集中位价 / 内置参考价 / 内置通用估算价，当地未覆盖的会自动按此顺序补齐；没有城市时如实返回。",
      inputSchema: z.object({ items: z.array(z.string().trim().min(1).max(30)).max(20).optional().describe("食材名列表，如 [\"猪肉\",\"鸡蛋\"]；不传返回本次全部已覆盖食材") }),
      execute: async ({ items }) => {
        const city = (decision.city ?? "").trim();
        if (!city) {
          log("getRegionalFoodPrices", false, "资料未填写城市");
          return { status: "NO_REGION", city, region: null, items: [], missing: [], note: "用户资料未填写城市，无法匹配当地公开价格。" };
        }
        const result = decision.market ? regionalResultFromBook(city, regionFor(city), decision.market, items) : await getRegionalFoodPrices(city, items);
        log("getRegionalFoodPrices", result.status === "OK", result.status === "OK" ? `${result.area} · ${result.items.length} 项` : result.note.slice(0, 40));
        return result;
      },
    }),
    getFoodPriceTrend: tool({
      description: "查询某食材在该地区的历史公开价格变化；至少两期才有走势，无数据时如实说明，不推测。",
      inputSchema: z.object({
        item: z.string().trim().min(1).max(30).describe("食材名，如「猪肉」"),
        days: z.number().int().min(7).max(90).optional().describe("回看天数，默认 30"),
      }),
      execute: async ({ item, days }) => {
        const city = (decision.city ?? "").trim();
        if (!city) {
          log("getFoodPriceTrend", false, "资料未填写城市");
          return { status: "NO_REGION", city, region: null, item: null, days: days ?? 30, points: [], change: null, note: "用户资料未填写城市，无法查询历史价格。" };
        }
        const result = await getFoodPriceTrend(city, item, days ?? 30);
        log("getFoodPriceTrend", result.status === "OK", result.status === "OK" && result.change ? `${result.item?.name} ${result.change.pct}%` : result.note.slice(0, 40));
        return result;
      },
    }),
    findAffordableAlternatives: tool({
      description: "在本次已通过忌口与场景筛选的候选里，为某一餐找更便宜的合规替换菜；只返回比当前更便宜的候选。",
      inputSchema: z.object({
        optionId: z.string().min(1).max(2).optional().describe("候选方案编号，默认当前选定方案"),
        label: z.enum(["早餐", "午餐", "加餐", "晚餐"]).optional().describe("只查某一餐，默认全部餐次"),
      }),
      execute: async ({ optionId, label }) => {
        const option = selected(optionId);
        if (!option) {
          log("findAffordableAlternatives", false, "没有候选方案");
          return { status: "NO_ALTERNATIVE", optionId: null, alternatives: [], note: "没有可用候选方案。" };
        }
        const targets = label ? option.meals.filter(m => m.label === label) : option.meals;
        const rows = [];
        for (const meal of targets) {
          if (meal.cost === null) continue;
          const cheaper = new Map<string, PlannedSlot>();
          for (const swap of decision.swaps) {
            if (swap.label !== meal.label || swap.recipeId === meal.recipeId) continue;
            if (swap.cost === null || swap.cost >= meal.cost) continue;
            const seen = cheaper.get(swap.recipeId);
            if (!seen || (swap.cost < seen.cost!)) cheaper.set(swap.recipeId, swap);
          }
          const options = [...cheaper.values()].sort((a, b) => a.cost! - b.cost!).slice(0, 3).map(s => ({
            recipeId: s.recipeId, title: s.title, cost: s.cost,
            saving: round2(meal.cost! - s.cost!), energy: s.energy, protein: s.protein,
          }));
          if (options.length) rows.push({ label: meal.label, current: { recipeId: meal.recipeId, title: meal.title, cost: meal.cost }, options });
        }
        const ok = rows.length > 0;
        log("findAffordableAlternatives", ok, ok ? `${rows.length} 个餐次找到更便宜的合规替换` : "没有更便宜的合规替换");
        return {
          status: ok ? "OK" : "NO_ALTERNATIVE", optionId: option.id, alternatives: rows,
          note: ok ? "替换候选都来自本次已通过忌口、场景与价格筛选的候选池；替换会产生新版本或调整，需要用户确认后再执行，不要声称已经替换。" : "当前候选里没有更便宜的合规替换。",
        };
      },
    }),
    optimizeMealBudget: tool({
      description: "比较本次候选方案的每日预算：当前方案、最便宜方案、可省金额与各餐费用；候选已经按预算上限筛选。",
      inputSchema: z.object({}),
      execute: async () => {
        const option = selected();
        if (!option) {
          log("optimizeMealBudget", false, "没有候选方案");
          return { status: "NO_OPTIONS", budget: decision.budget, selected: null, cheapest: null, canSave: null, options: [], note: "没有候选方案。" };
        }
        const priced = decision.options.filter(o => o.cost !== null).sort((a, b) => a.cost! - b.cost!);
        const cheapest = priced[0] ?? null;
        const canSave = option.cost !== null && cheapest && cheapest.cost !== null ? round2(option.cost - cheapest.cost) : null;
        log("optimizeMealBudget", true, cheapest ? `最便宜 ${cheapest.id} · ${costLabel(cheapest.cost)}` : "无已定价方案");
        return {
          status: "OK", budget: decision.budget,
          selected: { id: option.id, label: option.label, cost: option.cost },
          cheapest: cheapest ? { id: cheapest.id, label: cheapest.label, cost: cheapest.cost } : null,
          canSave,
          options: decision.options.map(o => ({
            id: o.id, label: o.label, cost: o.cost, kcal: o.energy, proteinG: o.protein,
            withinBudget: decision.budget === null ? null : o.cost !== null && o.cost <= decision.budget,
            meals: o.meals.map(m => ({ label: m.label, title: m.title, cost: m.cost })),
          })),
          note: decision.budget === null ? "用户未设置每日预算上限；费用是估算参考价。" : "候选已按每日预算上限筛选；费用是估算参考价，不代表门店实际售价。",
        };
      },
    }),
  };
  return { tools };
}
