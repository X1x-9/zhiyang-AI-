// Scheduled price collector. Run every 30 minutes from cron:
//   */30 * * * * cd /opt/zhiyang-ai && npm run prices:crawl >> /var/log/zhiyang-prices.log 2>&1
// Daily feeds run 3x/day, weekly feeds 1x/day; failures retry after 30 minutes (max 3).
import "./load-env.mjs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { getPrisma } = require("../lib/prisma.ts");
const { feeds, crawlPrices } = require("../lib/retail-crawler.ts");
const { savePriceBook } = require("../lib/price-store.ts");

const LIMITS = { daily: 8 * 3600e3, weekly: 24 * 3600e3, monthly: 24 * 3600e3 };
const args = process.argv.slice(2);
const force = args.includes("--force");
const keys = args.filter(arg => !arg.startsWith("--"));
const now = new Date();
const dayOf = date => new Date(date.getTime() + 8 * 3600e3).toISOString().slice(0, 10);
const prisma = getPrisma();

for (const [key, feed] of Object.entries(feeds)) {
  await prisma.priceSource.upsert({
    where: { key },
    create: { key, area: feed.area, authority: feed.source, cadence: feed.cadence },
    update: { area: feed.area, authority: feed.source, cadence: feed.cadence },
  });
}

const sources = await prisma.priceSource.findMany({ where: { enabled: true } });
let ran = 0;
for (const source of sources) {
  if (keys.length ? !keys.includes(source.key) : !force && source.nextAttemptAt && source.nextAttemptAt > now) continue;
  ran++;
  const startedAt = new Date();
  const interval = LIMITS[source.cadence] ?? LIMITS.weekly;
  try {
    const book = await crawlPrices(source.key);
    const saved = await savePriceBook(source.key, book);
    await prisma.priceSource.update({
      where: { key: source.key },
      data: {
        lastCheckedAt: new Date(), lastSuccessAt: new Date(), nextAttemptAt: new Date(Date.now() + interval),
        consecutiveFailures: 0, lastStatus: "ok", lastError: null,
      },
    });
    await prisma.priceCrawlLog.create({
      data: {
        sourceKey: source.key, startedAt, durationMs: Date.now() - startedAt.getTime(),
        status: "ok", items: saved.total, message: saved.flagged ? `异常标记 ${saved.flagged} 项` : null,
      },
    });
    console.log(`OK    ${source.key} ${book.date} ${saved.total} 项${saved.flagged ? `（异常标记 ${saved.flagged} 项）` : ""}`);
  } catch (error) {
    const message = String(error?.message ?? error).slice(0, 500);
    const failures = source.consecutiveFailures + 1;
    await prisma.priceSource.update({
      where: { key: source.key },
      data: {
        lastCheckedAt: new Date(), consecutiveFailures: failures,
        nextAttemptAt: new Date(Date.now() + (failures < 3 ? 30 * 60e3 : interval)),
        lastStatus: "failed", lastError: message,
      },
    });
    await prisma.priceCrawlLog.create({
      data: { sourceKey: source.key, startedAt, durationMs: Date.now() - startedAt.getTime(), status: "failed", message },
    });
    console.error(`FAIL  ${source.key} ${message}`);
    process.exitCode = 1;
  }
}

const lastExpiry = await prisma.priceSource.aggregate({ _max: { lastExpiryCheckAt: true } });
const lastDay = lastExpiry._max.lastExpiryCheckAt ? dayOf(lastExpiry._max.lastExpiryCheckAt) : "";
if (lastDay !== dayOf(now)) {
  for (const source of await prisma.priceSource.findMany()) {
    const feed = feeds[source.key];
    if (!feed) continue;
    const ageMs = source.lastSuccessAt ? Date.now() - source.lastSuccessAt.getTime() : Infinity;
    if (ageMs >= feed.days * 86400000) {
      await prisma.priceCrawlLog.create({ data: { sourceKey: source.key, status: "stale", message: `超过 ${feed.days} 天没有成功更新` } });
      await prisma.priceSource.update({ where: { key: source.key }, data: { lastStatus: "stale" } });
      console.error(`STALE ${source.key}`);
    }
  }
  await prisma.priceSource.updateMany({ data: { lastExpiryCheckAt: now } });
}

console.log(`done: ${ran} 个数据源本次到期处理`);
await prisma.$disconnect();
