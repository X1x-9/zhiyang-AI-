import { priceList } from "./meal-catalog";

/** A blank setting keeps earlier profile JSON valid. A week ends on Sunday in Shanghai. */
export type DiningScene = "auto" | "campus" | "home" | "ready";
export type MemoryScope = "once" | "week" | "always";
export type FoodMemory = {
  food: string;
  kind: "prefer" | "limit" | "avoid";
  scope: MemoryScope;
  until?: string;
};
export type DiningSettings = {
  scene: DiningScene;
  allergies: string;
  memories: FoodMemory[];
  prices: Record<string, number>;
};

export const sceneNames: Record<DiningScene, string> = {
  auto: "都可以", campus: "食堂", home: "自己做", ready: "买现成",
};
export const memoryLabels = { prefer: "多安排", limit: "尽量少选", avoid: "避开" } as const;
export const scopeLabels = { once: "下次生成", week: "本周", always: "长期" } as const;
export const maxMemories = 24;
export function diningDefaults(): DiningSettings {
  return { scene: "auto", allergies: "", memories: [], prices: {} };
}

export function weekEndsAt(now = new Date()) {
  const local = new Date(now.getTime() + 8 * 3600000);
  local.setUTCHours(0, 0, 0, 0);
  local.setUTCDate(local.getUTCDate() + 7 - ((local.getUTCDay() + 6) % 7));
  return new Date(local.getTime() - 8 * 3600000).toISOString();
}

export function activeMemories(settings?: DiningSettings, now = new Date()) {
  return (settings?.memories ?? []).filter((item) =>
    item.scope !== "week" || (item.until && Date.parse(item.until) > now.getTime()),
  );
}

export function addMemory(memories: FoodMemory[], next: FoodMemory, now = new Date()) {
  const entry = { food: next.food.trim(), kind: next.kind, scope: next.scope,
    ...(next.scope === "week" ? { until: weekEndsAt(now) } : {}) };
  return [...memories.filter((item) => !(item.food === entry.food && item.scope === entry.scope)), entry];
}

// Reject malformed submitted constraints instead of dropping a restriction silently.
export function parseDining(raw: unknown, now = new Date()): DiningSettings | null {
  if (raw === undefined) return diningDefaults();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Partial<DiningSettings>;
  const { scene = "auto", allergies = "", memories = [], prices = {} } = value;
  if (!Object.hasOwn(sceneNames, scene) || typeof scene !== "string" ||
      typeof allergies !== "string" || allergies.length > 100 ||
      !Array.isArray(memories) || memories.length > maxMemories ||
      !prices || typeof prices !== "object" || Array.isArray(prices) || Object.keys(prices).length > Object.keys(priceList).length) return null;
  const normalized: FoodMemory[] = [];
  for (const item of memories) {
    if (!item || typeof item.food !== "string" || !item.food.trim() || item.food.length > 30 ||
        typeof item.kind !== "string" || !Object.hasOwn(memoryLabels, item.kind) ||
        typeof item.scope !== "string" || !Object.hasOwn(scopeLabels, item.scope)) return null;
    const { food, kind, scope } = item;
    if (scope === "week") {
      const until = item.until ?? weekEndsAt(now);
      if (typeof until !== "string" || !Number.isFinite(Date.parse(until))) return null;
      if (Date.parse(until) <= now.getTime()) continue;
      normalized.push({ food: food.trim(), kind, scope, until: new Date(Math.min(Date.parse(until), Date.parse(weekEndsAt(now)))).toISOString() });
    } else normalized.push({ food: food.trim(), kind, scope });
  }
  const validPrices: Record<string, number> = {};
  for (const [id, price] of Object.entries(prices)) {
    if (!Object.hasOwn(priceList, id) || !Number.isFinite(price) || price < 0 || price > 9999) return null;
    validPrices[id] = Math.round(price * 100) / 100;
  }
  return { scene, allergies: allergies.trim(), memories: normalized, prices: validPrices };
}
