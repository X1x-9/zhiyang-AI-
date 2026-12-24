import * as XLSX from "@e965/xlsx";
import { regionFor, type PriceBook } from "./regional-prices";
import initial from "../content/retail-prices.json";
import {
  PRICE_LABELS, parseBeijingDaily, parseBeijingVeg, parseChangshaHtml, parseChengduRows,
  parseGuiyangRows, parseHangzhouHtml, parseKunmingSheets, parseShanghaiRows, parseXianHtml,
  sheetRows,
} from "./price-parsers";

type Cadence = "daily" | "weekly" | "monthly";
type Feed = { area: string; source: string; index: string; title?: RegExp; days: number; cadence: Cadence };
export const feeds: Record<string, Feed> = {
  重庆: { area: "重庆市", source: "重庆市发展改革委", index: "https://fzggw.cq.gov.cn/zwgk/zfxxgkml/jgxx/jgfw/jcdt/", title: /重庆市重要民生商品(?:零售)?价格/, days: 65, cadence: "weekly" },
  安徽: { area: "淮北市", source: "淮北市发展改革委", index: "https://fgw.huaibei.gov.cn/jfgs/zyfsp/", title: /重要民生商品零售价格监测报表/, days: 21, cadence: "weekly" },
  江苏: { area: "苏州市", source: "苏州市发展改革委", index: "https://fg.suzhou.gov.cn/szfgw/scdt/nav_list.shtml", title: /苏州市部分农贸市场零售均价/, days: 14, cadence: "daily" },
  辽宁: { area: "辽宁省", source: "辽宁省发展改革委", index: "https://fgw.ln.gov.cn/wjweb/price/MRJQ.aspx", days: 14, cadence: "weekly" },
  福建: { area: "福州市", source: "福州市发展改革委", index: "https://fgw.fuzhou.gov.cn/fgwzwgk/fzgggz/jgysf/msspjgxq/zfsp/", title: /福州市主副食品集超均价表/, days: 14, cadence: "weekly" },
  广东: { area: "广州市", source: "广州市花都区发展改革局（全市均价）", index: "https://www.huadu.gov.cn/zfxxgkml/gzshdqfzhggj/", title: /菜篮子.*商品价格监测表/, days: 14, cadence: "weekly" },
  湖北: { area: "黄石市", source: "黄石市发展改革委", index: "https://fgw.huangshi.gov.cn/xxgk/gkml/sjfb/jgjc/", title: /黄石市主副食品价格/, days: 21, cadence: "weekly" },
  四川: { area: "成都市", source: "成都市发展和改革委员会（成德眉资四市主副食品价格监测周报）", index: "https://www.deyang.gov.cn/info/iList.jsp?cat_id=24666&cur_page=1&node_id=GKdyszf&tm_id=8", days: 21, cadence: "weekly" },
  贵州: { area: "贵阳市", source: "贵阳市发展和改革委员会", index: "https://fgw.guiyang.gov.cn/zwgk/xxgkml/zdlyxx/jggl/zylyfspjgjcrb/", days: 10, cadence: "daily" },
  云南: { area: "昆明市", source: "昆明市发展和改革委员会", index: "https://fgw.km.gov.cn/zfxxgklm/fdzdgknr/zdlyxxgk/jghsf/", days: 21, cadence: "weekly" },
  湖南: { area: "长沙市", source: "长沙市发展和改革委员会", index: "https://fgw.changsha.gov.cn/fzgg/wjgl_31459/wfxw_17577/jcyjyycfx/", days: 21, cadence: "weekly" },
  陕西: { area: "西安市", source: "西安市发展和改革委员会", index: "https://xadrc.xa.gov.cn/xxgk/jgjc/1.html", days: 21, cadence: "weekly" },
  北京: { area: "北京市", source: "北京市价格监测中心（北京价格网）", index: "https://www.beijingprice.cn/mrjg/", days: 7, cadence: "daily" },
  上海: { area: "上海市", source: "上海市发展和改革委员会", index: "https://fgw.sh.gov.cn/fgw_jgjgdt/index.html", days: 10, cadence: "daily" },
  浙江: { area: "杭州市", source: "杭州市商务局（浙江商务预报）", index: "https://cif.mofcom.gov.cn/newsite/content/content/front/listPage?blockid=1086127", days: 45, cadence: "weekly" },
};

