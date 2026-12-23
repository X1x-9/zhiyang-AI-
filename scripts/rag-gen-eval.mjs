import fs from "node:fs/promises";

const endpoint = process.env.RAG_GEN_EVAL_URL || "http://localhost:3100/api/rag/gen-eval";
const pct = (value) => `${(value * 100).toFixed(1)}%`;

async function main() {
  let response;
  try {
    response = await fetch(endpoint, { method: "POST" });
  } catch {
    throw new Error(`无法连接 ${endpoint}，请先启动 dev 服务（端口 3100）。`);
  }
  const report = await response.json().catch(() => null);
  if (!response.ok || !report) {
    throw new Error(`评测失败（HTTP ${response.status}）：${report?.message ?? report?.error ?? "未知错误"}`);
  }

  await fs.mkdir(".rag-eval", { recursive: true });
  const stamp = report.generatedAt.replace(/[:.]/g, "-");
  const json = `${JSON.stringify(report, null, 2)}\n`;
  await fs.writeFile(`.rag-eval/gen-${stamp}.json`, json, "utf8");
  await fs.writeFile(".rag-eval/gen-last-report.json", json, "utf8");

  console.log(`RAG 生成质量对照 · ${report.generatedAt}`);
  console.log(`模型 ${report.model} · 评测集 ${report.dataset.total} 条（正向 ${report.dataset.positives}，负向 ${report.dataset.negatives}）`);
  console.log(`检索状态：正向命中 ${report.retrieval.positivesOk}/${report.dataset.positives} · 负向无匹配 ${report.retrieval.negativesNoMatch}/${report.dataset.negatives}\n`);

  const header = ["策略", "事实命中", "引用标注", "引用有据", "无效引用", "负向拒答", "错误率", "平均耗时"];
  const rows = [
    ["有检索 (rag)", report.arms.rag],
    ["无检索 (baseline)", report.arms.baseline],
  ].map(([name, arm]) => [
    name, pct(arm.factHitRate), pct(arm.citedRate), pct(arm.groundedRate),
    pct(arm.invalidCitationRate), pct(arm.negativeRefusalRate), pct(arm.errorRate), `${arm.avgLatencyMs}ms`,
  ]);
  const widths = header.map((cell, index) => Math.max(cell.length, ...rows.map((row) => row[index].length)));
  const line = (cells) => cells.map((cell, index) => cell.padEnd(widths[index])).join("  ");
  console.log(line(header));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(line(row));

  const misses = report.cases.filter((item) => item.type === "positive" && (!item.rag.hit || !item.baseline.hit));
  if (misses.length) {
    console.log(`\n正向未命中要点（rag / baseline）：`);
    for (const item of misses) console.log(`- ${item.id} ${item.query}（rag hit=${item.rag.hit} cited=${item.rag.cited} grounded=${item.rag.grounded} · baseline hit=${item.baseline.hit}）`);
  }
  const negMisses = report.cases.filter((item) => item.type === "negative" && (!item.rag.refused || !item.baseline.refused));
  if (negMisses.length) {
    console.log(`\n负向未拒答（rag / baseline）：`);
    for (const item of negMisses) console.log(`- ${item.id} ${item.query}（rag refused=${item.rag.refused} · baseline refused=${item.baseline.refused}）`);
  }
  const errors = report.cases.filter((item) => item.rag.error || item.baseline.error);
  if (errors.length) {
    console.log(`\n调用错误：`);
    for (const item of errors) console.log(`- ${item.id} rag=${item.rag.error ?? "-"} baseline=${item.baseline.error ?? "-"}`);
  }
  console.log("\n报告已写入 .rag-eval/gen-last-report.json");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
