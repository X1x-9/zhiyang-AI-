import { getPrisma } from "./prisma";
import { priceList } from "./meal-catalog";
import { priceAnomaly } from "./price-parsers";
import type { PriceBook } from "./regional-prices";
import initial from "../content/retail-prices.json";

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function readPriceBook(key: string): Promise<PriceBook | null> {
  const prisma = getPrisma();
  const source = await prisma.priceSource.findUnique({ where: { key } });
  if (!source) return null;
  const rows = await prisma.foodPriceHistory.findMany({
    where: { sourceKey: key, flagged: false },
    orderBy: [{ date: "desc" }, { id: "desc" }],
  });
  if (!rows.length) return null;
  const marketRows = rows.filter(r => r.kind !== "weekly");
  const weeklyRows = rows.filter(r => r.kind === "weekly");
  const marketDate = marketRows.length ? day(marketRows[0].date) : null;
  const values: Record<string, number> = {};
  const recent: Record<string, string> = {};
  const seen = new Set<string>();
  for (const row of marketRows) {
    if (seen.has(row.itemId)) continue;
    seen.add(row.itemId);
    values[row.itemId] = row.price;
    const on = day(row.date);
    // Not in the newest announcement, carried over from an earlier crawl of this region.
    if (marketDate && on !== marketDate) recent[row.itemId] = on;
  }
  let weekly: PriceBook["weekly"];
  if (weeklyRows.length) {
    const weeklyDate = day(weeklyRows[0].date);
    const items: string[] = [];
    for (const row of weeklyRows) {
      if (day(row.date) !== weeklyDate || items.includes(row.itemId)) continue;
      items.push(row.itemId);
      values[row.itemId] = row.price;
      delete recent[row.itemId];
    }
    weekly = { date: weeklyDate, url: weeklyRows[0].url, items };
  }
  const sample = marketRows[0] ?? weeklyRows[0];
  const date = marketDate ?? weekly?.date;
  if (!date || !sample) return null;
  return {
    area: source.area,
    source: sample.sourceName,
    url: sample.url,
    date,
    values,
    checked: rows[0].crawledAt.toISOString(),
    ...(sample.period ? { period: sample.period } : {}),
    ...(weekly ? { weekly } : {}),
    ...(Object.keys(recent).length ? { recent } : {}),
  };
}

export const NATIONAL_WINDOW_DAYS = 90;
export type NationalMedian = { price: number; areas: number; date: string };
let nationalCache: { until: number; value: Record<string, NationalMedian> } | null = null;

/**
 * Median of each item's latest price across every region with data in the window.
 * The bundled snapshot is the base layer; database rows override it per region + item.
 */
export async function readNationalMedians(days = NATIONAL_WINDOW_DAYS): Promise<Record<string, NationalMedian>> {
  if (nationalCache && nationalCache.until > Date.now()) return nationalCache.value;
  const cutoff = day(new Date(Date.now() - days * 86400000));
  const latest = new Map<string, { price: number; date: string }>();
  for (const [key, book] of Object.entries(initial as Record<string, PriceBook>)) {
    if (!book?.date || !book.values) continue;
    for (const [itemId, price] of Object.entries(book.values)) {
      latest.set(key + "|" + itemId, { price, date: book.date });
    }
  }
  try {
    const prisma = getPrisma();
    const rows = await prisma.foodPriceHistory.findMany({
      where: { flagged: false, date: { gte: new Date(cutoff + "T00:00:00.000Z") } },
      select: { sourceKey: true, itemId: true, price: true, date: true },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    });
    for (const row of rows) {
      const k = row.sourceKey + "|" + row.itemId;
      const on = day(row.date);
      const prev = latest.get(k);
      if (!prev || prev.date <= on) latest.set(k, { price: row.price, date: on });
    }
  } catch {
    // Snapshot only when the database is unavailable.
  }
  const byItem = new Map<string, { price: number; date: string }[]>();
  for (const [k, v] of latest) {
    if (v.date < cutoff) continue;
    const itemId = k.slice(k.indexOf("|") + 1);
    if (!Object.hasOwn(priceList, itemId)) continue;
    const list = byItem.get(itemId) ?? [];
    list.push(v);
    byItem.set(itemId, list);
  }
  const value: Record<string, NationalMedian> = {};
  for (const [itemId, list] of byItem) {
    const prices = list.map(x => x.price).sort((a, b) => a - b);
    const mid = prices.length >> 1;
    const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
    value[itemId] = {
      price: Math.round(median * 100) / 100,
      areas: prices.length,
      date: list.reduce((max, x) => (x.date > max ? x.date : max), ""),
    };
  }
  nationalCache = { until: Date.now() + 5 * 60_000, value };
  return value;
}

