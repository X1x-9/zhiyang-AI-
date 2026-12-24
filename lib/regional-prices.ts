// Mainland city names from china-division 2.7.0 (modood/Administrative-divisions-of-China).
import regions from "../content/price-regions.json";
export type PriceFallback = { kind: "national"; areas: number; date: string };
export type PriceBook = {
  area: string;
  date: string;
  source: string;
  url: string;
  values: Record<string, number>;
  checked: string;
  period?: string;
  weekly?: { date: string; url: string; items: string[] };
  /** Latest announcement is past its feed window; values are kept as recent crawled prices. */
  stale?: boolean;
  /** itemId -> date for values carried over from an earlier crawl of this region. */
  recent?: Record<string, string>;
  /** itemId -> provenance for values filled from other regions' recent prices. */
  fallback?: Record<string, PriceFallback>;
  cached?: boolean;
};

export function regionFor(city: string) {
  const name = city.trim().replace(/[\s·,，]/g, "");
  if (!name) return "";
  if (/^(重庆|两江新区|chongqing|渝北区|渝中区|沙坪坝区|万州区|九龙坡区|南岸区|巴南区)/i.test(name)) return "重庆";
  for (const [province, cities] of Object.entries(regions)) {
    const short = province.replace(/(?:壮族|回族|维吾尔)?自治区$|[省市]$/,"");
    if (name === short || name.startsWith(province) || (name.startsWith(short) && cities.some(c => name.slice(short.length).startsWith(c.replace(/市$/,""))))) return short;
    if (cities.some(c => name === c || name === c.replace(/市$/,"") || name.startsWith(c))) return short;
  }
  return "";
}

export function priceFor(book: PriceBook | undefined, id: string) {
  return id.startsWith("home-") ? book?.values[id] : undefined;
}
