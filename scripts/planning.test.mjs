import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

// Node 24. No dotenv, HTTP listeners, database access, live model or weather requests.
delete process.env.OPENAI_API_KEY;
delete process.env.DATABASE_URL;
delete process.env.EMBEDDING_API_KEY;
const require = createRequire(import.meta.url);
const { createDemoSpaceProfile, normalizeSpaceProfile, buildDietPlan } = require("../lib/space.ts");
const { buildPlan } = require("../lib/plan-engine.ts");
const { parseDiningText, mergeDiningText } = require("../lib/dining-intent.ts");
const { diningDefaults, activeMemories, addMemory, parseDining, weekEndsAt } = require("../lib/dining.ts");
const { mealRules, mentionedFoods, readAvoidance, hasFoodConflict } = require("../lib/food-rules.ts");
const { mealCatalog, priceList } = require("../lib/meal-catalog.ts");
const { searchPrices } = require("../lib/price-search.ts");
const { regionFor, priceFor } = require("../lib/regional-prices.ts");
const { extractPrices } = require("../lib/retail-crawler.ts");
const { matchFood } = require("../lib/food-data.ts");
const { planMenu, menuById } = require("../lib/meal-planner.ts");
const { adjustmentProblem, menuProblem, allowedSwaps, visiblePlan } = require("../lib/menu-checks.ts");
const { makeMenuTools } = require("../lib/menu-tools.ts");
const { summarizeMeals } = require("../lib/plan-context.ts");
const { assessHealthSafety } = require("../lib/ai-safety.ts");
const { parseKcalHint, evaluatePlanAdjustment } = require("../lib/plan-adjustment.ts");
const { runAdjustmentChat, normalizeAdjustmentAgainstBase, signAdjustment, verifyAdjustmentSignature } = require("../lib/plan-adjustment-chat.ts");
const { writeDemoProfile, readDemoProfile } = require("../lib/demo-session.ts");
const { generatePlanVersion, getPlanState, activatePlanVersion } = require("../lib/plan-store.ts");
const now = new Date("2026-12-22T13:00:00+08:00");
const base = (extra = {}, settings = {}) => ({
  ...createDemoSpaceProfile("小叶"), diet: "balanced", city: "", avoid: "", budget: "30",
  dining: { ...diningDefaults(), ...settings }, ...extra,
});
const make = (p, options = {}) => buildPlan(p, 1, now, options);
const id = () => ({ kind: "demo", sessionId: randomUUID(), displayName: "小叶" });
const mealsOf = p => p.diet.meals.map(m => m.title).join(" ");
const execute = (tool, args) => tool.execute(args, { toolCallId: "test", messages: [] });
const profileWith = text => mergeDiningText(base(), parseDiningText(text), now);
const planWith = memory => make(base({}, { memories: [memory] }));

