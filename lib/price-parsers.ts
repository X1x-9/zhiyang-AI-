// Pure parsers for regional retail price bulletins. No network or database access.
// Every parser returns values keyed by catalog item id ("home-...") in 元/500克 (milk: 元/250ml).

export type ParsedPrices = { date?: string; values: Record<string, number> };

export const PRICE_LABELS: Record<string, string> = {
  粳米: "rice", 大众粳米: "rice", 大米: "rice", 籼米: "rice", 早籼米: "rice",
  面粉: "flour", 标面粉: "flour", 标准粉: "flour", 富强粉: "flour", 小麦粉: "flour",
  切面: "noodle", 鲜面: "noodle", 面条: "noodle", 米线: "rice-noodle", 米粉: "rice-noodle",
  小米: "millet", 绿豆: "mung", 黄豆: "soybean", 大豆: "soybean", 红豆: "red-bean", 红小豆: "red-bean", 赤豆: "red-bean",
  花生米: "groundnut", 花生: "groundnut",
  后腿精瘦肉: "pork", 精瘦肉: "pork", 猪瘦肉: "pork", 猪肉里脊肉: "pork", 猪里脊: "pork", 猪肉精瘦肉: "pork", 猪肉: "pork", 鲜猪肉: "pork",
  三线肉: "belly", 五花肉: "belly", 猪肋条肉: "belly", 肋条肉: "belly", 猪肉五花肉: "belly",
  纤排骨: "ribs", 肋排: "ribs", 排骨: "ribs", 猪排骨: "ribs",
  牛腩: "brisket", 牛肉牛腩: "brisket", 牛肉: "beef", 牛肉去骨: "beef", 牛腱: "beef", 牛腱子: "beef", 牛腱子肉: "beef", 鲜牛肉: "beef",
  带骨羊后腿: "lamb", 羊肉: "lamb", 带骨鲜羊肉: "lamb", 鲜羊肉: "lamb",
  鸡肉: "chicken", 白条鸡: "chicken", 鸡肉白条鸡: "chicken",
  鸭肉: "duck", 普通鸡蛋: "egg", 鸡蛋: "egg", 鸡场蛋: "egg",
  牛奶: "milk", 鲜奶: "milk", 纯牛奶: "milk",
  草鱼: "carp", 活草鱼: "carp", 黄花鱼: "yellowfish", 黄鱼: "yellowfish", 鲈鱼: "bass", 鱿鱼: "squid", 基围虾: "shrimp",
  豆腐: "tofu",
  白菜: "napa", 大白菜: "napa", 青菜: "greens", 小白菜: "greens", 油菜: "greens", 上海青: "greens",
  生菜: "lettuce", 芹菜: "celery", 西芹: "celery", 白芹菜: "celery", 菠菜: "spinach", 韭菜: "chive", 黄瓜: "cucumber", 青瓜: "cucumber",
  土豆: "potato", 马铃薯: "potato", 茄子: "eggplant", 圆茄子: "eggplant", 西红柿: "tomato", 番茄: "tomato",
  白萝卜: "radish", 萝卜: "radish", 胡萝卜: "carrot", 红萝卜: "carrot",
  冬瓜: "wintermelon", 南瓜: "pumpkin", 老南瓜: "pumpkin", 西兰花: "broccoli", 西蓝花: "broccoli",
  花菜: "cauliflower", 菜花: "cauliflower", 白花菜: "cauliflower", 花椰菜: "cauliflower",
  青椒: "pepper", 尖椒: "pepper", 甜椒: "pepper", 菜椒: "pepper", 青圆椒: "pepper", 青尖椒: "pepper",
  洋葱: "onion", 葱头: "onion",
  包菜: "cabbage", 卷心菜: "cabbage", 莲花白: "cabbage", 圆白菜: "cabbage", 包心菜: "cabbage",
  山药: "yam", 藕: "lotus", 莲藕: "lotus",
  香菇: "shiitake", 鲜香菇: "shiitake", 蘑菇: "mushroom", 鲜蘑菇: "mushroom", 口蘑: "mushroom",
  平菇: "oyster-mushroom", 金针菇: "enoki",
  西葫芦: "zucchini", 豆角: "bean-pod", 豇豆: "bean-pod", 四季豆: "bean-pod",
  毛豆: "edamame", 黄豆芽: "soy-sprout", 红薯: "sweet",
  苹果: "apple", 富士苹果: "apple", 香蕉: "banana", 酥梨: "pear", 梨: "pear", 西瓜: "watermelon", 橙子: "orange", 脐橙: "orange", 葡萄: "grape",
};

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value)).trim();

