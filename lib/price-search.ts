import { FOOD_REFERENCE } from "./food-data";
import { mealCatalog, priceList, type ItemId } from "./meal-catalog";
import { marketFoods } from "./market-foods";

// Alias matching is for lookup only. Cuts and prepared dishes keep distinct keys and units.
const terms: Partial<Record<ItemId, string>> = {
  "home-pork": "猪肉 精瘦肉 瘦肉 瘦猪肉 猪瘦肉 猪里脊 猪里脊肉 里脊肉 里脊 肉丝 猪肉丝 猪肉片 鲜猪肉",
  "home-belly": "猪肉 猪五花 红烧肉",
  "home-ribs": "猪肉 排骨 小排骨 猪小排",
  "home-beef": "牛肉 牛腱子肉 牛腱子 瘦牛肉 牛里脊",
  "home-chicken": "鸡肉 鸡胸肉 鸡胸 鸡腿 鸡腿肉 鸡脯肉 白条鸡 白切鸡",
  "home-shrimp": "大虾 虾仁 白灼虾 鲜虾 虾肉",
  "home-rice": "大米 白米 米饭 白米饭 大米饭 生米",
  "home-flour": "馒头 小麦粉 白面 面食",
  "home-noodle": "面条 面食 手擀面 挂面 鲜面条",
  "home-bread": "吐司 全麦吐司 全麦土司",
  "home-sweet": "地瓜 番薯 红苕 甘薯",
  "home-broccoli": "西蓝花 绿花椰菜",
  "home-greens": "小白菜 上海青 油菜 绿叶菜",
  "home-tomato": "西红柿 小番茄",
  "home-cucumber": "青瓜",
  "home-carrot": "红萝卜",
  "home-potato": "马铃薯 洋芋",
  "home-mushroom": "口蘑 白蘑菇 蘑菇",
  "home-salmon": "鲑鱼",
  "home-yogurt": "无糖酸奶 酸乳",
  "home-milk": "鲜奶 纯牛奶 牛乳 全脂牛奶",
  "home-egg": "水煮蛋 白煮蛋 鸡子 鸡蛋白",
  "home-tofu": "内酯豆腐 老豆腐 嫩豆腐 豆腐块",
  "campus-egg": "鸡蛋",
  "campus-tomato": "西红柿炒蛋 西红柿炒鸡蛋 番茄炒鸡蛋 鸡蛋",
  "campus-pork": "猪肉 猪肉丝 蘑菇肉丝",
  "campus-pepper-pork": "猪肉 青椒炒肉 猪肉丝",
  "campus-braised-pork": "猪肉 五花肉",
  "campus-winter-ribs": "猪肉 猪排骨 排骨汤",
  "campus-leg": "鸡肉 卤鸡腿",
  "campus-chicken": "鸡肉 香菇炖鸡",
  "campus-potato": "马铃薯 洋芋",
  "campus-cucumber": "青瓜",
  "campus-drink": "豆奶 豆乳 无糖豆浆",
  "campus-rice": "白饭 白米饭 大米饭",
};
const keys: Record<string, string> = {
  pork: "猪肉 肉类 畜肉 红肉", beef: "牛肉 肉类 畜肉 红肉", lamb: "羊肉 肉类 畜肉 红肉",
  chicken: "鸡肉 肉类 禽肉", duck: "鸭肉 肉类 禽肉", fish: "鱼肉 鱼类 水产 鱼虾",
  shell: "虾类 海鲜 水产 鱼虾", mollusc: "海鲜 水产 贝类", egg: "蛋类 蛋奶",
  tofu: "豆制品 大豆", soy: "豆制品 大豆", soymilk: "豆制品 大豆",
  milk: "乳制品 奶类 蛋奶", yogurt: "乳制品 奶类 蛋奶", mushroom: "菌菇 菌类",
  nut: "坚果", peanut: "花生", mung: "杂豆", redbean: "杂豆", chickpea: "杂豆",
};
const categories = { main: "主菜", grain: "主食 粗粮", nut: "坚果", fruit: "水果", veg: "蔬菜" };
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s()·\-、]/g, "");
const index = Object.entries(priceList).map(([key, quote]) => {
  const id = key as ItemId;
  const names = new Set<string>((terms[id] ?? "").split(" ").filter(Boolean));
  const tags = new Set<string>(id.startsWith("campus-") ? ["食堂", "校园", "外食"] : ["采购", "家常", "食材"]);
  if (quote.price === null) tags.add("缺价");
  const item = marketFoods.find(f => "home-" + f.id === id);
  if (item) {
    item.aliases.forEach(a => names.add(a));
    categories[item.role].split(" ").forEach(t => tags.add(t));
  }
  if (/^home-(rice|flour|noodle|bread|sweet|potato|oats|corn)$|^campus-(rice|bun)$/.test(id)) tags.add("主食");
  if (/^home-(apple|banana|orange)$/.test(id)) tags.add("水果");
  if (/^home-(broccoli|greens|spinach|carrot|tomato|cucumber|mushroom)$/.test(id)) tags.add("蔬菜");
  return { id, quote, names, tags };
});
const byId = new Map(index.map(row => [row.id, row]));
for (const part of new Set(mealCatalog.flatMap(r => r.parts))) {
  const row = byId.get(part.id)!;
  row.names.add(part.name);
  for (const k of part.ingredients) keys[k]?.split(" ").forEach(t => row.tags.add(t));
}
for (const row of index) {
  for (const ref of FOOD_REFERENCE) {
    if (ref.name === row.quote.name || row.names.has(ref.name)) ref.aliases.forEach(a => row.names.add(a));
  }
}

const searchable = index.map(({ id, quote, names, tags }) => ({
  id, quote, tags, title: normalize(quote.name), aliases: Array.from(names, normalize),
}));

export function searchPrices(input: string, prices: Record<string, number> = {}) {
  const words = input.normalize("NFKC").trim().split(/[\s,、;]+/).map(normalize).filter(Boolean);
  const rows = searchable.flatMap(({ id, quote, aliases, tags, title }) => {
    let score = 0;
    for (const q of words) {
      if (q === "已填") {
        if (prices[id] === undefined) return [];
      } else if (title === q) score += 10;
      else if (title.startsWith(q)) score += 8;
      else if (aliases.includes(q)) score += 7;
      else if (title.includes(q)) score += 6;
      else if (aliases.some(a => a.includes(q))) score += 4;
      else if (!tags.has(q)) return [];
    }
    return [{ id, quote, score }];
  });
  return rows.sort((a,b) => b.score - a.score);
}