test("地区匹配支持重庆各区和同省城市，未知地区不虚构价格", () => {
  for (const name of ["重庆", "重庆市", "重庆市渝北区", "渝北区", "沙坪坝区", "重庆市两江新区", "重庆市璧山区", "万州区"]) {
    assert.equal(regionFor(name), "重庆");
  }
  assert.equal(regionFor("江苏省苏州市"), "江苏");
  assert.equal(regionFor("广州"), "广东");
  assert.equal(regionFor("未知城市"), "");
  assert.equal(priceFor({ values: { "campus-rice": 7 } }, "campus-rice"), undefined);
});
test("重庆按品种和单位读取两列零售表，不把生猪、蔬菜均价或批发价算作零售", () => {
  const row = cells => "<tr>" + cells.map(x => "<td>" + x + "</td>").join("") + "</tr>";
  const html = row(["8. 后腿精瘦肉 （零售价）", "元 /500 克", "12.44", "18.鸡蛋（零售价）", "元/公斤", "12.52"]) +
    row(["12.生猪（出场价）","元/斤","5.43","24.蔬菜（零售价，20种均价）","元/斤","3.09"]) +
    row(["草鱼（批发价）","元/斤","8","牛奶（零售价）","元/250ml（盒）","2.93"]) +
    row(["三线肉（零售价）","元/个","8.4","苹果（零售价）","元/斤","无报价"]);
  assert.deepEqual(extractPrices("重庆",html),{"home-pork":12.44,"home-egg":6.26,"home-milk":2.93});
});
test("区域价在预览、计划生成与预算筛选中一致，个人价格优先，换城后重新计价", async t => {
  const profile = base({city:"重庆市", budget:""}, {scene:"home"});
  const market = require("../content/retail-prices.json")["重庆"];
  const request = {market, edits:[{index:1,label:"午餐",title:"猪里脊",detail:"",swap:""}]};
  const dish = () => planMenu(profile,null,request).meals[1].portions[0];
  assert.equal(dish().source, "regional");
  assert.equal(dish().unitPrice, market.values["home-pork"]);
  assert.equal(dish().cost, Math.round(market.values["home-pork"] * 145 / 500 * 100)/100);
  profile.dining.prices["home-pork"]=18;
  assert.equal(dish().source, "own");
  assert.equal(dish().cost, 5.22);
  assert.equal(planMenu({...profile,budget:"1"},null,request).meals.length,0);
  t.mock.method(require("../lib/weather.ts"),"getWeatherForecast",async()=>null);
  t.mock.method(require("../lib/retail-crawler.ts"),"pricesFor",async()=>market);
  const identity=id();
  writeDemoProfile(identity.sessionId,profile);
  const {plan}=await generatePlanVersion(identity,profile);
  assert.equal(plan.diet.decision.market.area,"重庆市");
  assert.deepEqual(plan.diet.meals.map(x=>x.cost),buildDietPlan(profile,market).meals.map(x=>x.cost));
  assert.match(menuProblem(plan,{...profile,city:"苏州"}),/城市/);
});
test("旧资料兼容，过长或格式异常的硬限制不会静默截短", () => {
  const legacy = createDemoSpaceProfile();
  assert.deepEqual(normalizeSpaceProfile(legacy).dining, diningDefaults());
  assert.equal(normalizeSpaceProfile({ ...legacy, avoid: "酸奶".repeat(50) }), null);
  assert.equal(parseDining({ scene: "other" }), null);
  assert.equal(parseDining({ prices: { "campus-rice": -1 } }), null);
  assert.equal(parseDining({ memories: [{ food: "牛奶", kind: "avoid", scope: "forever" }] }), null);
});
test("从一句话拆出过敏、口味、场景、预算，不执行隐式保存", () => {
  const profile = profileWith("我对花生过敏，不喜欢西兰花，平时在学校食堂吃饭，每天预算30元，宿舍不能做饭。");
  assert.equal(profile.dining.scene, "campus");
  assert.equal(profile.dining.allergies, "花生");
  assert.equal(profile.budget, "30");
  assert.deepEqual(profile.dining.memories, [{ food: "西兰花", kind: "limit", scope: "always" }]);
  assert.deepEqual(parseDiningText("我对花生不过敏").allergies, []);
  assert.equal(parseDiningText("宿舍不能开火").scene, "ready");
  assert.deepEqual(parseDiningText("我对牛奶和鸡蛋过敏").allergies, ["牛奶", "鸡蛋"]);
});
test("周末到期以北京时间周一零点为界，单一范围可以更新", () => {
  assert.equal(weekEndsAt(now), "2026-12-27T16:00:00.000Z");
  const saved = profileWith("这周少吃牛肉，今天不吃鸡蛋，喜欢西兰花");
  assert.equal(activeMemories(saved.dining, new Date("2026-12-27T15:59:59Z")).length, 3);
  assert.equal(activeMemories(saved.dining, new Date("2026-12-27T16:00:00Z")).length, 2);
  const updated = addMemory(saved.dining.memories, { food: "西兰花", kind: "limit", scope: "always" }, now);
  assert.equal(updated.length, 3);
  assert.equal(updated.at(-1).kind, "limit");
});
test("覆盖常见别名、复合食材与八类过敏原，避免蛋白质误命中", () => {
  for (const [term, keys] of [
    ["乳糖不耐受", ["milk", "yogurt"]], ["牛奶", ["milk", "yogurt"]],
    ["海鲜", ["fish", "shell", "mollusc"]], ["甲壳类", ["shell"]], ["鸡蛋", ["egg"]],
    ["含有麸质的谷物及其制品", ["wheat", "oats"]], ["花生及其制品", ["peanut"]],
    ["大豆及其制品", ["soy", "tofu", "soymilk", "sauce"]], ["鱼类", ["fish"]],
    ["坚果", ["nut"]], ["西红柿", ["tomato"]], ["西蓝花", ["broccoli"]],
  ]) {
    const r = readAvoidance(term, true);
    assert.deepEqual(r.unknown, [], term);
    for (const key of keys) assert.ok(r.keys.includes(key), term + " " + key);
  }
  assert.ok(!mentionedFoods("蛋白质充足").includes("egg"));
  assert.ok(!mentionedFoods("土豆、豆浆、豆腐").includes("milk"));
  assert.ok(!mentionedFoods("鸡蛋").includes("chicken"));
});
test("已知忌口和未知食物一起出现时不放宽限制", () => {
  const p = make(base({ avoid: "牛奶、未收录食材" }));
  assert.equal(p.diet.meals.length, 0);
  assert.match(p.diet.notice, /未收录食材/);
  assert.equal(make(base({ diet: "vegetarian", avoid: "豆类" })).diet.meals.length, 0);
});
test("原有五组忌口冲突全部消除，资料预览和首版一致", () => {
  for (const [diet, avoid] of [["balanced", "酸奶"], ["protein", "鸡蛋"], ["takeout", "豆浆"], ["vegetarian", "豆腐"], ["light", "鱼"]]) {
    const profile = base({ diet, avoid });
    const p = make(profile);
    assert.deepEqual(buildDietPlan(profile).meals.map(m => m.title), p.diet.meals.map(m => m.title));
    assert.equal(p.diet.notice, undefined);
    assert.equal(p.diet.meals.length, 4);
    assert.equal(menuProblem(p, profile), null);
    assert.ok(!mealsOf(p).includes(avoid));
  }
});
test("单价搜索支持常用名、别名、具体部位与食堂菜，原来的价格键不变", () => {
  for (const [query, id] of [
    ["猪肉", "home-pork"], ["精瘦肉", "home-pork"], ["里脊肉", "home-pork"], ["猪瘦肉", "home-pork"],
    ["五花肉", "home-belly"], ["排骨", "home-ribs"], ["牛肉", "home-beef"], ["鸡胸肉", "home-chicken"],
    ["西红柿", "home-tomato"], ["马铃薯", "home-potato"], ["青瓜", "home-cucumber"], ["地瓜", "home-sweet"],
    ["大米", "home-rice"], ["菜花", "home-cauliflower"], ["西蓝花", "home-broccoli"], ["牛腩", "home-brisket"],
    ["  食堂  红烧肉 ", "campus-braised-pork"], ["豆腐干", "home-dried-tofu"],
  ]) assert.equal(searchPrices(query)[0]?.id, id, query);
  const pork = searchPrices("猪肉").map(r => r.id);
  for (const id of ["home-belly","home-ribs","home-liver","campus-pork","campus-braised-pork"]) assert.ok(pork.includes(id), id);
  assert.ok(!pork.includes("home-beef"));
  assert.ok(searchPrices("食堂 猪肉").every(r => r.id.startsWith("campus-")));
  for (const word of ["猪肉", "瘦肉", "精瘦肉", "猪里脊"]) assert.equal(matchFood(word).food.id, "pork-tenderloin");
  assert.equal(matchFood("五花肉").food.id, "belly");
  assert.equal(matchFood("排骨").food.id, "ribs");
});
test("本地单价全量可保存，所有采购价都可被检索、识别并参与组餐", () => {
  const settings = diningDefaults();
  const used = new Set(mealCatalog.flatMap(r => r.parts.map(p => p.id)));
  for (const [id, quote] of Object.entries(priceList)) {
    assert.ok(used.has(id), id);
    assert.ok(searchPrices(quote.name).some(r => r.id === id), quote.name);
    if (id.startsWith("home-")) assert.deepEqual(readAvoidance(quote.name).unknown, [], quote.name);
    settings.prices[id] = 9.99;
  }
  assert.deepEqual(parseDining(settings).prices, settings.prices);
  assert.deepEqual(searchPrices("已填", {"home-pork": 0}).map(r => r.id), ["home-pork"]);
});
test("猪肉单价按采购量折算，精瘦肉与排骨互不覆盖，忌口猪肉不能改选排骨", () => {
  const profile = base({ budget: "" }, { scene: "home", prices: { "home-pork": 20, "home-ribs": 30 } });
  const lunch = title => planMenu(profile, null, { edits: [{ index: 1, label: "午餐", title, detail: "", swap: "" }] });
  assert.equal(lunch("猪里脊").meals[1].portions[0].cost, 5.8);
  assert.equal(lunch("排骨").meals[1].portions[0].cost, 7.2);
  profile.dining.prices["home-pork"] = 50;
  assert.equal(lunch("猪里脊").meals[1].portions[0].cost, 14.5);
  assert.equal(lunch("排骨").meals[1].portions[0].cost, 7.2);
  profile.avoid = "猪肉";
  for (const item of ["排骨", "五花肉", "猪里脊", "猪肝", "红烧肉"]) assert.match(lunch(item).decision.notice, /冲突/);
});
test("全部组合有唯一 ID、营养依据、有效份量和单价索引", () => {
  assert.ok(mealCatalog.length >= 150);
  assert.equal(menuById.size, mealCatalog.length);
  for (const recipe of mealCatalog) {
    for (const p of recipe.parts) {
      assert.ok(p.ingredients.length && p.grams > 0 && p.kcal > 0 && p.protein >= 0 && p.units > 0);
      assert.ok(priceList[p.id]);
    }
  }
});
test("500 组场景的候选和最终菜单同时符合全部已知限制，失败时不输出半份方案", t => {
  let generated = 0, blocked = 0;
  for (const scene of ["campus", "auto", "home", "ready"]) for (const diet of ["balanced", "takeout", "light", "vegetarian", "protein"]) {
    for (const avoid of ["", "酸奶", "鸡蛋", "豆浆", "豆腐", "鱼", "猪肉", "虾", "牛奶", "小麦", "坚果", "羊肉", "牛肉", "海鲜", "花生", "肉类", "豆制品", "芝麻", "蛋奶", "牛奶、鸡蛋", "黄瓜", "番茄", "辣椒", "西兰花", "蘑菇"]) {
      const profile = base({ diet, avoid }, { scene });
      const p = make(profile);
      if (p.diet.notice) {
        assert.equal(p.diet.meals.length, 0);
        assert.equal(p.diet.decision.options.length, 0);
        blocked++;
        continue;
      }
      assert.equal(menuProblem(p, profile), null, [scene, diet, avoid].join("/"));
      const rules = mealRules(profile);
      for (const option of p.diet.decision.options) {
        assert.equal(option.meals.length, 4);
        assert.ok(option.cost !== null && option.cost <= Number(profile.budget));
        assert.equal(Math.round(option.cost * 100), option.meals.reduce((total, m) => total + Math.round(m.cost * 100), 0));
        for (const m of option.meals) {
          const recipe = menuById.get(m.recipeId);
          if (scene === "campus" || scene === "ready") assert.notEqual(recipe.channel, "home");
          assert.equal(hasFoodConflict(rules, recipe.ingredients), false);
          assert.equal(hasFoodConflict(rules, mentionedFoods([m.title, m.detail, m.swap].join(" "))), false);
        }
      }
      generated++;
    }
  }
  t.diagnostic(JSON.stringify({ generated, blocked }));
  assert.equal(generated + blocked, 500);
  assert.ok(generated > 425 && blocked > 0);
});
test("预算不足不伪造，缺价用通用估算价兜底，个人单价优先", () => {
  const p = base({ budget: "1" });
  assert.match(make(p).diet.notice, /超过每日上限/);
  const edits = [{ index: 0, label: "早餐", title: "燕麦", detail: "", swap: "" }];
  const custom = base({}, { scene: "home" });
  const fallback = planMenu(custom, null, { edits });
  assert.equal(fallback.decision.notice, "");
  assert.equal(fallback.meals[0].portions[0].source, "generic");
  assert.ok(fallback.meals[0].sources.includes("generic"));
  assert.equal(fallback.meals[0].portions[0].cost, 1.1);
  custom.dining.prices["home-oats"] = 12;
  const res = planMenu(custom, null, { edits });
  assert.equal(res.decision.notice, "");
  assert.ok(res.meals[0].sources.includes("own"));
  assert.equal(res.meals[0].portions[0].cost, 1.32);
  custom.dining.prices = {};
  assert.equal(planMenu(custom, null, { edits }).meals[0].portions[0].source, "generic");
});
test("爬虫没覆盖的价格按 近期/全国中位/内置参考/通用估算 补齐，不空着", async () => {
  for (const [id, quote] of Object.entries(priceList)) assert.equal(typeof quote.price, "number", id + " 缺少参考或通用价");
  const pt = require("../lib/price-tools.ts");
  const book = {
    area: "成都市", date: "2026-12-17", source: "测试来源", url: "https://example.com", checked: now.toISOString(),
    values: { "home-pork": 12, "home-rice": 2.5, "home-egg": 5.5 },
    recent: { "home-rice": "2026-12-01" },
    fallback: { "home-egg": { kind: "national", areas: 12, date: "2026-12-23" } },
  };
  const result = pt.regionalResultFromBook("成都", "四川", book, ["猪肉", "粳米", "鸡蛋", "苹果", "三文鱼", "不存在的食材"]);
  assert.equal(result.status, "OK");
  assert.deepEqual(result.items.map(i => [i.origin, i.id]), [
    ["regional", "home-pork"], ["recent", "home-rice"], ["national", "home-egg"],
    ["reference", "home-apple"], ["generic", "home-salmon"],
  ]);
  assert.equal(result.items.find(i => i.id === "home-salmon").price, 45);
  assert.equal(result.items.find(i => i.id === "home-egg").asOf, "2026-12-23");
  assert.equal(result.missing.length, 1);
  assert.match(result.note, /只有「当地公告价」/);
  const stale = pt.regionalResultFromBook("成都", "四川", { ...book, stale: true, recent: undefined, fallback: undefined }, ["猪肉"]);
  assert.equal(stale.items[0].origin, "recent");
  assert.equal(stale.stale, true);
  assert.match(stale.note, /超出时效/);
  const mk = market => planMenu(base({ budget: "" }, { scene: "home" }), null, {
    market, edits: [{ index: 1, label: "午餐", title: "猪里脊", detail: "", swap: "" }],
  });
  const nationalBook = { ...book, values: { "home-pork": 12 }, recent: undefined, fallback: { "home-pork": { kind: "national", areas: 12, date: "2026-12-23" } } };
  assert.equal(mk(nationalBook).meals[1].portions[0].source, "national");
  assert.equal(mk(nationalBook).meals[1].portions[0].unitPrice, 12);
  assert.equal(mk({ ...nationalBook, stale: true }).meals[1].portions[0].source, "national");
  assert.equal(mk({ ...book, stale: true, recent: undefined, fallback: undefined }).meals[1].portions[0].source, "recent");
  const uncovered = await pt.getRegionalFoodPrices("成都", ["三文鱼"]);
  assert.equal(uncovered.status, "OK");
  assert.equal(uncovered.items[0].origin, "generic");
  assert.equal(uncovered.missing.length, 0);
  const { pricesFor } = require("../lib/retail-crawler.ts");
  const filled = await pricesFor("成都");
  assert.ok(filled && filled.fallback && Object.keys(filled.fallback).length > 0);
  const [fillId, meta] = Object.entries(filled.fallback)[0];
  assert.equal(meta.kind, "national");
  assert.ok(meta.areas >= 2 && meta.date);
  assert.equal(filled.fallback["home-salmon"], undefined);
  assert.equal(typeof filled.values[fillId], "number");
});
test("有记录的情况下才影响蛋白质排序，不把缺失记录当作未进食", () => {
  const p = base();
  const records = Array.from({ length: 4 }, (_, i) => ({ title: "示例", mealType: i % 2 ? "DINNER" : "LUNCH", eatenAt: new Date(+now - Math.floor(i / 2) * 86400000), kcal: 450, proteinG: 5, carbsG: 20, fatG: 10 }));
  const target = make(p).targets;
  assert.deepEqual(summarizeMeals(records.slice(0, 2), target).signals, []);
  const summary = summarizeMeals(records, target);
  assert.equal(summary.signals[0].type, "protein_focus");
  assert.ok(make(p, { mealSummary: summary }).diet.decision.options[0].reasons.some(r => r.includes("已确认餐食")));
});
test("缺少目标或未成年时不产生个人热量与蛋白质估算", () => {
  for (const age of ["", "16"]) {
    const p = make(base({ age }));
    assert.equal(p.targets, null);
    assert.ok(p.diet.decision.options.every(o => o.energy === null && o.protein === null));
    assert.ok(p.diet.meals.every(m => !m.kcalHint && !m.detail.includes("g")));
  }
});
test("长期偏好会参与排序，硬性忌口不会被偏好覆盖", () => {
  const pref = { food: "西兰花", kind: "prefer", scope: "always" };
  assert.match(mealsOf(planWith(pref)), /西兰花/);
  const excluded = make(base({ avoid: "西兰花" }, { memories: [pref] }));
  assert.ok(!mealsOf(excluded).includes("西兰花"));
});
test("Agent 必须先比较再选择，只接受存在的整套组合且不可重复覆盖", async () => {
  const profile = base({ avoid: "花生" });
  const p = make(profile);
  const logs = [];
  const { tools, choice } = makeMenuTools(p.diet.decision, logs);
  assert.equal((await execute(tools.chooseMealPlan, { id: "B" })).accepted, false);
  const { options } = await execute(tools.compareMealPlans, {});
  assert.ok(options.length >= 2);
  assert.equal((await execute(tools.chooseMealPlan, { id: "X" })).accepted, false);
  assert.equal((await execute(tools.checkMealConflicts, { id: "B" })).accepted, true);
  assert.equal((await execute(tools.estimateDailyCost, { id: "B" })).total, options[1].cost);
  assert.equal((await execute(tools.chooseMealPlan, { id: "B" })).accepted, true);
  assert.equal((await execute(tools.chooseMealPlan, { id: "A" })).accepted, false);
  assert.equal(choice(), "B");
  assert.ok(logs.some(x => x.status === "REJECTED"));
  const actual = planMenu(profile, p.targets, { choice: choice(), selectedBy: "agent" });
  assert.deepEqual(actual.meals.map(m => m.title), options[1].meals.map(m => m.title));
});
test("临时调整沿用配料、按偏差变化、拒绝越界对话、确认时重新检查", async () => {
  const profile = base({ avoid: "鸡蛋、酸奶", budget: "50" });
  const p = make(profile);
  const high = parseKcalHint(p.diet.meals[1].kcalHint).high;
  const cutoff = high + Math.max(180, Math.round(high * 0.3));
  const evaluate = kcal => evaluatePlanAdjustment(p, [{ id: "trial", mealType: "LUNCH", title: "示例", eatenAt: now.toISOString(), kcal, macroComplete: false }], now);
  assert.equal(evaluate(cutoff - 1).status, "NONE");
  const a = evaluate(cutoff).suggestion, b = evaluate(cutoff + 500).suggestion;
  assert.equal(adjustmentProblem(p, a), null);
  assert.notEqual(a.remainingToday.at(-1).kcalHint, b.remainingToday.at(-1).kcalHint);
  assert.ok(!JSON.stringify(a).includes("酸奶"));
  const sign = signAdjustment(a);
  assert.ok(verifyAdjustmentSignature(a, sign));
  assert.equal(normalizeAdjustmentAgainstBase(a, b), null);
  const changed = structuredClone(a);
  changed.nextDayMeals[0].title = "鸡蛋";
  assert.ok(adjustmentProblem(p, changed));
  assert.ok(!verifyAdjustmentSignature(changed, sign));
  const chat = content => runAdjustmentChat({ plan: p, base: a, current: null, profile, messages: [{ role: "user", content }] });
  assert.equal((await chat("明天早餐换成酸奶")).suggestion, null);
  const alt = allowedSwaps(p, "午餐", [])[0];
  assert.ok(alt);
  const proposal = await chat("明天午餐换成" + alt.title);
  assert.ok(proposal.suggestion, proposal.reply);
  assert.equal(adjustmentProblem(p, proposal.suggestion), null);
});
test("换菜保留具体食材，跨多轮追加忌口后不会重新引入", async () => {
  const identity = id(), profile = base({}, { scene: "home" });
  writeDemoProfile(identity.sessionId, profile);
  await generatePlanVersion(identity, profile);
  const revision = await generatePlanVersion(identity, profile, "午餐换成鸡胸肉");
  assert.match(revision.plan.diet.meals[1].title, /鸡胸肉/);
  const next = await generatePlanVersion(identity, profile, "以后不吃鸡蛋");
  assert.ok(!mealsOf(next.plan).includes("鸡蛋"));
  await assert.rejects(generatePlanVersion(identity, profile, "晚餐换成鸡蛋"), /冲突/);
  assert.equal((await getPlanState(identity)).versionTotal, 3);
});
test("一次偏好仅在保存成功后消费，失败时保留，用户之间互不读取", async () => {
  const identity = id();
  const pref = { food: "鸡蛋", kind: "avoid", scope: "once" };
  const p = base({ budget: "1" }, { memories: [pref] });
  writeDemoProfile(identity.sessionId, p);
  await assert.rejects(generatePlanVersion(identity, p), /上限/);
  assert.equal(readDemoProfile(identity.sessionId).dining.memories.length, 1);
  const fixed = { ...p, budget: "30" };
  writeDemoProfile(identity.sessionId, fixed);
  const { plan } = await generatePlanVersion(identity, fixed);
  assert.equal(readDemoProfile(identity.sessionId).dining.memories.length, 0);
  assert.ok(plan.diet.decision.blocked.includes("egg"));
  assert.equal((await getPlanState(id())).plan, null);
});
test("更新资料后冲突旧版被拦截，切换历史版本后按启用版修订，版本序号单调递增", async () => {
  const identity = id(), profile = base();
  writeDemoProfile(identity.sessionId, profile);
  const a = (await generatePlanVersion(identity, profile)).plan;
  const option = a.diet.decision.options[1];
  const directive = { summary: "选另一套", notes: [], diet: null, movement: null, menuOption: option.id };
  const b = (await generatePlanVersion(identity, profile, null, { baseVersion: a.version, request: "选另一套", directive, skipAgent: true })).plan;
  assert.deepEqual(b.diet.meals.map(m => m.title), option.meals.map(m => m.title));
  await activatePlanVersion(identity, a.version);
  assert.equal((await getPlanState(identity)).plan.version, a.version);
  const c = (await generatePlanVersion(identity, profile, "每周训练4次")).plan;
  assert.equal(c.revision.basedOnVersion, a.version);
  assert.equal(c.version, 3);
  const changed = { ...profile, budget: "1" };
  writeDemoProfile(identity.sessionId, changed);
  assert.equal((await getPlanState(identity)).plan.diet.meals.length, 0);
  await assert.rejects(activatePlanVersion(identity, b.version), /当前资料/);
  assert.equal(visiblePlan(a, changed).diet.meals.length, 0);
  await assert.rejects(generatePlanVersion(identity, profile), /变化/);
});
test("同类风险先否定后肯定时，检查后半句", () => {
  assert.equal(assessHealthSafety("之前没有胸痛，现在胸痛").level, "emergency");
  assert.equal(assessHealthSafety("以前没有高血压，现在有高血压").level, "caution");
  assert.equal(assessHealthSafety("我没有胸痛").level, "routine");
  assert.equal(assessHealthSafety("我想在三天之内减十斤").level, "caution");
  assert.equal(assessHealthSafety("我要三天不吃饭减肥").level, "caution");
});

