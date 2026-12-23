import { activeMemories } from "./dining";
import { marketFoods, type MarketFood } from "./market-foods";
import type { SpaceProfile } from "./space";

// Recipe ingredients use the same identifiers as the restrictions. The families include
// the eight groups listed in the GB 7718 Q&A. This does not certify actual kitchens.
// https://wjw.ordos.gov.cn/hdjl/zcwdk/wsjkzc/202602/t20260228_1286500.html
const names = {
  rice: "大米|白米饭|白米粥|白饭|稻米|米饭|米粥|米粉|粳米|米线",
  wheat: "小麦|面粉|小麦粉|馒头|全麦面包|面包|面条|挂面|面食|全麦|蔬菜包|肉包|包子|面筋|面",
  oats: "燕麦片|燕麦", millet: "小米|小米粥", corn: "玉米|玉米棒", potato: "土豆|马铃薯",
  yam: "红薯|地瓜|番薯", egg: "鸡蛋|鸡子|茶叶蛋|水煮蛋|白煮蛋|煎蛋|炒蛋|蛋黄|蛋清|鸡蛋白|鸭蛋|鹌鹑蛋|蛋类|蛋制品|禽蛋|蛋",
  soy: "大豆|黄豆|大豆制品|黄豆制品|大豆蛋白|黄豆芽", mung: "绿豆芽|绿豆|绿豆粥|绿豆汤",
  tofu: "豆腐|豆腐干|豆干|腐竹|千张|豆皮|豆腐皮|豆花|香干|豆腐脑|素鸡",
  soymilk: "无糖豆浆|豆浆|豆奶|豆乳", soyoil: "豆油|大豆油|黄豆油", sauce: "酱油|生抽|老抽",
  dairy: "乳糖不耐受|乳糖不耐|乳制品|奶制品|奶类|牛奶蛋白|乳糖|乳蛋白|乳清|酪蛋白|奶酪|黄油|芝士|乳|奶",
  milk: "牛奶|牛乳|纯牛奶|鲜奶|鲜牛奶|奶粉", yogurt: "酸奶|无糖酸奶|原味酸奶|希腊酸奶|酸牛奶|酸乳|发酵乳",
  peanut: "花生|花生米|花生油|花生酱|落花生", nut: "坚果|坚果类|混合坚果|腰果|杏仁|巴旦木|开心果|核桃|榛子|果仁",
  sesame: "芝麻|芝麻酱|香油", seed: "奇亚籽|南瓜籽",
  fish: "三文鱼|带鱼|草鱼|鲈鱼|鱼肉|鱼类|鱼块|鱼片|鱼汤|鱼丸|海鱼|淡水鱼|鱼",
  shell: "虾仁|虾皮|大虾|河虾|海虾|龙虾|螃蟹|甲壳类|甲壳纲类|虾|蟹",
  mollusc: "生蚝|蚝油|贝类|鱿鱼|扇贝|蛤蜊|蛏子|海蛎",
  chicken: "鸡肉|白切鸡胸肉|蒸鸡腿肉|鸡胸肉|鸡胸|鸡腿肉|鸡腿|鸡翅|鸡排|鸡块|鸡汤|鸡",
  beef: "瘦牛肉|牛肉|牛排|牛腩|牛柳|牛", pork: "猪肉|猪里脊|猪排|排骨|猪油|五花肉|瘦肉|肉丝|猪",
  lamb: "羊肉|羊", olive: "橄榄油", greens: "青菜|小青菜|油菜|油麦菜|菜心|小白菜",
  cabbage: "包菜|卷心菜|圆白菜|甘蓝", spinach: "菠菜", lettuce: "生菜", tomato: "番茄|西红柿",
  cucumber: "黄瓜|青瓜", carrot: "胡萝卜|红萝卜", mushroom: "蘑菇|香菇|金针菇|菌菇|菌类|菇类|木耳",
  broccoli: "西兰花|西蓝花|绿花椰菜", apple: "苹果", banana: "香蕉", orange: "橙子|橙|柑橘|橘子",
  berries: "蓝莓", avocado: "牛油果", onion: "葱花|小葱|大葱|洋葱|葱", ginger: "生姜|姜", garlic: "蒜末|蒜蓉|大蒜|蒜",
  cilantro: "香菜|芫荽", chilli: "辣椒|辣的|辛辣|辣", pepper: "青椒|彩椒", celery: "芹菜",
  honey: "蜂蜜", duck: "鸭肉|鸭", mango: "芒果", peach: "桃子|桃", pineapple: "菠萝|凤梨", kiwi: "猕猴桃|奇异果",
} as const;
export type FoodKey = keyof typeof names | MarketFood["key"];
const dairy: FoodKey[] = ["dairy", "milk", "yogurt"];
const soy: FoodKey[] = ["soy", "soymilk", "tofu", "soyoil", "sauce"];
const wheat: FoodKey[] = ["wheat", "sauce"];
const seafood: FoodKey[] = ["fish", "shell", "mollusc"];
const meat: FoodKey[] = ["chicken", "pork", "beef", "lamb", "duck", ...seafood];
const groups: [string, FoodKey[]][] = [
  ["海鲜|海产品|海产|水产|水产品|海货", seafood], ["肉|肉食|荤菜|肉类|荤食|荤|素食|吃素|蛋奶素", meat],
  ["红肉", ["beef", "lamb", "pork"]], ["严格素食|纯素食|全素食|纯素|全素|素食主义", [...meat, ...dairy, "egg", "honey"]],
  ["含有麸质的谷物|含麸质的谷物|含麸质谷物|麸质|面筋蛋白|麸质谷物|谷蛋白|麸质过敏|gluten", [...wheat, "oats"]],
  ["乳及乳制品|奶及奶制品|乳制品|乳糖|奶类|牛奶及奶制品", dairy],
  ["蛋奶|奶蛋", [...dairy, "egg"]], ["豆类|豆|豆制品|豆类制品", [...soy, "mung", "redbean", "chickpea", "longbean"]],
  ["水果", ["apple", "orange", "banana", ...marketFoods.filter(f => f.role === "fruit").map(f => f.key)]],
];
const dictionary = new Map<string, FoodKey[]>();
for (const [key, words] of Object.entries(names)) {
  for (const word of words.split("|")) dictionary.set(word, [key as FoodKey]);
}
for (const food of marketFoods) {
  for (const name of [food.name, ...food.aliases]) dictionary.set(name, [food.key]);
}
for (const word of ["精瘦肉", "瘦猪肉", "猪瘦肉", "猪里脊肉", "里脊肉", "里脊", "猪肉丝", "猪五花", "红烧肉"]) dictionary.set(word, ["pork"]);
for (const word of ["牛腱", "牛腱子", "牛里脊", "牛腱子肉"]) dictionary.set(word, ["beef"]);
for (const word of ["基围虾", "大虾", "白灼虾", "鲜虾"]) dictionary.set(word, ["shell"]);
dictionary.set("切面", ["wheat"]);
dictionary.set("鸡脯肉", ["chicken"]);
dictionary.set("上海青", ["greens"]);
dictionary.set("洋芋", ["potato"]);
dictionary.set("红苕", ["yam"]);
for (const [words, keys] of groups) for (const word of words.split("|")) dictionary.set(word, keys);
const pattern = new RegExp([...dictionary.keys()].sort((a, b) => b.length - a.length).join("|"), "gu");
const unique = <T,>(items: T[]) => Array.from(new Set(items));