export function lookupItem(label: unknown): string | undefined {
  const clean = text(label).replace(/\s+/g, "").replace(/[（(][^（）()]*[）)]/g, "");
  return PRICE_LABELS[clean];
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = text(value).replace(/,/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pad2 = (s: string) => s.padStart(2, "0");

function put(values: Record<string, number>, id: string | undefined, price: number) {
  if (!id || !Number.isFinite(price)) return;
  const key = "home-" + id;
  if (values[key] === undefined) values[key] = round2(price);
}

export function priceAnomaly(previous: number | null, value: number): string | null {
  if (previous === null || !Number.isFinite(previous) || previous <= 0) return null;
  const ratio = value / previous;
  if (ratio > 2.5) return `较上次 ${previous} 上涨 ${Math.round((ratio - 1) * 100)}%`;
  if (ratio < 0.4) return `较上次 ${previous} 下降 ${Math.round((1 - ratio) * 100)}%`;
  return null;
}

// Reads a SheetJS worksheet into a sparse 2-D array without trusting !ref.
export function sheetRows(sheet: Record<string, unknown>, maxRow = 400): unknown[][] {
  const rows: unknown[][] = [];
  for (const key of Object.keys(sheet ?? {})) {
    if (key[0] === "!") continue;
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) continue;
    let col = 0;
    for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
    const r = Number(m[2]) - 1;
    const c = col - 1;
    if (r < 0 || r >= maxRow || c < 0 || c > 80) continue;
    const cell = sheet[key] as { v?: unknown } | undefined;
    if (!cell || cell.v === undefined) continue;
    const row = (rows[r] ||= []);
    row[c] = cell.v;
  }
  for (let i = 0; i < rows.length; i++) rows[i] ||= [];
  return rows;
}

function proseText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&emsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveFoodName(raw: string): string | undefined {
  const base = text(raw).replace(/^[（(]?[一二三四五六七八九十\d]+[）)、.．]\s*/, "");
  const candidates = [base];
  const de = base.lastIndexOf("的");
  if (de >= 0) candidates.push(base.slice(de + 1));
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length) candidates.push(words[words.length - 1]);
  for (let len = 2; len <= 6; len++) candidates.push(base.slice(-len));
  for (const candidate of candidates) {
    const id = lookupItem(candidate);
    if (id) return id;
  }
  return undefined;
}

const takeYuan = (segment: string) => Array.from(segment.matchAll(/(\d+(?:\.\d+)?)\s*元/g), m => Number(m[1]));

function cutPrefix(prefix: string) {
  let out = prefix;
  const cut = Math.max(...["：", ":", "，", ",", "；", ";", " "].map(ch => out.lastIndexOf(ch)));
  if (cut >= 0) out = out.slice(cut + 1);
  return out.replace(/^(?:其中|监测的|其中[:：])/, "").trim();
}