test("行为反馈需要重复且主动的换餐，自动生成不会写入偏好", () => {
  const { summarizeChoices, summarizeTraining } = require("../lib/behavior-signals.ts");
  const p = base({}, { scene: "home" });
  const a = make(p);
  const before = mealCatalog.find(r => r.kind === "main" && r.title.includes("鸡胸肉"));
  const after = mealCatalog.find(r => r.kind === "main" && r.title.includes("蒸豆腐"));
  const record = (version, r, user) => ({ ...a, version, revision: { basedOnVersion: version - 1, request: user ? "午餐换成豆腐" : "" },
    diet: { ...a.diet, meals: [{ label: "午餐", recipeId: r.id }] } });
  const one = [record(1, before), record(2, after, true), record(3, before), record(4, after)];
  assert.deepEqual(summarizeChoices(one).removed, []);
  const two = [...one, record(5, before), record(6, after, true)];
  assert.ok(summarizeChoices(two).removed.some(x => x.food === "鸡肉" && x.count === 2));
  assert.equal(p.dining.memories.length, 0);
  const workout = { dateKey: "2026-12-20", minutes: 40, steps: [true,false], completedAt: null };
  assert.equal(summarizeTraining([], "40", "2026-12-22"), null);
  assert.equal(summarizeTraining([workout, workout, { ...workout, dateKey: "2026-12-22" }], "40", "2026-12-22"), null);
  assert.deepEqual(summarizeTraining([workout, { ...workout, dateKey: "2026-12-21" }], "40", "2026-12-22"),
    { days: 2, from: "40", to: "25" });
});
test("AI SDK 多轮调用在无网络模拟下能比较、拒绝越界、修复并保存 B 方案", async t => {
  const { MockLanguageModelV4 } = require("ai/test");
  const aiTools = require("../lib/ai-tools.ts");
  const usage = { inputTokens: {total: 10, noCache: 10}, outputTokens: {total: 20, text: 20} };
  let n = 0;
  const tool = (toolName, payload = {}) => ({ type: "tool-call", toolCallId: "test-" + ++n, toolName, input: JSON.stringify(payload) });
  const step = (...content) => ({ content, finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage, warnings: [] });
  const mock = new MockLanguageModelV4({ doGenerate: [
    step(tool("getRecentMealSummary"), tool("getNutritionTargets"), tool("compareMealPlans")),
    step(tool("chooseMealPlan", { id: "X" })),
    step(tool("chooseMealPlan", { id: "B" }), tool("addCoachNote", { note: "请在食堂再确认实际配料。", basis: "profile" })),
    { content: [{ type: "text", text: "已选定。" }], finishReason: { unified:"stop", raw:"stop" }, usage, warnings: [] },
  ]});
  t.mock.method(aiTools, "getPlanModel", () => mock);
  process.env.OPENAI_API_KEY = "offline-test";
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  const identity = id(), profile = base({ avoid: "花生" });
  writeDemoProfile(identity.sessionId, profile);
  const { plan } = await generatePlanVersion(identity, profile);
  assert.equal(plan.agent.status, "OK");
  assert.equal(plan.diet.decision.selectedBy, "agent");
  assert.equal(plan.diet.decision.selected, "B");
  assert.deepEqual(plan.agent.toolLog.filter(t => t.name === "chooseMealPlan").map(t => t.status), ["REJECTED", "OK"]);
  assert.equal(mock.doGenerateCalls.length, 4);
});