function scan(text: string, restrict: boolean, allergy: boolean) {
  const found: FoodKey[] = [];
  const clean = text.normalize("NFKC").toLowerCase().replace(/[\s\u200B-\u200D\uFEFF]/gu, "")
    .replace(/蛋白质|蛋白摄入|高蛋白|低蛋白|蛋白优先/g, "");
  const rest = clean.replace(pattern, (word) => {
    const keys = dictionary.get(word) ?? [];
    if (keys.length > 1) { found.push(...keys); return ""; }
    for (const key of keys) {
      if (restrict && (key === "dairy" || key === "milk" || (allergy && dairy.includes(key)))) found.push(...dairy);
      else if (restrict && (key === "soy" || (allergy && soy.includes(key)))) found.push(...soy);
      else if (restrict && key === "wheat") found.push(...wheat);
      else found.push(key);
    }
    return "";
  });
  return { keys: unique(found), rest };
}
export function mentionedFoods(text: string) {
  return scan(text, false, false).keys;
}

export function readAvoidance(text: string, allergy = false) {
  const unknown: string[] = [];
  const keys: FoodKey[] = [];
  const cleaned = text.normalize("NFKC").trim().replace(/(?:及|和|与)其制品/g, "").replace(/乳及乳制品/g, "乳制品")
    .replace(/\((?:生|熟|干|鸡胸、鸡腿通用)\)/g, "");
  if (!cleaned || /^(无|暂无|无忌口|没有|没有忌口|无过敏|无过敏史|无过敏原|不忌口|都吃|不限|无特殊要求|none)$/i.test(cleaned)) {
    return { keys, unknown };
  }
  for (const item of cleaned.split(/[，、,。；;\/+|和与及或\n]+/).map(x => x.trim()).filter(Boolean)) {
    if (/不过敏|没有过敏|不需要避开|没有忌|除了|不用忌/.test(item)) { unknown.push(item); continue; }
    const { keys: matched, rest } = scan(item, true, allergy || /过敏/.test(cleaned));
    const residue = rest.replace(/不喜欢吃|不喜欢|过敏原|不能吃|不想吃|不爱吃|不可以吃|少吃|不吃|忌口|避开|不要|不喝|禁食|过敏|敏感|不耐受|制品|食物|含有|我|对|忌|类|的|其|等|[:()、]/g, "");
    if (residue || !matched.length) unknown.push(item);
    keys.push(...matched);
  }
  return { keys: unique(keys), unknown: unique(unknown) };
}