/** 贵阳市发改委「主要粮油副食品每日监测表」xlsx rows. */
export function parseGuiyangRows(rows: unknown[][]): ParsedPrices {
  const values: Record<string, number> = {};
  let date: string | undefined;
  const headerIndex = rows.findIndex(row => {
    const cells = (row || []).map(text);
    return cells.includes("商品名称") && cells.includes("单位");
  });
  for (const row of rows) {
    const joined = (row || []).map(text).join(" ");
    const m = joined.match(/本期日期[:：]\s*(20\d\d)-(\d{1,2})-(\d{1,2})/);
    if (m && !date) date = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  }
  if (headerIndex < 0) return { date, values };
  const header = rows[headerIndex].map(text);
  const cName = header.indexOf("商品名称");
  const cSpec = header.indexOf("规格");
  const cUnit = header.indexOf("单位");
  const cPrice = header.findIndex(h => h.includes("农贸市场及超市均价"));
  if (cName < 0 || cUnit < 0 || cPrice < 0) return { date, values };
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const name = text(row[cName]).replace(/\s+/g, "");
    const spec = text(row[cSpec]).replace(/\s+/g, "");
    const unit = text(row[cUnit]).replace(/\s+/g, "");
    if (!name || name.includes("备注")) continue;
    if (!/^元\/(?:500克|500g)$/i.test(unit)) continue;
    const price = toNumber(row[cPrice]);
    if (price === null || price < 0.1 || price > 300) continue;
    if (name === "猪肉") {
      put(values, spec === "精瘦肉" ? "pork" : spec === "五花肉" ? "belly" : undefined, price);
    } else {
      put(values, lookupItem(name), price);
    }
  }
  return { date, values };
}

/** 上海市「主要主副食品品种价格信息表」xls: 品种/规格/单位/均价 rows. */
export function parseShanghaiRows(rows: unknown[][]): ParsedPrices {
  const values: Record<string, number> = {};
  const joinedAll = rows.map(row => (row || []).map(text).join(" ")).join(" ");
  const dm = joinedAll.match(/采价时间[:：]\s*(20\d\d)年(\d{1,2})月(\d{1,2})日/);
  const date = dm ? `${dm[1]}-${pad2(dm[2])}-${pad2(dm[3])}` : undefined;
  const hi = rows.findIndex(row => text((row || [])[0]) === "品种");
  if (hi < 0) return { date, values };
  const names = rows[hi] || [];
  const specs = rows[hi + 1] || [];
  const units = rows[hi + 2] || [];
  const averages = rows[hi + 3] || [];
  for (let c = 2; c < names.length; c++) {
    const name = text(names[c]).replace(/\s+/g, "");
    if (!name) continue;
    const unit = text(units[c]).replace(/\s+/g, "");
    if (!/^元\/(?:500克|500g)$/i.test(unit)) continue;
    const price = toNumber(averages[c]);
    if (price === null || price < 0.1 || price > 300) continue;
    const spec = text(specs[c]).replace(/\s+/g, "");
    let id: string | undefined;
    if (name === "鲜猪肉") id = spec === "精瘦肉" ? "pork" : spec === "肋条肉" ? "belly" : spec === "肋排" ? "ribs" : undefined;
    else if (name === "鲜牛肉") id = spec.includes("牛腩") ? "brisket" : spec.includes("腱子") ? "beef" : undefined;
    else if (name === "鲜羊肉") id = "lamb";
    else if (name === "鸡肉") id = "chicken";
    else if (name === "鸡蛋") id = "egg";
    else id = lookupItem(name);
    put(values, id, price);
  }
  return { date, values };
}