export type SaveResult = { total: number; flagged: number };

export async function savePriceBook(key: string, book: PriceBook): Promise<SaveResult> {
  const prisma = getPrisma();
  const existing = await prisma.foodPriceHistory.findMany({
    where: { sourceKey: key, flagged: false },
    orderBy: [{ date: "desc" }, { id: "desc" }],
    select: { itemId: true, price: true, date: true },
  });
  const latestByItem = new Map<string, { price: number; date: string }>();
  for (const row of existing) {
    if (!latestByItem.has(row.itemId)) latestByItem.set(row.itemId, { price: row.price, date: day(row.date) });
  }
  const snapshot = (initial as Record<string, PriceBook>)[key]?.values;
  const weeklyItems = new Set(book.weekly?.items ?? []);
  const staged: {
    kind: string; itemId: string; price: number; date: string; url: string;
    period: string | null; flagged: boolean; flagReason: string | null;
  }[] = [];
  let flagged = 0;
  for (const [itemId, rawPrice] of Object.entries(book.values)) {
    if (!Object.hasOwn(priceList, itemId)) continue;
    const isWeekly = weeklyItems.has(itemId) && !!book.weekly;
    const date = isWeekly ? book.weekly!.date : book.date;
    const url = isWeekly ? book.weekly!.url : book.url;
    const price = Math.round(rawPrice * 100) / 100;
    const prev = latestByItem.get(itemId);
    const baseline = prev ? (prev.date < date ? prev.price : null) : snapshot?.[itemId] ?? null;
    const reason = priceAnomaly(baseline, price);
    if (reason) flagged++;
    staged.push({ kind: isWeekly ? "weekly" : "market", itemId, price, date, url, period: book.period ?? null, flagged: !!reason, flagReason: reason });
  }
  if (!staged.length) return { total: 0, flagged: 0 };
  const quotes = priceList as Record<string, { unit: string } | undefined>;
  await prisma.$transaction(staged.map(row => {
    const date = new Date(row.date + "T00:00:00.000Z");
    const unit = quotes[row.itemId]?.unit ?? "";
    const data = {
      price: row.price, unit, period: row.period, sourceName: book.source, url: row.url,
      flagged: row.flagged, flagReason: row.flagReason, crawledAt: new Date(),
    };
    return prisma.foodPriceHistory.upsert({
      where: { sourceKey_kind_itemId_date: { sourceKey: key, kind: row.kind, itemId: row.itemId, date } },
      create: { sourceKey: key, kind: row.kind, itemId: row.itemId, date, ...data },
      update: data,
    });
  }));
  return { total: staged.length, flagged };
}

export type PricePoint = { date: string; price: number; unit: string; sourceName: string };

export async function readPriceTrend(sourceKey: string, itemId: string, days: number): Promise<PricePoint[]> {
  const prisma = getPrisma();
  const since = new Date(Date.now() - days * 86400000);
  const rows = await prisma.foodPriceHistory.findMany({
    where: { sourceKey, itemId, flagged: false, date: { gte: since } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    select: { date: true, price: true, unit: true, sourceName: true },
  });
  const byDay = new Map<string, PricePoint>();
  for (const row of rows) {
    byDay.set(day(row.date), { date: day(row.date), price: row.price, unit: row.unit, sourceName: row.sourceName });
  }
  return [...byDay.values()];
}