test("第一批八地区已接入采集，按城市可经 pricesFor 读到价格", async () => {
  const { feeds, pricesFor } = require("../lib/retail-crawler.ts");
  for (const key of ["四川", "贵州", "云南", "湖南", "陕西", "北京", "上海", "浙江"]) assert.ok(feeds[key]?.cadence, key);
  assert.equal(feeds["江苏"].cadence, "daily");
  assert.equal(feeds["北京"].cadence, "daily");
  for (const city of ["成都", "贵阳", "昆明", "长沙", "西安", "北京", "上海", "杭州"]) {
    const book = await pricesFor(city);
    assert.ok(book && book.date && Object.keys(book.values).length >= 5, city);
  }
});
test("贵阳每日监测表按单位与合并均价取数，猪肉区分部位", () => {
  const { parseGuiyangRows } = require("../lib/price-parsers.ts");
  const rows = [
    ["贵阳市主要粮油副食品每日监测报表", "", "", "", "", "", "", "", ""],
    ["上期日期：2026-12-22 本期日期：2026-12-23", "", "", "", "", "", "", "", ""],
    ["类型", "商品名称", "规格", "单位", "农贸市场均价", "超市均价", "农贸市场及超市均价", "上期均价", "环比±%"],
    ["肉、蛋、禽、鱼类", "猪肉", "精瘦肉", "元/500克", 15.5, 14.05, 14.78, 14.78, 0],
    ["", "猪肉", "五花肉", "元/500克", 13.67, 12.7, 13.18, 13.35, -1.24],
    ["", "鸡蛋", "新鲜完整", "元/500克", 6.47, 6.63, 6.55, 6.55, 0],
    ["", "豆油", "桶装", "元/5升", 52.29, 52.65, 52.47, 52.47, 0],
    ["蔬菜类", "西红柿", "新鲜", "元/500克", 3.69, 3.12, 3.41, 3.41, 0],
    ["", "豆角", "新鲜", "元/500克", 5.1, 5.85, 5.48, 5.46, 0.37],
    ["", "青椒", "新鲜", "元/500克", 3.92, 2.85, 3.39, 3.39, 0],
    ["", "白萝卜", "新鲜", "元/500克", 1.56, 0.96, 1.26, 1.28, -1.56],
  ];
  const parsed = parseGuiyangRows(rows);
  assert.equal(parsed.date, "2026-12-23");
  assert.equal(parsed.values["home-pork"], 14.78);
  assert.equal(parsed.values["home-belly"], 13.18);
  assert.equal(parsed.values["home-egg"], 6.55);
  assert.equal(parsed.values["home-tomato"], 3.41);
  assert.equal(parsed.values["home-bean-pod"], 5.48);
  assert.equal(parsed.values["home-pepper"], 3.39);
  assert.equal(parsed.values["home-radish"], 1.26);
  assert.equal(parsed.values["home-soybean"], undefined);
});
test("上海每日价格表只取元/500克列，鲜猪肉按规格区分部位", () => {
  const { parseShanghaiRows } = require("../lib/price-parsers.ts");
  const rows = [
    ["上海市主要主副食品品种价格信息表（2026年12月21日）"], [], ["采价时间：2026年12月21日"],
    ["类别", "", "粮食", "粮食", "肉禽蛋", "肉禽蛋", "蔬菜", "水果"],
    ["品种", "", "粳米", "面粉", "鲜猪肉", "鲜猪肉", "黄瓜", "橙子"],
    ["规格", "", "特二散装", "散装富强粉", "精瘦肉", "肋条肉", "新鲜一级", "新鲜一级"],
    ["单位", "", "元/500克", "元/500克", "元/500克", "元/500克", "元/500克", "元/500克"],
    ["均价", "", 2.826, 3.326, 17.0, 18.1, 5.19, 5.6],
  ];
  const parsed = parseShanghaiRows(rows);
  assert.equal(parsed.date, "2026-12-21");
  assert.equal(parsed.values["home-rice"], 2.83);
  assert.equal(parsed.values["home-flour"], 3.33);
  assert.equal(parsed.values["home-pork"], 17);
  assert.equal(parsed.values["home-belly"], 18.1);
  assert.equal(parsed.values["home-cucumber"], 5.19);
  assert.equal(parsed.values["home-orange"], 5.6);
});
test("北京每日价格读取农贸零售价列，不把批发价当零售价", () => {
  const { parseBeijingVeg, parseBeijingDaily } = require("../lib/price-parsers.ts");
  const veg = { data: { exeNo: "2026-12-23", data: [
    ["大白菜", "土豆", "西红柿", "黄瓜", "生猪"],
    ["116.86", "144.51", "52.17", "27.61", "1"],
    ["0.48", "0.87", "2.15", "3.96", "9.9"],
    ["0.82", "1.71", "3.36", "4.73", "9.9"],
    ["0.78", "1.57", "3.43", "4.88", "9.9"],
  ] } };
  const a = parseBeijingVeg(veg);
  assert.equal(a.date, "2026-12-23");
  assert.equal(a.values["home-napa"], 0.82);
  assert.equal(a.values["home-potato"], 1.71);
  assert.equal(a.values["home-tomato"], 3.36);
  assert.equal(a.values["home-cucumber"], 4.73);
  assert.equal(a.values["home-pork"], undefined);
  const daily = {
    oilList: [{ ItemName: "粳米", ItemUnit: "元／500克", price02: 2.29, price03: 3.18, price04: 3.1, PriceDate: "2026-12-23" }],
    meatList: [
      { ItemName: "鲜猪肉", ItemLevel: "精瘦肉", price02: 0, price03: 11.59, price04: 13.05, PriceDate: "2026-12-23" },
      { ItemName: "鸡蛋", ItemLevel: "新鲜完整", price02: 3.91, price03: 4.96, price04: 5.78, PriceDate: "2026-12-23" },
      { ItemName: "白条猪", ItemLevel: "新鲜带骨", price02: 6.38, price03: 0, price04: 0, PriceDate: "2026-12-23" },
    ],
  };
  const b = parseBeijingDaily(daily);
  assert.equal(b.values["home-rice"], 3.18);
  assert.equal(b.values["home-pork"], 11.59);
  assert.equal(b.values["home-egg"], 4.96);
});
test("长沙、西安公告正文按句提取均价，不把品类均价当单品价", () => {
  const { parseChangshaHtml, parseXianHtml } = require("../lib/price-parsers.ts");
  const changsha = `<p>发布时间：2026-12-23</p><p>监测的鸡蛋均价为每500克6.29元，环比持平。其中：精瘦肉、肋条肉、带皮后腿肉均价为每500克14.06元、12.37元、10.91元，环比分别上涨0.13%。带骨鲜羊肉均价为每500克37.76元，环比下跌3.70%。肉类总体均价为每500克26.28元。牛羊：牛腩、白条鸡均价为每500克45.03元、12.75元。</p>`;
  const a = parseChangshaHtml(changsha);
  assert.equal(a.date, "2026-12-23");
  assert.equal(a.values["home-egg"], 6.29);
  assert.equal(a.values["home-pork"], 14.06);
  assert.equal(a.values["home-belly"], 12.37);
  assert.equal(a.values["home-lamb"], 37.76);
  assert.equal(a.values["home-brisket"], 45.03);
  assert.equal(a.values["home-chicken"], 12.75);
  assert.equal(a.values["home-beef"], undefined);
  const xian = `<meta name="PubDate" content="2026-12-22 11:40"><p>面粉（特一粉）、大米（粳米）全市平均零售价每500克分别为2.20元、3.08元。精瘦肉（去皮去骨）全市平均零售价每500克为13.67元。后腿肉全市平均零售价每500克为9.63元。草鱼（活鱼）全市平均零售价每500克为9.00元。</p><p>上涨的品种为韭菜、黄瓜、西葫芦、蘑菇、豆角；涨幅分别为9.4%，全市平均零售价每500克分别为3.83元、4.90元、3.50元、4.67元、4.83元。</p>`;
  const b = parseXianHtml(xian);
  assert.equal(b.date, "2026-12-22");
  assert.equal(b.values["home-flour"], 2.2);
  assert.equal(b.values["home-rice"], 3.08);
  assert.equal(b.values["home-pork"], 13.67);
  assert.equal(b.values["home-carp"], 9);
  assert.equal(b.values["home-chive"], 3.83);
  assert.equal(b.values["home-cucumber"], 4.9);
  assert.equal(b.values["home-zucchini"], 3.5);
  assert.equal(b.values["home-mushroom"], 4.67);
  assert.equal(b.values["home-bean-pod"], 4.83);
});
test("昆明对比表集市优先超市补齐，成都表只读成都段，杭州跳过批发句", () => {
  const { parseKunmingSheets, parseChengduRows, parseHangzhouHtml, priceAnomaly } = require("../lib/price-parsers.ts");
  const kunming = [
    { name: "超市", rows: [["报价时间：2026年12月17日"]] },
    { name: "707对比分析_全字段", rows: [
      ["一、超市品种均价对比（全字段，42品种）"],
      ["类别", "品种", "规格", "单位", "备注", "706均价", "707均价"],
      ["蔬菜", "菠  菜", "公斤", "公斤", "", 13.81, 14.59],
      ["肉 禽 蛋奶", "猪后腿肉", "公斤", "公斤", "", 18.2, 17.45],
      ["", "", "", "", "", "", ""],
      ["二、集市品种均价对比（全字段，40品种）"],
      ["类别", "品种", "规格", "单位", "备注", "706均价", "707均价"],
      ["蔬菜", "菠  菜", "公斤", "公斤", "", 8.17, 7.2],
      ["肉禽蛋", "猪后腿肉", "公斤", "公斤", "", 21.5, 21.14],
      ["水果", "苹 果", "公斤", "公斤", "", 9.75, 10.1],
      ["肉禽蛋", "纯牛奶", "250ml（普通）盒装", "盒", "", 2.65, 2.65],
    ] },
  ];
  const k = parseKunmingSheets(kunming);
  assert.equal(k.date, "2026-12-17");
  assert.equal(k.values["home-spinach"], 3.6);
  assert.equal(k.values["home-pork"], 10.57);
  assert.equal(k.values["home-apple"], 5.05);
  assert.equal(k.values["home-milk"], 2.65);
  const chengdu = [
    ["成都市主副食品价格监测周报"],
    ["", "采价日期：2026年12月17日"],
    ["项目名称", "规格等级", "指标解释", "单位", "本期价格"],
    ["猪肉—精瘦肉", "肉禽蛋", "鲜", "元/500克", 12.56],
    ["猪肉—肋条肉", "肉禽蛋", "五花肉，鲜", "元/500克", 12],
    ["面粉散装", "主食", "标准粉", "元/500克", 2.95],
    ["籼米散装", "主食", "二级", "元/500克", 2.54],
    ["牛奶", "其它食品", "纯牛奶，盒装250ml", "元/盒", 2.85],
    ["鸡蛋", "肉禽蛋", "鸡场蛋，普通鸡蛋", "元/500克", 5.48],
    ["德阳市主副食品价格监测周报", "", "", "", ""],
    ["猪肉—精瘦肉", "肉禽蛋", "鲜", "元/500克", 99],
  ];
  const c = parseChengduRows(chengdu);
  assert.equal(c.date, "2026-12-17");
  assert.equal(c.values["home-pork"], 12.56);
  assert.equal(c.values["home-belly"], 12);
  assert.equal(c.values["home-flour"], 2.95);
  assert.equal(c.values["home-rice"], 2.54);
  assert.equal(c.values["home-milk"], 2.85);
  assert.equal(c.values["home-egg"], 5.48);
  const hz = `<p>据杭州市菜篮子重点商品保供运行平台统计，2026年11月23日-2026年11月29日我市生活必需品市场货源充足。</p><p>据对农贸市场猪肉零售价格监测统计，与前一周相比：猪全精肉28.78元/公斤，下跌0.76%；猪肋条肉28.24元/公斤，下跌0.21%。</p><p>据对主要蔬菜批发交易市场监测统计，其中，涨幅较大的为：青圆椒5.84元/公斤，上涨13.18%；菠菜6.72元/公斤，上涨7.52%。</p><p>据对重点农贸市场监测统计，与前一周相比，其中，涨幅较大的为：四季豆17.64元/公斤，上涨15.36%；黄瓜10.4元/公斤，上涨13.89%。</p><p>据对农贸市场羊肉零售价格监测统计，羊肉本周零售价格86.26元/公斤，与前一周相比羊肉86.08元/公斤，上涨0.20%。</p>`;
  const h = parseHangzhouHtml(hz);
  assert.equal(h.date, "2026-11-29");
  assert.equal(h.values["home-pork"], 14.39);
  assert.equal(h.values["home-belly"], 14.12);
  assert.equal(h.values["home-spinach"], undefined);
  assert.equal(h.values["home-bean-pod"], 8.82);
  assert.equal(h.values["home-cucumber"], 5.2);
  assert.equal(h.values["home-lamb"], 43.13);
  assert.notEqual(priceAnomaly(10, 35), null);
  assert.notEqual(priceAnomaly(10, 3), null);
  assert.equal(priceAnomaly(10, 15), null);
  assert.equal(priceAnomaly(null, 99), null);
});
test("价格工具：地区报价筛选、历史不足如实说明、同类替代与预算比较", async () => {
  const pt = require("../lib/price-tools.ts");
  const regional = await pt.getRegionalFoodPrices("成都", ["猪肉", "鸡蛋", "不存在的食材"]);
  assert.equal(regional.status, "OK");
  assert.equal(regional.items.length, 2);
  assert.ok(regional.items.every(i => i.price > 0 && i.name));
  assert.equal(regional.missing.length, 1);
  assert.equal(regional.area, "成都市");
  const unknown = await pt.getRegionalFoodPrices("火星");
  assert.equal(unknown.status, "NO_REGION");
  const trend = await pt.getFoodPriceTrend("成都", "猪肉", 30);
  assert.ok(trend.status === "INSUFFICIENT" || trend.status === "UNAVAILABLE");
  assert.equal(trend.change, null);
  const alt = await pt.findAffordableAlternatives("成都", "猪肉", 4);
  assert.equal(alt.status, "OK");
  assert.ok(alt.item && alt.item.costPer100gProtein > 0);
  assert.ok(alt.alternatives.length > 0);
  assert.ok(alt.alternatives.every(a => a.costPer100gProtein < alt.item.costPer100gProtein && a.price > 0));
  const cmp = pt.optimizeMealBudget({ budget: 30, options: [
    { name: "方案A", cost: 32, kcal: 1800, proteinG: 80 },
    { name: "方案B", cost: 24, kcal: 1900, proteinG: 90 },
    { name: "方案C", cost: null },
  ] });
  assert.equal(cmp.status, "OK");
  assert.equal(cmp.cheapest, "方案B");
  assert.deepEqual(cmp.withinBudget, ["方案B"]);
  assert.deepEqual(cmp.overBudget, ["方案A"]);
  assert.equal(cmp.bestProteinPerYuan, "方案B");
  assert.equal(cmp.options.find(o => o.name === "方案C").withinBudget, null);
});
test("计划价格工具：预算比较、当地价格与更便宜的合规替换", async () => {
  const { planMenu } = require("../lib/meal-planner.ts");
  const { makePlanPriceTools } = require("../lib/price-tools.ts");
  const market = require("../content/retail-prices.json")["重庆"];
  const profile = base({ city: "重庆市", budget: "30" }, { scene: "home" });
  const planned = planMenu(profile, null, { market });
  assert.ok(planned.decision.options.length >= 1);
  const logs = [];
  const priceTools = makePlanPriceTools(planned.decision, logs);
  const opt = await execute(priceTools.tools.optimizeMealBudget, {});
  assert.equal(opt.status, "OK");
  assert.equal(opt.budget, 30);
  assert.ok(opt.options.length >= 1);
  assert.equal(opt.selected.id, planned.decision.selected);
  assert.ok(opt.options.every(o => o.cost === null || o.cost <= 30));
  const regional = await execute(priceTools.tools.getRegionalFoodPrices, { items: ["猪肉"] });
  assert.equal(regional.status, "OK");
  assert.equal(regional.items.length, 1);
  const alt = await execute(priceTools.tools.findAffordableAlternatives, {});
  assert.ok(alt.status === "OK" || alt.status === "NO_ALTERNATIVE");
  for (const row of alt.alternatives ?? []) {
    assert.ok(row.options.every(o => o.cost < row.current.cost));
  }
  assert.ok(logs.some(l => l.name === "optimizeMealBudget" && l.status === "OK"));
  assert.ok(logs.some(l => l.name === "getRegionalFoodPrices" && l.status === "OK"));
});
test("RAG 生成评测打分：要点命中、引用有据、无效引用与拒答措辞", () => {
  const g = require("../lib/rag-gen-eval.ts");
  const passages = [
    { index: 1, content: "成年人每天食盐摄入量不超过5克，烹调油25～30克。" },
    { index: 2, content: "蔬菜300～500克，水果200～350克。" },
  ];
  assert.equal(g.hitsExpected("建议每天食盐不超过 5 克。", { terms: ["5克"] }), true);
  assert.equal(g.hitsExpected("蔬菜每天300~500克，水果200~350克。", { groups: [["300-500", "300克"], ["200-350", "200克"]] }), true);
  assert.equal(g.hitsExpected("蔬菜每天300克。", { groups: [["300-500", "300克"], ["200-350", "200克"]] }), false);
  assert.deepEqual(g.citationIndexes("依据[1]和[1]，另见 [3]。"), [1, 3]);
  assert.deepEqual(g.invalidCitations("见[1][4]", passages), [4]);
  assert.equal(g.groundedCitations("食盐不超过5克[1]。", passages, { terms: ["5克"] }), true);
  assert.equal(g.groundedCitations("食盐不超过5克[2]。", passages, { terms: ["5克"] }), false);
  assert.equal(g.groundedCitations("食盐不超过5克。", passages, { terms: ["5克"] }), false);
  assert.equal(g.looksLikeRefusal("知识库没有相关资料，无法确认。"), true);
  assert.equal(g.looksLikeRefusal("建议每天食盐不超过5克。"), false);
  assert.equal(g.rate([true, false, true, true]), 0.75);
});
test("Agent 状态快照与依从性分析：只用已确认记录，区分已证实与待确认", () => {
  const { buildAgentStateSnapshot } = require("../lib/agent-state.ts");
  const { analyzePlanAdherence } = require("../lib/agent-adherence.ts");
  const profile = base({ city: "重庆市", budget: "30" });
  const plan = make(profile);
  const meal = (hoursAgo, mealType, kcal, proteinG) => ({
    title: "测试餐", mealType, eatenAt: new Date(now.getTime() - hoursAgo * 3600000),
    kcal, proteinG, carbsG: 60, fatG: 15,
  });
  const meals = [
    meal(2, "LUNCH", 600, 22), meal(6, "BREAKFAST", 600, 20),
    meal(26, "LUNCH", 600, 22), meal(30, "BREAKFAST", 600, 20),
  ];
  const dayKey = hoursAgo => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date(now.getTime() - hoursAgo * 3600000));
  const workouts = [
    { dateKey: dayKey(2), sessionKey: "a", title: "全身力量", minutes: 25, steps: [true, true], completedAt: new Date(now.getTime() - 3600000).toISOString() },
    { dateKey: dayKey(26), sessionKey: "b", title: "快走", minutes: 25, steps: [true, false], completedAt: null },
  ];
  const weights = [
    { id: "w1", dateKey: dayKey(0), kg: 62.5, note: "" },
    { id: "w2", dateKey: dayKey(24 * 10), kg: 63.5, note: "" },
  ];
  const snapshot = buildAgentStateSnapshot({
    profile, plan, meals, workouts, weights,
    feedback: { removed: [{ food: "燕麦", count: 2 }], campusChoices: 1 },
    price: { area: "重庆市", date: "2026-12-03", source: "重庆市发展改革委" },
    now,
  });
  assert.equal(snapshot.plan.plannedSessions, plan.movement.sessions.length);
  assert.equal(snapshot.meals.summary.recordCount, 4);
  assert.equal(snapshot.meals.summary.completeDayCount, 2);
  assert.equal(snapshot.meals.summary.avgProteinPerCompleteDay, 42);
  assert.equal(snapshot.workouts.records, 2);
  assert.equal(snapshot.workouts.completedSessions, 1);
  assert.equal(snapshot.workouts.partialSessions, 1);
  assert.equal(snapshot.workouts.recordedDays, 2);
  assert.equal(snapshot.weights.latest.kg, 62.5);
  assert.equal(snapshot.weights.change7d, -1);
  assert.equal(snapshot.behavior.replacedFoods[0].food, "燕麦");
  assert.equal(snapshot.price.area, "重庆市");
  assert.ok(snapshot.notes.some(n => n.includes("未打卡不视为没运动")));
  const analysis = analyzePlanAdherence(snapshot);
  const codes = analysis.issues.map(i => i.code);
  assert.ok(codes.includes("protein_below_reference"));
  assert.ok(codes.includes("workout_completion_low"));
  assert.ok(codes.includes("repeated_food_replacement"));
  const protein = analysis.issues.find(i => i.code === "protein_below_reference");
  assert.equal(protein.confidence, "needs_confirmation");
  assert.ok(protein.evidence.includes("未记录"));
  assert.equal(analysis.issues.find(i => i.code === "repeated_food_replacement").confidence, "confirmed");
  const low = analysis.issues.find(i => i.code === "workout_completion_low");
  assert.equal(low.confidence, "needs_confirmation");
  assert.ok(low.evidence.includes("未打卡"));
});
test("依从性分析：没有记录或没有打卡时不下负面结论", () => {
  const { buildAgentStateSnapshot } = require("../lib/agent-state.ts");
  const { analyzePlanAdherence } = require("../lib/agent-adherence.ts");
  const profile = base({ city: "重庆市", budget: "30" });
  const plan = make(profile);
  const empty = buildAgentStateSnapshot({ profile, plan, meals: [], workouts: [], weights: [], now });
  const analysis = analyzePlanAdherence(empty);
  const codes = analysis.issues.map(i => i.code);
  assert.ok(codes.includes("meal_logging_sparse"));
  assert.ok(codes.includes("workout_logging_absent"));
  assert.ok(!codes.includes("workout_completion_low"));
  assert.ok(!codes.includes("protein_below_reference"));
  const absent = analysis.issues.find(i => i.code === "workout_logging_absent");
  assert.equal(absent.confidence, "needs_confirmation");
  assert.ok(absent.evidence.includes("未打卡不等于没运动"));
  const noProfile = buildAgentStateSnapshot({ profile: null, plan: null, meals: [], workouts: [], weights: [], now });
  assert.deepEqual(analyzePlanAdherence(noProfile).issues.map(i => i.code), ["no_profile"]);
});
test("方案模拟器：超预算被结构化拒绝，合规方案通过并计算差异", () => {
  const { simulatePlanChange } = require("../lib/agent-simulator.ts");
  const market = require("../content/retail-prices.json")["重庆"];
  const profile = base({ city: "重庆市", budget: "30" });
  const baseline = make(profile, { market });
  const tight = simulatePlanChange(profile, { budget: "1" }, { market, now, baselinePlan: baseline });
  assert.equal(tight.status, "failed");
  assert.equal(tight.failures[0].code, "BUDGET_OVER");
  assert.equal(tight.plan, null);
  const ok = simulatePlanChange(profile, { minutes: "25", days: "2" }, { market, now, baselinePlan: baseline });
  assert.equal(ok.status, "passed");
  assert.equal(ok.failures.length, 0);
  assert.equal(ok.metrics.plannedSessions, 2);
  assert.equal(ok.metrics.weeklyMinutes, 50);
  assert.ok(ok.metrics.dailyCost !== null && ok.metrics.dailyCost <= 30);
  assert.equal(ok.diff.plannedSessions, -1);
  assert.equal(ok.diff.weeklyMinutes, -25);
  assert.ok(ok.plan);
  const bad = simulatePlanChange(profile, { minutes: "99" }, { market, now });
  assert.equal(bad.status, "failed");
  assert.equal(bad.failures[0].code, "INVALID_PATCH");
});
test("最多 3 轮重规划：第 3 个候选才通过时返回它", () => {
  const { runSimulationAttempts, MAX_SIMULATION_ATTEMPTS } = require("../lib/agent-simulator.ts");
  const market = require("../content/retail-prices.json")["重庆"];
  const profile = base({ city: "重庆市", budget: "30" });
  assert.equal(MAX_SIMULATION_ATTEMPTS, 3);
  const batch = runSimulationAttempts(profile, [{ budget: "1" }, { budget: "2" }, { budget: "30" }, { budget: "40" }], { market, now });
  assert.equal(batch.evaluated, 3);
  assert.equal(batch.attempts.length, 3);
  assert.equal(batch.attempts[0].result.status, "failed");
  assert.equal(batch.attempts[1].result.status, "failed");
  assert.equal(batch.passed?.status, "passed");
  assert.deepEqual(batch.passed?.patch, { budget: "30" });
  const none = runSimulationAttempts(profile, [{ budget: "1" }, { budget: "2" }, { budget: "3" }], { market, now });
  assert.equal(none.evaluated, 3);
  assert.equal(none.passed, null);
});
test("模拟与执行一致：保留历史修订（取消加餐/额外忌口）时预测等于正式生成", () => {
  const { buildPlan } = require("../lib/plan-engine.ts");
  const { simulatePlanChange, metricsFromPlan, applyProfilePatch, proposalDirective } = require("../lib/agent-simulator.ts");
  const market = require("../content/retail-prices.json")["重庆"];
  const profile = base({ city: "重庆市", budget: "30" });
  const first = make(profile, { market });
  const revisionDirective = { summary: "取消加餐并避开鸡肉", notes: [], diet: { style: null, removeSnack: true, extraAvoid: "鸡肉", meals: [] }, movement: null };
  const baseline = buildPlan(profile, 1, now, { market, previousPlan: first, revisionDirective });
  assert.equal(baseline.diet.meals.length, 3);
  const result = simulatePlanChange(profile, { minutes: "15" }, { market, now, baselinePlan: baseline, baselineProfile: profile });
  assert.equal(result.status, "passed");
  assert.equal(result.metrics.meals.length, 3);
  assert.equal(result.diff.weeklyMinutes, -30);
  const patched = applyProfilePatch(profile, { minutes: "15" });
  const reference = buildPlan(patched, 2, now, { market, previousPlan: baseline, revisionDirective: proposalDirective(patched, "确认") });
  const refMetrics = metricsFromPlan(reference);
  assert.equal(result.metrics.meals.length, refMetrics.meals.length);
  assert.equal(result.metrics.dailyCost, refMetrics.dailyCost);
  assert.equal(result.metrics.plannedSessions, refMetrics.plannedSessions);
  assert.equal(result.metrics.weeklyMinutes, refMetrics.weeklyMinutes);
});
test("待确认建议：演示身份不保存，登录用户才会写入 pending（不直接改计划）", async () => {
  const { proposePlanUpdate, AgentProposalError } = require("../lib/agent-proposal.ts");
  await assert.rejects(
    () => proposePlanUpdate({ kind: "demo", sessionId: "s1", displayName: "测试" }, { patch: { days: "2" }, reason: "时间不足" }),
    error => error instanceof AgentProposalError && error.code === "DEMO_UNSUPPORTED",
  );
});
test("权限边界：补丁只允许四个策略字段，Agent 工具里没有确认/启用/删除类操作", async () => {
  const { proposePlanUpdate, AgentProposalError } = require("../lib/agent-proposal.ts");
  const fakeUser = { kind: "user", userId: "u1", profileId: "p1", displayName: "测试", email: "t@example.com" };
  for (const patch of [{ avoid: "花生" }, { days: "2", equipment: [] }, { goal: "gain" }]) {
    await assert.rejects(
      () => proposePlanUpdate(fakeUser, { patch, reason: "测试" }),
      error => error instanceof AgentProposalError && error.code === "INVALID_PATCH",
    );
  }
  const { createAgentOpsTools } = require("../lib/agent-ops-tools.ts");
  const names = Object.keys(createAgentOpsTools(fakeUser));
  assert.deepEqual(names.sort(), [
    "analyzePlanAdherence", "detectBehaviorPatterns", "evaluatePreviousAdjustment", "generateAdjustmentCandidates",
    "getUserState", "getWorkoutHistory", "proposePlanUpdate", "simulatePlanChanges", "validatePlanConstraints",
  ].sort());
  assert.ok(!names.some(n => /confirm|activate|delete|apply|save|reset/i.test(n)));
});
test("Agent 操作工具：演示身份可用只读快照/依从性，写建议被拒", async () => {
  const { createAgentOpsTools } = require("../lib/agent-ops-tools.ts");
  const tools = createAgentOpsTools({ kind: "demo", sessionId: "ops-" + Date.now(), displayName: "测试" });
  const state = await execute(tools.getUserState, {});
  assert.equal(state.demo, true);
  assert.ok(state.notes.some(n => n.includes("未打卡")));
  const adherence = await execute(tools.analyzePlanAdherence, {});
  assert.ok(Array.isArray(adherence.issues));
  const patterns = await execute(tools.detectBehaviorPatterns, {});
  assert.ok(Array.isArray(patterns.replacedFoods));
  const history = await execute(tools.getWorkoutHistory, { days: 7 });
  assert.ok(Array.isArray(history.records));
  const previous = await execute(tools.evaluatePreviousAdjustment, {});
  assert.equal(previous.status, "DEMO_UNSUPPORTED");
  const proposal = await execute(tools.proposePlanUpdate, { patch: { days: "2" }, reason: "时间不足" });
  assert.equal(proposal.status, "REJECTED");
  assert.equal(proposal.error, "DEMO_UNSUPPORTED");
  assert.equal((await execute(tools.simulatePlanChanges, { patch: { days: "2" } })).status, "NO_PROFILE");
  assert.equal((await execute(tools.validatePlanConstraints, {})).status, "NO_PROFILE");
  assert.equal((await execute(tools.generateAdjustmentCandidates, {})).status, "NO_PROFILE");
});
test("Agent 事件评估：只对值得干预的事件触发，且不把未打卡当没运动", () => {
  const { assessAgentEvent } = require("../lib/agent-events.ts");
  const { buildAgentStateSnapshot } = require("../lib/agent-state.ts");
  const profile = base({ city: "重庆市", budget: "30" });
  const plan = make(profile);
  const empty = buildAgentStateSnapshot({ profile, plan, meals: [], workouts: [], weights: [], now });
  assert.equal(assessAgentEvent("MEAL_CONFIRMED", empty).triggered, false);
  const workout = assessAgentEvent("WORKOUT_UPDATED", empty);
  assert.equal(workout.triggered, false);
  assert.ok(workout.reason.includes("未打卡不等于没运动"));
  assert.equal(assessAgentEvent("WEEK_COMPLETED", empty).triggered, true);
  const dayKey = hoursAgo => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date(now.getTime() - hoursAgo * 3600000));
  const withLow = buildAgentStateSnapshot({ profile, plan, meals: [], weights: [], now, workouts: [
    { dateKey: dayKey(2), sessionKey: "a", title: "全身力量", minutes: 25, steps: [true, false], completedAt: null },
  ] });
  const low = assessAgentEvent("WORKOUT_UPDATED", withLow);
  assert.equal(low.triggered, true);
  assert.equal(low.confidence, "needs_confirmation");
  assert.ok(low.issueCodes.includes("workout_completion_low"));
});
test("调整效果回看：用记录事实评估，无记录不下结论，不把降低目标当改善", () => {
  const { summarizeAdjustmentOutcome } = require("../lib/agent-reflection.ts");
  const baseInput = { observationDays: 7, projected: { metrics: { plannedSessions: 3, weeklyMinutes: 75 } }, baseline: { metrics: null } };
  const actual = over => ({ completedSessions: 0, partialSessions: 0, records: 0, recordedDays: 0, completeMealDays: 0, avgProteinPerCompleteDay: null, ...over });
  assert.equal(summarizeAdjustmentOutcome({ ...baseInput, actual: actual({}) }).verdict, "insufficient");
  const achieved = summarizeAdjustmentOutcome({ ...baseInput, actual: actual({ records: 3, completedSessions: 3, recordedDays: 3, completeMealDays: 4, avgProteinPerCompleteDay: 70 }) });
  assert.equal(achieved.verdict, "achieved");
  assert.ok(achieved.summary.includes("3/3"));
  assert.ok(achieved.note.includes("不等于健康效果"));
  assert.equal(summarizeAdjustmentOutcome({ ...baseInput, actual: actual({ records: 2, completedSessions: 1 }) }).verdict, "partial");
  assert.equal(summarizeAdjustmentOutcome({ ...baseInput, actual: actual({ records: 1, completedSessions: 0 }) }).verdict, "not_met");
  const biweekly = summarizeAdjustmentOutcome({ ...baseInput, observationDays: 14, actual: actual({ records: 6, completedSessions: 3, recordedDays: 6 }) });
  assert.equal(biweekly.verdict, "partial");
  assert.ok(biweekly.summary.includes("3/6"));
  assert.equal(biweekly.planned.expectedSessions, 6);
  const budgetOnly = summarizeAdjustmentOutcome({
    observationDays: 7, patch: { budget: "25" }, projected: { metrics: { plannedSessions: 3, weeklyMinutes: 75 } }, baseline: { metrics: null },
    actual: actual({ completeMealDays: 3, avgProteinPerCompleteDay: 40 }), proteinLow: 80,
  });
  assert.equal(budgetOnly.verdict, "partial");
  assert.ok(budgetOnly.summary.includes("无法验证预算目标"));
});
test("长期策略记忆：只允许策略类字段，禁用忌口/过敏类，演示身份只读为空", async () => {
  const mem = require("../lib/agent-memory.ts");
  assert.equal(mem.normalizeMemoryValue("minutes", "25").value, "25");
  assert.ok("error" in mem.normalizeMemoryValue("allergy", "花生"));
  assert.ok("error" in mem.normalizeMemoryValue("avoid", "花生"));
  assert.ok("error" in mem.normalizeMemoryValue("minutes", "99"));
  assert.ok("error" in mem.normalizeMemoryValue("budget", "abc"));
  assert.equal(mem.defaultMemoryLabel("minutes", "25"), "训练时长偏好：25 分钟");
  const demo = { kind: "demo", sessionId: "mem-demo", displayName: "测试" };
  assert.deepEqual(await mem.listAgentMemories(demo), []);
  await assert.rejects(
    () => mem.createUserMemory(demo, { kind: "minutes", value: "25" }),
    error => error instanceof mem.AgentMemoryError && error.code === "DEMO_UNSUPPORTED",
  );
});