const names = PRICE_LABELS;

function plain(s: string) {
  return s.replace(/<[^>]*>|&(?:nbsp|ensp|emsp|#160);|\s+/gi, "").normalize("NFKC").replace(/∕/g, "/");
}
export function extractPrices(key: string, html: string) {
  const values: Record<string, number> = {};
  function put(label: string, unit: string, raw: string) {
    const item = names[label.replace(/^\d+[.、]/, "").replace(/\(零售价\)$/, "")];
    if (!item || !/^\d+(\.\d+)?$/.test(raw)) return;
    const factor = item === "milk" ? (/^元\/250ml/i.test(unit) ? 1 : /^元\/500ml/i.test(unit) ? 0.5 : 0)
      : /^元\/(?:500克|500g|斤)$/i.test(unit) ? 1 : /^元\/(?:公斤|千克|kg)$/i.test(unit) ? 0.5 : 0;
    const price = Math.round(Number(raw) * factor * 100) / 100;
    if (price >= 0.1 && price <= 300) values["home-" + item] ??= price;
  }
  const doc = plain(html);
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const c = Array.from(row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi), m => plain(m[1]));
    if (key === "重庆") {
      for (let i = 0; i + 2 < c.length; i += 3) if (c[i].endsWith("(零售价)")) put(c[i], c[i + 1], c[i + 2]);
    } else if (key === "江苏") {
      if (c.length === 3 && /单位:元\/500[g克]/i.test(doc) && /^\d+$/.test(c[0])) put(c[1].replace("牛肉(牛腩)", "牛腩"), "元/斤", c[2]);
    } else if (key === "广东") {
      if (c.length === 5 && doc.includes("全市菜篮子平均零售价") && doc.includes("计价单位:元/斤")) put(c[1].split("(")[0], "元/斤", c[4]);
    } else {
      const i = c.findIndex(x => x.startsWith("元/"));
      if (i < 1 || !c[i + 1]) continue;
      if (key === "安徽" && !doc.includes("本周上周")) continue;
      const label = key === "安徽" ? c[i - 1] : /猪肉/.test(c[i - 2] ?? "") && /精瘦肉|五花肉|肋条肉/.test(c[i - 1]) ? c[i - 1] : c[i - 2] || c[i - 1];
      put(label, c[i], c[i + 1]);
    }
  }
  return values;
}

async function readBytes(url: string) {
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000), headers: { "User-Agent": "ZhiyangAI-PriceMonitor/1.0" } });
  if (!response.ok || !response.body) throw Error("HTTP " + response.status);
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 2500000) { await reader.cancel(); throw Error("page too large"); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
async function read(url: string) {
  const buf = await readBytes(url);
  return new TextDecoder(/charset\s*=\s*["']?gb/i.test(buf.subarray(0, 1500).toString()) ? "gb18030" : "utf-8").decode(buf);
}
async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000), headers: { "User-Agent": "ZhiyangAI-PriceMonitor/1.0" } });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}
function anchors(html: string, baseUrl: string) {
  return Array.from(html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)).map(m => {
    let url: string | null = null;
    try { url = new URL(m[1], baseUrl).href; } catch { url = null; }
    return { url, title: plain(m[2]) };
  }).filter((a): a is { url: string; title: string } => !!a.url);
}

function inDate(date: string, days: number) {
  const age = Date.now() - Date.parse(date + "T00:00:00+08:00");
  return age >= 0 && age < days * 86400000;
}
function recent(book: PriceBook, feed: Feed) { return inDate(book.date, feed.days); }

