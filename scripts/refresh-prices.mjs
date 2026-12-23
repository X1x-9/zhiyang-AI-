import { createRequire } from "node:module";
import { writeFile, rename } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { feeds, crawlPrices } = require("../lib/retail-crawler.ts");
const records = require("../content/retail-prices.json");
const keys = process.argv.slice(2);
let changed = 0;
for (const key of keys.length ? keys : Object.keys(feeds)) {
  if (!Object.hasOwn(feeds, key)) { console.error("未接入该地区", key); process.exitCode = 1; continue; }
  try {
    const result = await crawlPrices(key);
    const prev = records[key];
    if (prev && result.date < prev.date) throw Error("不覆盖较新的价格");
    if (prev?.weekly && (!result.weekly || result.weekly.date < prev.weekly.date)) {
      result.weekly = prev.weekly;
      for (const id of prev.weekly.items) result.values[id] = prev.values[id];
    }
    records[key] = result;
    changed++;
    console.log(key, result.area, result.date, Object.keys(result.values).length + " 项", result.weekly?.date ?? "");
  } catch (e) {
    console.error(key, "保留旧快照", e.message);
    process.exitCode = 1;
  }
}
if (changed) {
  const file = new URL("../content/retail-prices.json", import.meta.url);
  const temp = new URL(file.href + "." + process.pid + ".tmp");
  await writeFile(temp, JSON.stringify(records, null, 2) + "\n", {flag:"wx"});
  await rename(temp, file);
}