/** 昆明市「重要民生商品价格信息公布表」xlsx: reads the comparison sheet (集市 first, 超市 fills gaps). */
export function parseKunmingSheets(sheets: { name: string; rows: unknown[][] }[]): ParsedPrices {
  let date: string | undefined;
  for (const sheet of sheets) {
    for (const row of sheet.rows.slice(0, 8)) {
      const m = (row || []).map(text).join(" ").match(/报价时间[:：]\s*(20\d\d)年(\d{1,2})月(\d{1,2})日/);
      if (m) { date = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`; break; }
    }
    if (date) break;
  }
  const sheet = sheets.find(s => s.name.includes("对比分析"));
  const values: Record<string, number> = {};
  if (!sheet) return { date, values };
  const buckets: Record<"super" | "market", Record<string, number>> = { super: {}, market: {} };
  let section: "super" | "market" | null = null;
  let cName = -1, cUnit = -1, cPrice = -1;
  for (const row of sheet.rows) {
    const cells = (row || []).map(text);
    const joined = cells.join("");
    if (joined.includes("超市品种均价对比")) { section = "super"; cName = -1; continue; }
    if (joined.includes("集市品种均价对比")) { section = "market"; cName = -1; continue; }
    if (joined.includes("单店异常波动") || joined.includes("惠民销售")) break;
    if (!section) continue;
    if (cells.includes("品种") && cells.some(c => c.includes("707均价"))) {
      cName = cells.indexOf("品种");
      cUnit = cells.indexOf("单位");
      cPrice = cells.findIndex(c => c.includes("707均价"));
      continue;
    }
    if (cName < 0 || cPrice < 0) continue;
    const name = (cells[cName] || "").replace(/\s+/g, "");
    const unit = (cells[cUnit] || "").replace(/\s+/g, "");
    const price = toNumber(cells[cPrice]);
    if (!name || price === null || price <= 0) continue;
    let id = lookupItem(name);
    if (!id) {
      if (name === "猪后腿肉") id = "pork";
      else if (name === "猪五花肉") id = "belly";
      else if (name === "猪排骨") id = "ribs";
      else if (name === "纯牛奶") id = "milk";
    }
    if (!id) continue;
    let normalized: number;
    if (id === "milk") {
      if (!/盒/.test(unit)) continue;
      normalized = price;
    } else if (/公斤|千克|kg/i.test(unit)) {
      normalized = price / 2;
    } else if (/500克|500g|斤/.test(unit)) {
      normalized = price;
    } else continue;
    if (normalized < 0.1 || normalized > 300) continue;
    if (buckets[section]["home-" + id] === undefined) buckets[section]["home-" + id] = round2(normalized);
  }
  Object.assign(values, buckets.super, buckets.market);
  return { date, values };
}

/** 成德眉资四市周报 xlsx (德阳附件): reads the 成都市 section only. */
export function parseChengduRows(rows: unknown[][]): ParsedPrices {
  const values: Record<string, number> = {};
  const start = rows.findIndex(row => (row || []).map(text).join("").includes("成都市主副食品价格监测周报"));
  if (start < 0) return { values };
  let date: string | undefined;
  let hi = -1, cUnit = -1, cPrice = -1, cNote = -1;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i] || [];
    const cells = row.map(text);
    const joined = cells.join("");
    if (i > start && /主副食品价格监测周报/.test(joined) && !joined.includes("成都")) break;
    const dm = joined.match(/采价日期[:：]\s*(20\d\d)年(\d{1,2})月(\d{1,2})日/);
    if (dm && !date) date = `${dm[1]}-${pad2(dm[2])}-${pad2(dm[3])}`;
    if (cells.includes("项目名称")) {
      hi = i;
      cNote = cells.findIndex(c => c.includes("指标解释"));
      cUnit = cells.indexOf("单位");
      cPrice = cells.indexOf("本期价格");
      continue;
    }
    if (hi < 0 || i <= hi) continue;
    const name = text(row[0]).replace(/\s+/g, "");
    if (!name) continue;
    const unit = text(row[cUnit]).replace(/\s+/g, "");
    const note = cNote >= 0 ? text(row[cNote]) : "";
    const price = toNumber(row[cPrice]);
    if (price === null || price < 0.1 || price > 300) continue;
    let id: string | undefined;
    if (name.startsWith("猪肉")) {
      if (name.includes("精瘦肉")) id = "pork";
      else if (name.includes("肋条肉")) id = "belly";
      else if (name.includes("肋排")) id = "ribs";
    } else {
      id = lookupItem(name.replace(/(散装|袋装)$/, ""));
    }
    if (!id) continue;
    if (id === "milk") {
      if (!/^元\/盒$/.test(unit) || !/250ml/i.test(note)) continue;
    } else if (!/^元\/(?:500克|500g)$/i.test(unit)) continue;
    put(values, id, price);
  }
  return { date, values };
}

/** 北京价格网 每日菜价 template JSON. Rows: names, 成交量, 批发价, 农贸零售价, 超市零售价 (元/斤). */
export function parseBeijingVeg(json: unknown): ParsedPrices {
  const values: Record<string, number> = {};
  const data = (json as { data?: { exeNo?: string; dateStr?: string; data?: unknown[][] } })?.data;
  const rows = data?.data;
  if (!Array.isArray(rows) || rows.length < 4) return { values };
  const names = rows[0] || [];
  const retail = rows[3] || [];
  for (let i = 0; i < names.length; i++) {
    const id = lookupItem(names[i]);
    if (!id) continue;
    const price = toNumber(retail[i]);
    if (price === null || price < 0.1 || price > 300) continue;
    put(values, id, price);
  }
  const m = text(data?.exeNo).match(/^(20\d\d)-(\d{1,2})-(\d{1,2})$/);
  let date = m ? `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` : undefined;
  if (!date) {
    const cn = text(data?.dateStr).match(/(20\d\d)年(\d{1,2})月(\d{1,2})日/);
    if (cn) date = `${cn[1]}-${pad2(cn[2])}-${pad2(cn[3])}`;
  }
  return { date, values };
}

/** 北京价格网 每日粮油/肉蛋水产 JSON (price03 = 农贸零售价). */
export function parseBeijingDaily(json: unknown): ParsedPrices {
  const values: Record<string, number> = {};
  const root = (json ?? {}) as { oilList?: unknown[]; meatList?: unknown[] };
  let date: string | undefined;
  const consider = (day: string) => {
    if (/^20\d\d-\d{2}-\d{2}$/.test(day) && (!date || day > date)) date = day;
  };
  for (const entry of root.oilList ?? []) {
    const e = entry as Record<string, unknown>;
    const name = text(e.ItemName).replace(/\s+/g, "");
    const price = toNumber(e.price03);
    consider(text(e.PriceDate));
    if (!name || price === null || price <= 0) continue;
    put(values, lookupItem(name), price);
  }
  for (const entry of root.meatList ?? []) {
    const e = entry as Record<string, unknown>;
    const name = text(e.ItemName).replace(/\s+/g, "");
    const level = text(e.ItemLevel).replace(/\s+/g, "");
    const price = toNumber(e.price03);
    consider(text(e.PriceDate));
    if (!name || price === null || price <= 0) continue;
    let id: string | undefined;
    if (name === "鲜猪肉") id = level.includes("精瘦肉") ? "pork" : undefined;
    else if (name === "鲜牛肉") id = level.includes("牛腩") ? "brisket" : undefined;
    else if (name === "鲜羊肉") id = "lamb";
    else if (name === "白条鸡") id = "chicken";
    else if (name === "鸡蛋") id = "egg";
    else if (name === "鸭子") id = "duck";
    else if (name === "草鱼") id = "carp";
    else id = lookupItem(name);
    put(values, id, price);
  }
  return { date, values };
}

/** 长沙「重要民生商品价格周报」HTML prose: items priced as「X均价为每500克a元、b元」. */
export function parseChangshaHtml(html: string): ParsedPrices {
  const text = proseText(html);
  const values: Record<string, number> = {};
  const date = text.match(/发布时间[:：]\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  for (const m of text.matchAll(/([^。]*?)均价为每500克\s*((?:\d+(?:\.\d+)?\s*元[、，]?)+)/g)) {
    const prices = takeYuan(m[2]);
    const prefix = cutPrefix(m[1]);
    if (!prices.length || !prefix) continue;
    const names = prefix.split("、").map(s => s.trim()).filter(Boolean);
    if (names.length === prices.length) {
      names.forEach((name, i) => put(values, resolveFoodName(name), prices[i]));
    } else if (prices.length === 1) {
      put(values, resolveFoodName(names[names.length - 1] ?? ""), prices[0]);
    }
  }
  return { date, values };
}

/** 西安「菜篮子」价格监测 HTML prose (重要民生商品 + 蔬菜市场价格两页共用). */
export function parseXianHtml(html: string): ParsedPrices {
  const text = proseText(html);
  const values: Record<string, number> = {};
  let date: string | undefined;
  const meta = html.match(/name=["']PubDate["'][^>]*content=["'](\d{4}-\d{1,2}-\d{1,2})/i);
  if (meta) {
    const [y, mo, d] = meta[1].split("-");
    date = `${y}-${pad2(mo)}-${pad2(d)}`;
  } else {
    const cn = text.match(/[（(](\d{4})-(\d{1,2})-(\d{1,2})[）)]/);
    if (cn) date = `${cn[1]}-${pad2(cn[2])}-${pad2(cn[3])}`;
  }
  for (const m of text.matchAll(/([^。]*?)全市平均零售价每500克(?:分别)?为\s*((?:\d+(?:\.\d+)?\s*元[、，]?)+)/g)) {
    const prices = takeYuan(m[2]);
    const prefix = m[1].replace(/^.*?[，,：:；;]\s*/, "").trim();
    if (!prices.length || !prefix) continue;
    const names = prefix.split("、").map(s => s.trim()).filter(Boolean);
    if (names.length === prices.length) {
      names.forEach((name, i) => put(values, resolveFoodName(name), prices[i]));
    } else if (prices.length === 1) {
      put(values, resolveFoodName(names[names.length - 1] ?? ""), prices[0]);
    }
  }
  for (const m of text.matchAll(/品种为([^，；。]+?)[，；][^。]*?全市平均零售价每500克分别为\s*((?:\d+(?:\.\d+)?\s*元[、，]?)+)/g)) {
    const prices = takeYuan(m[2]);
    const names = m[1].split("、").map(s => s.trim()).filter(Boolean);
    if (names.length !== prices.length) continue;
    names.forEach((name, i) => put(values, resolveFoodName(name), prices[i]));
  }
  return { date, values };
}

const HZ_ITEMS: Record<string, string> = {
  猪全精肉: "pork", 猪肋条肉: "belly", 牛腩: "brisket", 牛腱子: "beef", 羊肉: "lamb",
  白条鸡: "chicken", 鸡肉: "chicken", 鸡蛋: "egg", 草鱼: "carp", 鸭肉: "duck",
  青菜: "greens", 小白菜: "greens", 芹菜: "celery", 菠菜: "spinach", 大白菜: "napa", 黄瓜: "cucumber",
  西红柿: "tomato", 土豆: "potato", 茄子: "eggplant", 胡萝卜: "carrot", 冬瓜: "wintermelon", 生菜: "lettuce",
  韭菜: "chive", 四季豆: "bean-pod", 豇豆: "bean-pod", 毛豆: "edamame", 花菜: "cauliflower", 青椒: "pepper",
  尖椒: "pepper", 圆白菜: "cabbage", 包心菜: "cabbage", 西兰花: "broccoli", 西葫芦: "zucchini",
  香菇: "shiitake", 金针菇: "enoki", 平菇: "oyster-mushroom", 蘑菇: "mushroom", 莲藕: "lotus", 山药: "yam",
  苹果: "apple", 香蕉: "banana", 西瓜: "watermelon", 梨: "pear", 橙子: "orange", 葡萄: "grape",
};

/** 浙江商务预报「杭州市生活必需品市场运行情况」HTML prose (元/公斤 → 元/500克). */
export function parseHangzhouHtml(html: string): ParsedPrices {
  const text = proseText(html);
  const values: Record<string, number> = {};
  let date: string | undefined;
  const range = text.match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*[-—–~～至]+\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);
  if (range) date = `${range[4] ?? range[1]}-${pad2(range[5])}-${pad2(range[6])}`;
  if (!date) date = text.match(/发布时间[:：]\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  const sentences = text.split(/[。\n]/).map(s => s.trim()).filter(Boolean);
  for (const sentence of sentences) {
    if (/批发|预测|下周/.test(sentence) || !/元\/公斤/.test(sentence)) continue;
    for (const [name, id] of Object.entries(HZ_ITEMS)) {
      if (values["home-" + id] !== undefined) continue;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = sentence.match(new RegExp(escaped + "[^0-9]{0,12}?(\\d+(?:\\.\\d+)?)\\s*元\\/公斤"));
      if (!m) continue;
      const price = Number(m[1]) / 2;
      if (price >= 0.1 && price <= 300) put(values, id, price);
    }
  }
  return { date, values };
}