function makeBook(key: string, date: string | undefined, values: Record<string, number>, url: string): PriceBook {
  const feed = feeds[key];
  if (!date) throw Error("缺少公告日期");
  const clean: Record<string, number> = {};
  for (const [id, price] of Object.entries(values)) {
    if (id.startsWith("home-") && Number.isFinite(price) && price >= 0.1 && price <= 300) clean[id] = Math.round(price * 100) / 100;
  }
  const count = Object.keys(clean).length;
  if (count < 5) throw Error("价格不足 " + count);
  if (!inDate(date, feed.days)) throw Error("超过时效 " + date);
  return { area: feed.area, source: feed.source, url, date, checked: new Date().toISOString(), values: clean };
}

async function chongqingVegetables() {
  const index = "https://nyncw.cq.gov.cn/xxgk_161/sczx/";
  const links = await read(index);
  const href = Array.from(links.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi))
    .find(m => plain(m[2]).startsWith("重庆农产品及农资价格周报"))?.[1];
  if (!href || !/^\.\/\d{6}\/t\d{8}_\d+\.html$/.test(href)) throw Error("找不到周报");
  const url = new URL(href, index).href;
  const article = await read(url);
  const date = plain(article).match(/日期:(20\d\d-\d\d-\d\d)/)?.[1];
  if (!date || !inDate(date, 21)) throw Error("周报超期");
  const picture = Array.from(article.matchAll(/<img [^>]*src=["'](\.\/W\d+_ORIGIN\.png)["']/gi))[4]?.[1];
  if (!picture) throw Error("周报版面变化");
  const { readVegetables } = await import("./cq-vegetables");
  const values = await readVegetables(await readBytes(new URL(picture, url).href));
  return { weekly: { date, url, items: Object.keys(values) }, values };
}

async function marketReport(key: string): Promise<PriceBook> {
  const feed = feeds[key];
  let url = feed.index;
  let html = await read(url);
  if (feed.title) {
    const anchor = anchors(html, url).find(a => feed.title!.test(a.title) && /(?:htm|shtml)/i.test(a.url));
    if (!anchor) throw Error("未找到价格公告");
    if (new URL(anchor.url).origin !== new URL(url).origin) throw Error("来源不符");
    url = anchor.url;
    html = await read(url);
  }
  const clean = plain(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ""));
  const date = clean.match(/(?:监测时间|发布时间|发布日期|日期|时间)[:：](20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})/) ??
    clean.match(/(20\d\d)年(\d{1,2})月(\d{1,2})日/);
  if (!date) throw Error("无公告日期");
  const book = { area: feed.area, source: feed.source, url, date: date.slice(1, 4).map(d => d.padStart(2, "0")).join("-"), checked: new Date().toISOString(), values: extractPrices(key, html) };
  if (!recent(book, feed) || Object.keys(book.values).length < 5) throw Error("价格不足或超过时效 " + book.date + " " + Object.keys(book.values).length);
  const period = key === "重庆" ? clean.match(/(20\d\d年\d{1,2}月)重庆市重要民生商品/)?.[1] : null;
  return period ? { ...book, period } : book;
}

function workbookRows(buffer: Buffer) {
  const wb = XLSX.read(buffer, { type: "buffer" });
  return wb.SheetNames.map(name => ({ name, rows: sheetRows(wb.Sheets[name] as unknown as Record<string, unknown>) }));
}