export type MealRules = {
  excluded: FoodKey[];
  unknown: string[];
  prefer: FoodKey[];
  limit: FoodKey[];
  allergy: boolean;
  hard: string[];
};

export function mealRules(profile: SpaceProfile, extra = "", now = new Date()): MealRules {
  const memories = activeMemories(profile.dining, now);
  const hard = [profile.avoid, extra, ...memories.filter(x => x.kind === "avoid").map(x => x.food)].filter(x => x && !/^(?:无|暂无|没有|无忌口|没有忌口|不限|都吃)$/.test(x.trim()));
  const allergies = profile.dining?.allergies ?? "";
  const blocked = [...hard.map(x => readAvoidance(x)), readAvoidance(allergies, true)];
  const excluded = blocked.flatMap(x => x.keys);
  if (profile.diet === "vegetarian") excluded.push(...meat, ...dairy, "egg", "honey");
  const preference = (kind: "limit" | "prefer") => unique(memories.filter(x => x.kind === kind).flatMap(x => mentionedFoods(x.food)));
  return {
    excluded: unique(excluded), unknown: unique(blocked.flatMap(x => x.unknown)),
    prefer: preference("prefer"), limit: preference("limit"),
    allergy: Boolean(readAvoidance(allergies, true).keys.length || hard.some(x => x.includes("过敏"))),
    hard: unique([...hard, allergies].filter(Boolean)),
  };
}

export function matchesSpecificFood(request: string, title: string) {
  for (const item of marketFoods) {
    if (item.role !== "main" || !["pork", "chicken", "beef", "fish", "mollusc"].includes(item.key)) continue;
    if ([item.name, ...item.aliases].some(alias => request.includes(alias)) && !title.includes(item.name)) return false;
  }
  if (/精瘦肉|里脊|猪瘦肉|瘦猪肉/.test(request) && !/瘦肉|里脊/.test(title)) return false;
  if (request.includes("红烧肉") && !title.includes("红烧肉")) return false;
  const specific = request.match(/鸡胸|鸡腿|鸡翅|鸡排|三文鱼|带鱼|鱼块|肉丝|牛排|牛腩|酸奶|豆浆|豆腐|花生酱|面包|馒头|米饭|茶叶蛋|水煮蛋|面条/g) ?? [];
  return specific.every(word => title.includes(word));
}

export function hasFoodConflict(rules: Pick<MealRules, "excluded">, keys: FoodKey[]) {
  return keys.some(key => rules.excluded.includes(key));
}
