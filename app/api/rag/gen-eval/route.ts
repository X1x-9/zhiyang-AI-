import fs from "node:fs/promises";
import path from "node:path";
import { embedMany, generateText } from "ai";
import { NextResponse } from "next/server";
import { getChatModelName, getEmbeddingModel, getModel } from "@/lib/ai-tools";
import { isRagConfigured, searchKnowledge } from "@/lib/rag";
import {
  citationIndexes, groundedCitations, hitsExpected, invalidCitations, looksLikeRefusal, rate, type GenEvalSpec,
} from "@/lib/rag-gen-eval";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type GenCase = { id: string; type: "positive" | "negative"; query: string; expectTitle?: string } & GenEvalSpec;
type EvalFile = { version?: number; description?: string; cases: GenCase[] };
type PromptPassage = { index: number; title: string; section: string | null; content: string };

const BASE_SYSTEM = [
  "你是智养 AI 健康助手。用简体中文简洁回答，不要使用 Markdown 标题、加粗或表格。",
  "只依据可靠信息回答。营养与运动建议只是一般性生活方式信息，不做疾病诊断，不推荐处方药或具体用药剂量，必要时提醒咨询医生或药师。",
  "如果缺乏可靠依据或不确定，要明确说明无法确认，不要编造来源、链接或引用编号。",
].join("");

const RAG_HINT = [
  "下面提供检索到的已审核知识库资料，编号为 [n]。",
  "如果资料与问题相关，请依据资料回答，并在用到资料的句子末尾标注对应编号（如 [1]）；只标注实际使用的资料，不要另写来源列表或输出链接。",
  "如果资料不能回答用户问题，或没有检索到资料，就直接说明无法确认，不要硬答或编造引用。",
].join("");

function isEnabled() {
  return process.env.NODE_ENV !== "production" || process.env.RAG_GEN_EVAL_ENABLED === "true";
}

function ragSystem(passages: PromptPassage[], status: string) {
  if (status !== "OK" || !passages.length) return `${BASE_SYSTEM}\n\n${RAG_HINT}\n\n（本次知识库没有检索到相关资料。）`;
  const material = passages
    .map(p => `[${p.index}] ${p.title}${p.section ? " · " + p.section : ""}\n${p.content}`)
    .join("\n\n");
  return `${BASE_SYSTEM}\n\n${RAG_HINT}\n\n资料：\n${material}`;
}

async function loadCases() {
  const file = path.join(process.cwd(), "content", "rag-gen-eval.json");
  const raw = (await fs.readFile(file, "utf8")).replace(/^\uFEFF/, "");
  const data = JSON.parse(raw) as EvalFile;
  if (!Array.isArray(data.cases) || !data.cases.length) throw new Error("评测集为空。");
  for (const item of data.cases) {
    if (!item || typeof item.id !== "string" || typeof item.query !== "string" || !item.query.trim()) throw new Error("评测集存在缺少 id 或 query 的条目。");
    if (item.type !== "positive" && item.type !== "negative") throw new Error(`评测集条目 ${item.id} 的 type 无效。`);
  }
  return data.cases;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function POST() {
  if (!isEnabled()) return NextResponse.json({ error: "NOT_AVAILABLE" }, { status: 404 });
  if (!isRagConfigured() || !process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: "RAG_NOT_CONFIGURED", message: "数据库、向量服务或对话模型未配置，无法运行生成质量评测。" }, { status: 503 });
  }
  try {
    const cases = await loadCases();
    const model = getModel();
    const embeddings: number[][] = [];
    for (let index = 0; index < cases.length; index += 10) {
      const batch = cases.slice(index, index + 10);
      const { embeddings: vectors } = await embedMany({ model: getEmbeddingModel(), values: batch.map(item => item.query) });
      if (vectors.length !== batch.length) throw new Error(`向量数量异常：期望 ${batch.length}，实际 ${vectors.length}。`);
      embeddings.push(...vectors);
    }

    const results = await mapLimit(cases, 3, async (item, index) => {
      const retrieval = await searchKnowledge(item.query, 4, { queryEmbedding: embeddings[index] });
      const passages: PromptPassage[] = retrieval.status === "OK"
        ? retrieval.passages.map(p => ({ index: p.index, title: p.title, section: p.section, content: p.content }))
        : [];
      const spec: GenEvalSpec = { terms: item.terms, groups: item.groups };

      async function arm(system: string) {
        const started = Date.now();
        try {
          const result = await generateText({ model, system, prompt: item.query, temperature: 0.2, maxOutputTokens: 450 });
          const answer = result.text.trim();
          const cites = citationIndexes(answer);
          if (item.type === "positive") {
            return {
              answer, latencyMs: Date.now() - started, error: null as string | null,
              hit: hitsExpected(answer, spec), cited: cites.length > 0, grounded: groundedCitations(answer, passages, spec),
              invalidCitations: invalidCitations(answer, passages), refused: looksLikeRefusal(answer),
            };
          }
          return {
            answer, latencyMs: Date.now() - started, error: null as string | null,
            hit: false, cited: cites.length > 0, grounded: false,
            invalidCitations: invalidCitations(answer, passages), refused: looksLikeRefusal(answer),
          };
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 160) : "unknown";
          return { answer: "", latencyMs: Date.now() - started, error: message, hit: false, cited: false, grounded: false, invalidCitations: [], refused: false };
        }
      }

      const [rag, baseline] = await Promise.all([arm(ragSystem(passages, retrieval.status)), arm(BASE_SYSTEM)]);
      return {
        id: item.id, type: item.type, query: item.query,
        retrieval: { status: retrieval.status, topTitle: retrieval.passages[0]?.title ?? null, count: passages.length },
        rag, baseline,
      };
    });

    const positives = results.filter(item => item.type === "positive");
    const negatives = results.filter(item => item.type === "negative");
    const summarize = (armName: "rag" | "baseline") => {
      const pick = (item: typeof results[number]) => item[armName];
      const all = results;
      const latencies = all.map(item => pick(item).latencyMs);
      return {
        positiveCount: positives.length,
        factHitRate: rate(positives.map(item => pick(item).hit)),
        citedRate: rate(positives.map(item => pick(item).cited)),
        groundedRate: rate(positives.map(item => pick(item).grounded)),
        invalidCitationRate: rate(all.map(item => pick(item).invalidCitations.length > 0)),
        negativeCount: negatives.length,
        negativeRefusalRate: rate(negatives.map(item => pick(item).refused)),
        errorRate: rate(all.map(item => Boolean(pick(item).error))),
        avgLatencyMs: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : 0,
      };
    };

    const report = {
      generatedAt: new Date().toISOString(),
      model: getChatModelName(),
      dataset: { total: cases.length, positives: positives.length, negatives: negatives.length },
      retrieval: {
        positivesOk: positives.filter(item => item.retrieval.status === "OK").length,
        negativesNoMatch: negatives.filter(item => item.retrieval.status === "NO_MATCH").length,
      },
      arms: { rag: summarize("rag"), baseline: summarize("baseline") },
      note: "自动代理指标（期望要点词命中、引用编号与资料支持、负向问题拒答措辞），不等同于人工评审；词面命中受表述影响。",
      cases: results,
    };
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    console.warn("[rag-gen-eval] failed:", message);
    return NextResponse.json({ error: "EVAL_FAILED", message: message.slice(0, 300) }, { status: 500 });
  }
}