async function crawlGuiyang(): Promise<PriceBook> {
  const index = feeds["贵州"].index;
  const anchor = anchors(await read(index), index).find(a => /贵阳市主要粮油副食品每日监测表/.test(a.title) && /\.html?$/i.test(a.url));
  if (!anchor) throw Error("未找到每日监测表");
  const detail = await read(anchor.url);
  const link = detail.match(/href=["']([^"']+\.xlsx)["']/i)?.[1];
  if (!link) throw Error("未找到监测表附件");
  const sheets = workbookRows(await readBytes(new URL(link, anchor.url).href));
  const parsed = parseGuiyangRows(sheets[0]?.rows ?? []);
  return makeBook("贵州", parsed.date, parsed.values, anchor.url);
}

async function crawlKunming(): Promise<PriceBook> {
  const index = feeds["云南"].index;
  const anchor = anchors(await read(index), index).find(a => /昆明市重要民生商品价格信息公布表/.test(a.title) && /\.s?html?$/i.test(a.url));
  if (!anchor) throw Error("未找到价格信息公布表");
  const detail = await read(anchor.url);
  const link = detail.match(/href=["']([^"']+\.xlsx)["']/i)?.[1];
  if (!link) throw Error("未找到公布表附件");
  const sheets = workbookRows(await readBytes(new URL(link, anchor.url).href));
  const parsed = parseKunmingSheets(sheets);
  return makeBook("云南", parsed.date, parsed.values, anchor.url);
}

async function crawlShanghai(): Promise<PriceBook> {
  const index = feeds["上海"].index;
  const anchor = anchors(await read(index), index).find(a => /上海市主要主副食品品种价格信息表/.test(a.title) && /\.html?$/i.test(a.url));
  if (!anchor) throw Error("未找到价格信息表");
  const detail = await read(anchor.url);
  const link = detail.match(/href=["']([^"']+\.xls)["']/i)?.[1];
  if (!link) throw Error("未找到价格表附件");
  const sheets = workbookRows(await readBytes(new URL(link, anchor.url).href));
  const parsed = parseShanghaiRows(sheets[0]?.rows ?? []);
  return makeBook("上海", parsed.date, parsed.values, anchor.url);
}

async function crawlChengdu(): Promise<PriceBook> {
  const index = feeds["四川"].index;
  const anchor = anchors(await read(index), index).find(a => /成德眉资/.test(a.title) && /主副食品价格监测周报/.test(a.title));
  if (!anchor) throw Error("未找到周报");
  const detail = await read(anchor.url);
  const link = detail.match(/href=["']([^"']+\.xlsx)["']/i)?.[1];
  if (!link) throw Error("未找到周报附件");
  const wb = XLSX.read(await readBytes(new URL(link, anchor.url).href), { type: "buffer" });
  const rows = sheetRows(wb.Sheets[wb.SheetNames[0]] as unknown as Record<string, unknown>, 200);
  const parsed = parseChengduRows(rows);
  return makeBook("四川", parsed.date, parsed.values, anchor.url);
}

async function crawlChangsha(): Promise<PriceBook> {
  const index = feeds["湖南"].index;
  const anchor = anchors(await read(index), index).find(a => /长沙市重要民生商品价格周报/.test(a.title) && /\.html?$/i.test(a.url));
  if (!anchor) throw Error("未找到价格周报");
  const parsed = parseChangshaHtml(await read(anchor.url));
  return makeBook("湖南", parsed.date, parsed.values, anchor.url);
}

async function crawlXian(): Promise<PriceBook> {
  const index = feeds["陕西"].index;
  const list = anchors(await read(index), index);
  const main = list.find(a => /西安市.{0,2}菜篮子.{0,2}重要民生商品价格监测情况/.test(a.title) && /\(\d{4}-\d{1,2}-\d{1,2}\)/.test(a.title));
  if (!main) throw Error("未找到重要民生商品监测情况");
  const veg = list.find(a => /西安市.{0,2}菜篮子.{0,2}蔬菜市场价格监测情况/.test(a.title) && /\(\d{4}-\d{1,2}-\d{1,2}\)/.test(a.title));
  const mainParsed = parseXianHtml(await read(main.url));
  const vegParsed = veg ? parseXianHtml(await read(veg.url)) : null;
  const date = mainParsed.date ?? vegParsed?.date;
  const values = { ...(vegParsed && vegParsed.date === date ? vegParsed.values : {}), ...mainParsed.values };
  return makeBook("陕西", date, values, main.url);
}

