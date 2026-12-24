import { FOOD_REFERENCE } from "./food-data";
import { marketFoods, type MarketFood } from "./market-foods";
import type { FoodKey } from "./food-rules";

// A recipe is a proposed combination, not a claim about a vendor's actual ingredients.
// Quotes are per pricing unit. Serving weights and cooking yields are planning assumptions.
export const priceSources = {
  campus: {
    label: "丽水学院食堂 · 2026-03",
    url: "https://hq.lsu.edu.cn/2026/0309/c4328a363593/page.htm",
    note: "按窗口单份价。米饭、豆浆取公示区间上界，现买按同一窗口参考，不含配送费。",
  },
  market: {
    label: "上海崇明农贸市场 · 2026-11-25",
    url: "https://www.shcm.gov.cn/govxxgk/qfzggw/2026-12-11/5c43286c-db58-484b-bfae-5e743f54e4fe.html",
    note: "按主料采购量折算，鸡肉、虾和牛肉按同类零售价估算，不含零星调味料、燃气和损耗。",
  },
  fruit: {
    label: "南京农贸市场 · 2026-12-14 至 18",
    url: "https://fgw.nanjing.gov.cn/njsfzhggwyh/202612/t20261218_6069038.html",
    note: "果蔬按每 500 克均价折算。",
  },
  tofu: {
    label: "南京鼓楼农贸市场 · 2026-08-17",
    url: "https://www.njgl.gov.cn/glqrmzf/202608/t20260817_5894656.html",
    note: "豆腐按内酯豆腐价格作采购参考。",
  },
  grains: {
    label: "淮北零售监测 · 2026-12-16",
    url: "https://fgw.huaibei.gov.cn/jfgs/zyfsp/58066815.html",
    note: "杂豆按干重折算。煮后含水量因做法而异。",
  },
  generic: {
    label: "通用参考价（估算）",
    url: "",
    note: "没有当地公告价和近期采集价的品种，按常见零售价估算；只作参考，不是任何地区的公示价。",
  },
  own: { label: "我的单价", url: "", note: "本次优先采用你在资料页填写的价格。" },
};
export type PriceSource = keyof typeof priceSources;
type Quote = { name: string; unit: string; price: number | null; source: PriceSource };
const market = (name: string, price: number | null, source: PriceSource = "market"): Quote =>
  ({ name, unit: "500 克", price, source });
const campus = (name: string, price: number, unit = "份"): Quote =>
  ({ name, price, unit, source: "campus" });