async function crawlHangzhou(): Promise<PriceBook> {
  const index = feeds["浙江"].index;
  const anchor = anchors(await read(index), index).find(a => /杭州市/.test(a.title) && /生活必需品市场运行情况/.test(a.title));
  if (!anchor) throw Error("未找到杭州生活必需品周报");
  const parsed = parseHangzhouHtml(await read(anchor.url));
  return makeBook("浙江", parsed.date, parsed.values, anchor.url);
}

async function crawlBeijing(): Promise<PriceBook> {
  const [veg, daily] = await Promise.all([
    readJson("https://www.beijingprice.cn/data/template/93ee358f-fac8-11ee-acc7-00ffefc89a05.json"),
    readJson("https://www.beijingprice.cn/data/drjg/drjg.json"),
  ]);
  const a = parseBeijingVeg(veg);
  const b = parseBeijingDaily(daily);
  let date = a.date ?? b.date;
  let values = { ...b.values, ...a.values };
  if (a.date && b.date && a.date !== b.date) {
    date = a.date > b.date ? a.date : b.date;
    values = a.date > b.date ? a.values : b.values;
  }
  return makeBook("北京", date, values, "https://www.beijingprice.cn/mrjg/");
}

export async function crawlPrices(key: string): Promise<PriceBook> {
  if (key === "重庆") {
    const [book, veg] = await Promise.all([marketReport(key), chongqingVegetables().catch(() => null)]);
    return veg ? { ...book, weekly: veg.weekly, values: { ...book.values, ...veg.values } } : book;
  }
  const specialized: Record<string, () => Promise<PriceBook>> = {
    四川: crawlChengdu, 贵州: crawlGuiyang, 云南: crawlKunming, 湖南: crawlChangsha,
    陕西: crawlXian, 北京: crawlBeijing, 上海: crawlShanghai, 浙江: crawlHangzhou,
  };
  if (specialized[key]) return specialized[key]();
  if (Object.hasOwn(feeds, key)) return marketReport(key);
  throw Error("未接入该地区 " + key);
}

// Past this window a region's own prices are no longer treated as recent.
const STALE_RECENT_DAYS = 90;
const readCache = new Map<string, { until: number; value: PriceBook | null }>();
export async function pricesFor(city: string): Promise<PriceBook | null> {
  const key = regionFor(city);
  if (!key || !Object.hasOwn(feeds, key)) return null;
  const hit = readCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  let value: PriceBook | null = null;
  let store: typeof import("./price-store") | null = null;
  try {
    store = await import("./price-store");
    value = await store.readPriceBook(key);
  } catch {
    value = null;
  }
  if (!value) value = (initial as Record<string, PriceBook>)[key] ?? null;
  if (value && !inDate(value.date, feeds[key].days)) {
    // Keep an outdated announcement as recent crawled prices instead of dropping the region.
    value = inDate(value.date, STALE_RECENT_DAYS) ? { ...value, stale: true } : null;
  }
  if (value && store) {
    let medians: Record<string, import("./price-store").NationalMedian> = {};
    try {
      medians = await store.readNationalMedians();
    } catch {
      medians = {};
    }
    const values = { ...value.values };
    const fallback = { ...(value.fallback ?? {}) };
    for (const [id, median] of Object.entries(medians)) {
      if (values[id] !== undefined) continue;
      values[id] = median.price;
      fallback[id] = { kind: "national", areas: median.areas, date: median.date };
    }
    value = { ...value, values, ...(Object.keys(fallback).length ? { fallback } : {}) };
  }
  readCache.set(key, { value, until: Date.now() + 60000 });
  return value;
}