const marketQuotes = Object.fromEntries(marketFoods.map(f => [
  "home-" + f.id, market(f.name, f.price, f.source),
])) as Record<`home-${MarketFood["id"]}`, Quote>;
export const priceList = {
  "home-rice": market("粳米（生）", 2.8),
  "home-flour": market("面粉", 4),
  "home-noodle": market("切面（生）", 4.5),
  "home-egg": market("鸡蛋", 5.45),
  "home-pork": market("猪肉（精瘦肉）", 15.33),
  "home-beef": market("牛肉（牛腱）", 49.5),
  "home-chicken": market("鸡肉（鸡胸、鸡腿通用）", 13.5),
  "home-shrimp": market("基围虾", 24),
  "home-mushroom": market("蘑菇", 13.67),
  "home-greens": market("青菜", 2.87),
  "home-spinach": market("菠菜", 7.43),
  "home-cucumber": market("黄瓜", 5.53),
  "home-broccoli": market("西兰花", 6.67),
  "home-carrot": market("胡萝卜", 3.5),
  "home-tomato": market("番茄", 6),
  "home-potato": market("土豆", 3.43),
  "home-mung": market("绿豆（干）", 6.99, "grains"),
  "home-tofu": market("豆腐", 1.5, "tofu"),
  "home-apple": market("苹果", 6.9, "fruit"),
  "home-banana": market("香蕉", 3.3, "fruit"),
  "home-orange": market("橙子", 5.3, "fruit"),
  "home-oats": market("燕麦片", 10, "generic"),
  "home-corn": market("玉米", 4, "generic"),
  "home-sweet": market("红薯", 3, "generic"),
  "home-salmon": market("三文鱼", 45, "generic"),
  "home-bread": market("全麦面包", 15, "generic"),
  "home-nuts": market("混合坚果", 50, "generic"),
  "home-peanut": market("花生酱", 16, "generic"),
  "home-milk": { name: "牛奶", unit: "250 毫升", price: 2.8, source: "generic" },
  "home-yogurt": { name: "原味酸奶", unit: "150 克", price: 3, source: "generic" },
  ...marketQuotes,
  "campus-sprouts": campus("清炒绿豆芽", 1),
  "campus-rice": campus("米饭", 1),
  "campus-bun": campus("馒头", 0.5, "个"),
  "campus-egg": campus("茶叶蛋", 1.2, "个"),
  "campus-drink": campus("豆浆", 3, "杯"),
  "campus-tomato": campus("番茄炒蛋", 3),
  "campus-cucumber": campus("清炒黄瓜", 2),
  "campus-greens": campus("清炒青菜", 2),
  "campus-potato": campus("酸辣土豆丝", 2),
  "campus-tofu": campus("家常豆腐", 3),
  "campus-pork": campus("菌菇肉丝", 5),
  "campus-pepper-pork": campus("青椒肉丝", 4),
  "campus-winter-ribs": campus("冬瓜排骨", 4),
  "campus-braised-pork": campus("红烧肉", 5),
  "campus-leg": campus("香卤鸡腿", 5),
  "campus-chicken": campus("香菇鸡块", 6),
  "campus-beef": campus("土豆牛肉", 7),
  "campus-fish": campus("红烧鱼块", 5),
  "campus-shrimp": campus("红烧大虾", 7),
} satisfies Record<string, Quote>;
export type ItemId = keyof typeof priceList;
export type Part = {
  id: ItemId;
  name: string;
  ingredients: FoodKey[];
  grams: number;
  units: number;
  kcal: number;
  protein: number;
};
const foods = new Map<string, { kcal: number; proteinG: number }>(FOOD_REFERENCE.map(f => [f.id, f.per100]));
for (const food of marketFoods) foods.set("market-" + food.id, food.per100);
// Per 100 g, food composition appendix. For a cooked portion of mung beans we
// approximate 1 g dry as 2.5 g cooked. Nutrient values here are estimates only.
export const beanReference = "https://www.nhc.gov.cn/ewebeditor/uploadfile/2018/06/20180613135700290.pdf#page=13";
foods.set("mung-cooked", { kcal: 316 / 2.5, proteinG: 21.6 / 2.5 });
foods.set("mung-sprouts", { kcal: 18, proteinG: 2.1 });
function part(id: ItemId, name: string, ingredients: FoodKey[], units: number, contents: [string, number][]): Part {
  let kcal = 0, protein = 0, grams = 0;
  for (const [food, g] of contents) {
    const per = foods.get(food);
    if (!per) throw new Error("Unknown meal component " + food);
    grams += g;
    kcal += per.kcal * g / 100;
    protein += per.proteinG * g / 100;
  }
  return { id, name, ingredients, units, grams, kcal, protein };
}
function home(id: ItemId, name: string, key: FoodKey, ref: string, grams: number, purchased = grams) {
  return part(id, name, [key], purchased / 500, [[ref, grams]]);
}
const rice = home("home-rice", "米饭", "rice", "rice-cooked", 200, 80);
const noodles = home("home-noodle", "面条", "wheat", "noodles-cooked", 200, 120);
const bun = home("home-flour", "馒头", "wheat", "mantou", 110, 75);
const potato = home("home-potato", "土豆", "potato", "potato", 250);
const corn = home("home-corn", "玉米", "corn", "corn", 180);
const sweet = home("home-sweet", "红薯", "yam", "sweet-potato", 180);
const bread = home("home-bread", "全麦面包", "wheat", "whole-wheat-bread", 85);
const oats = home("home-oats", "燕麦片", "oats", "oats", 55);
const egg = home("home-egg", "水煮蛋", "egg", "egg", 50);
const tofu = home("home-tofu", "蒸豆腐", "tofu", "tofu", 180);
const mung = home("home-mung", "煮绿豆", "mung", "mung-cooked", 175, 70);
const meats = [
  home("home-chicken", "蒸鸡腿肉", "chicken", "chicken-thigh", 120, 165),
  home("home-chicken", "白切鸡胸肉", "chicken", "chicken-breast", 120, 150),
  home("home-beef", "炖牛肉", "beef", "lean-beef", 105, 140),
  home("home-pork", "蒸瘦肉", "pork", "pork-tenderloin", 115, 145),
  tofu, home("home-shrimp", "白灼虾仁", "shell", "shrimp", 130, 200),
  home("home-salmon", "烤三文鱼", "fish", "salmon", 105),
  home("home-egg", "蒸鸡蛋", "egg", "egg", 100), mung,
];
const greens = [
  home("home-broccoli", "西兰花", "broccoli", "broccoli", 160),
  home("home-spinach", "菠菜", "spinach", "spinach", 150),
  home("home-greens", "青菜", "greens", "leafy-greens", 160),
  home("home-cucumber", "黄瓜", "cucumber", "cucumber", 150),
  home("home-tomato", "番茄", "tomato", "tomato", 160),
  home("home-mushroom", "蘑菇", "mushroom", "mushroom", 150),
  home("home-carrot", "胡萝卜", "carrot", "carrot", 120),
];
const fruits = [
  home("home-apple", "苹果", "apple", "apple", 170), home("home-banana", "香蕉", "banana", "banana", 120),
  home("home-orange", "橙子", "orange", "orange", 170),
];
const yogurt = part("home-yogurt", "原味酸奶", ["yogurt"], 1, [["plain-yogurt", 150]]);
const milk = part("home-milk", "牛奶", ["milk"], 1, [["milk", 250]]);
const nuts = part("home-nuts", "混合坚果", ["nut", "peanut"], 1 / 25, [["mixed-nuts", 20]]);
const peanut = home("home-peanut", "花生酱", "peanut", "peanut-butter", 18);
const cRice = part("campus-rice", "米饭", ["rice"], 1, [["rice-cooked", 210]]);
const cBun = part("campus-bun", "馒头", ["wheat"], 1, [["mantou", 95]]);
const cEgg = part("campus-egg", "茶叶蛋", ["egg", "sauce", "soy", "wheat"], 1, [["egg", 50]]);
const soy = part("campus-drink", "豆浆", ["soymilk"], 1, [["soy-milk", 250]]);
const cVeg = [
  part("campus-greens", "清炒青菜", ["greens"], 1, [["leafy-greens", 160], ["olive-oil", 5]]),
  part("campus-cucumber", "清炒黄瓜", ["cucumber"], 1, [["cucumber", 160], ["olive-oil", 5]]),
  part("campus-potato", "酸辣土豆丝", ["potato", "chilli"], 1, [["potato", 140], ["olive-oil", 6]]),
];
const sprouts = part("campus-sprouts", "清炒绿豆芽", ["mung"], 1, [["mung-sprouts", 155], ["olive-oil", 5]]);
const seasoned: FoodKey[] = ["soy", "sauce", "wheat"];
const cMain = [
  part("campus-leg", "香卤鸡腿", ["chicken", ...seasoned], 1, [["chicken-thigh", 125]]),
  part("campus-chicken", "香菇鸡块", ["chicken", "mushroom", ...seasoned], 1, [["chicken-thigh", 100], ["mushroom", 60], ["olive-oil", 6]]),
  part("campus-tofu", "家常豆腐", ["tofu", ...seasoned], 1, [["tofu", 185], ["olive-oil", 6]]),
  part("campus-pork", "菌菇肉丝", ["pork", "mushroom", ...seasoned], 1, [["pork-tenderloin", 95], ["mushroom", 75], ["olive-oil", 6]]),
  part("campus-tomato", "番茄炒蛋", ["egg", "tomato"], 1, [["tomato", 95], ["egg", 90], ["olive-oil", 7]]),
  part("campus-beef", "土豆牛肉", ["beef", "potato", ...seasoned], 1, [["lean-beef", 90], ["potato", 80], ["olive-oil", 5]]),
  part("campus-fish", "红烧鱼块", ["fish", ...seasoned], 1, [["salmon", 100], ["olive-oil", 5]]),
  part("campus-shrimp", "红烧大虾", ["shell", ...seasoned], 1, [["shrimp", 110], ["olive-oil", 5]]),
  part("campus-pepper-pork", "青椒肉丝", ["pork", "pepper", ...seasoned], 1, [["pork-tenderloin", 85], ["pepper", 85], ["olive-oil", 5]]),
  part("campus-winter-ribs", "冬瓜排骨", ["pork", "wintermelon"], 1, [["ribs", 70], ["wintermelon", 110]]),
  part("campus-braised-pork", "红烧肉", ["pork", ...seasoned], 1, [["belly", 85]]),
];
export type MealKind = "breakfast" | "main" | "snack";
export type Recipe = {
  id: string;
  kind: MealKind;
  channel: "campus" | "home" | "ready";
  parts: Part[];
  ingredients: FoodKey[];
  title: string;
};

function compileRecipes() {
  const recipes: Recipe[] = [];
  function add(kind: MealKind, channel: Recipe["channel"], parts: Part[]) {
    const title = parts.map(p => p.name).join("、");
    recipes.push({ id: [kind, channel, ...parts.map(p => p.name)].join("/"), kind, channel, parts,
      ingredients: Array.from(new Set(parts.flatMap(p => p.ingredients))), title });
  }
  for (const [i, main] of meats.entries()) {
    for (const base of [rice, noodles, potato, bun]) {
      for (const offset of [0, 1, 2, 3]) {
        const veg = greens[(i + offset + [rice, noodles, potato, bun].indexOf(base)) % greens.length];
        add("main", "home", [main, veg, base]);
      }
    }
  }
  for (const main of cMain) {
    for (const veg of cVeg) {
      if (main.ingredients.some(k => veg.ingredients.includes(k))) continue;
      for (const base of [cRice, cBun]) add("main", "campus", [main, veg, base]);
    }
  }
  for (const base of [bun, potato, rice, sweet, corn, oats]) {
    for (const [i, protein] of [egg, tofu, yogurt, milk].entries()) add("breakfast", "home", [base, protein, fruits[i % fruits.length]]);
  }
  for (const base of [cRice, cBun]) {
    add("main", "campus", [sprouts, soy, cVeg[0], base]);
    add("main", "campus", [sprouts, soy, cVeg[1], base]);
  }
  add("breakfast", "home", [rice, mung, fruits[1]]);
  add("breakfast", "home", [bun, mung, fruits[0]]);
  add("breakfast", "home", [bun, egg, greens[3]]);
  add("breakfast", "home", [potato, egg, greens[4]]);
  add("breakfast", "home", [rice, tofu, greens[2]]);
  add("breakfast", "home", [rice, meats[3], greens[1]]);
  add("breakfast", "home", [noodles, egg, greens[2]]);
  for (const protein of [soy, cEgg, cMain[2], cMain[4]]) {
    for (const base of [cBun, cRice]) add("breakfast", "campus", [base, protein, cVeg[1]]);
  }
  add("breakfast", "campus", [cBun, soy, cEgg]);
  add("breakfast", "campus", [cBun, soy]);
  add("breakfast", "campus", [cBun, cMain[0], cVeg[0]]);
  add("breakfast", "campus", [cRice, cMain[3], cVeg[0]]);
  add("breakfast", "campus", [cRice, cVeg[0], cVeg[2]]);
  for (const fruit of fruits) {
    add("breakfast", "ready", [bread, yogurt, fruit]);
    add("breakfast", "ready", [bread, peanut, fruit]);
    for (const protein of [milk, yogurt, nuts, soy]) add("snack", "ready", [fruit, protein]);
    add("snack", "ready", [fruit]);
  }
  for (const item of [soy, cEgg, cBun]) add("snack", "campus", [item]);
  add("snack", "campus", [cEgg, soy]);
  // Keep earlier recipe IDs stable. Extend the catalogue without a full Cartesian product.
  const extra = (role: MarketFood["role"]) => marketFoods.filter(f => f.role === role)
    .map(f => home(`home-${f.id}`, f.name, f.key, "market-" + f.id, f.grams, f.purchase));
  const mains = extra("main");
  const vegetables = extra("veg");
  const grains = extra("grain");
  const fruit = extra("fruit");
  const legumes = mains.filter(p => ["redbean", "chickpea", "soy"].includes(p.ingredients[0]));
  for (const [i, main] of mains.entries()) {
    for (const [j, base] of [rice, noodles, potato, bun].entries()) {
      add("main", "home", [main, greens[(i + j) % greens.length], base]);
      add("main", "home", [main, vegetables[(i + j * 3) % vegetables.length], base]);
    }
  }
  for (const [i, veg] of vegetables.entries()) {
    add("main", "home", [tofu, veg, rice]);
    add("main", "home", [meats[3], veg, rice]);
    add("main", "home", [meats[i % meats.length], veg, noodles]);
    add("main", "home", [legumes[i % legumes.length], veg, grains[i % grains.length]]);
  }
  for (const [i, base] of grains.entries()) {
    add("breakfast", "home", [base, egg, fruits[i % fruits.length]]);
    add("breakfast", "home", [base, tofu, fruits[1]]);
    for (const main of meats) add("main", "home", [main, greens[i % greens.length], base]);
  }
  for (const main of legumes) add("breakfast", "home", [rice, main, fruits[0]]);
  for (const item of fruit) {
    add("snack", "ready", [item]);
    add("snack", "ready", [item, yogurt]);
    add("breakfast", "home", [bun, egg, item]);
  }
  for (const item of extra("nut")) for (const f of fruits) add("snack", "ready", [f, item]);
  return recipes;
}
export const mealCatalog = compileRecipes();
