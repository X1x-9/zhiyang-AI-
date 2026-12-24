import { createOpenAI, openai } from "@ai-sdk/openai";
import { tool } from "ai";
import { z } from "zod";
import { assessHealthSafety } from "./ai-safety";
import { findChatModel, type ChatModelId } from "./chat-models";
import { searchKnowledge, type KnowledgePassage } from "./rag";
import { getWeatherForecast as fetchWeatherForecast } from "./weather";
import { findAffordableAlternatives, getFoodPriceTrend, getRegionalFoodPrices, optimizeMealBudget } from "./price-tools";

type HealthToolOptions = {
  onKnowledge?: (passages: KnowledgePassage[]) => void;
};

function createHealthToolSet({ onKnowledge }: HealthToolOptions = {}) {
  return {
    calculateNutrition: tool({
      description: "根据用户确认的食材、克数和每100克热量计算单餐营养估算。结果必须表述为估算，不是医疗建议。",
      inputSchema: z.object({ items: z.array(z.object({ name: z.string().min(1).max(80), amountGrams: z.number().min(0).max(3000), kcalPer100g: z.number().min(0).max(900) })).min(1).max(30) }),
      execute: async ({ items }) => {
        const kcal = items.reduce((sum, item) => sum + item.amountGrams * item.kcalPer100g / 100, 0);
        return { estimatedKcal: Math.round(kcal), rangeKcal: [Math.round(kcal * 0.85), Math.round(kcal * 1.2)], note: "视觉份量和烹饪用油可能造成较大误差，请用户确认。" };
      },
    }),
    searchWellnessKnowledge: tool({
      description: "检索审核过的通用健康知识；不得用于诊断或生成个体医疗处方。回答涉及健康知识时优先调用。",
      inputSchema: z.object({ query: z.string().trim().min(2).max(240) }),
      execute: async ({ query }) => {
        const result = await searchKnowledge(query);
        if (result.status === "OK" && result.passages.length) onKnowledge?.(result.passages);
        return result;
      },
    }),
    safetyCheck: tool({
      description: "检查健康问题是否涉及诊断、治疗、急症、饮食失调、自伤或特殊人群；高风险时转介专业人士。",
      inputSchema: z.object({ question: z.string().trim().min(1).max(2000) }),
      execute: async ({ question }) => {
        const assessment = assessHealthSafety(question);
        const risk = assessment.level === "emergency" ? "EMERGENCY" : assessment.level === "caution" ? "REFER" : "ROUTINE";
        const guidance = assessment.level === "emergency"
          ? "不作诊断或处方建议。请立即联系当地急救服务或前往急诊；如有自伤风险，联系急救与心理援助热线，并避免独处。"
          : assessment.level === "caution"
            ? "只提供一般生活方式信息，不作诊断、处方或剂量建议；建议咨询医生或注册营养师。"
            : "仅提供一般生活方式信息；避免承诺疗效。";
        return { risk, reasons: assessment.reasons, guidance };
      },
    }),
    getWeatherForecast: tool({
      description: "获取城市实时天气预报（默认今天，可查未来 1–3 天），用于回答天气与户外活动适宜性；实时数据不可用时会明确失败，不得编造天气。",
      inputSchema: z.object({ city: z.string().trim().min(2).max(60), days: z.number().int().min(1).max(3).optional() }),
      execute: async ({ city, days }) => {
        const result = await fetchWeatherForecast(city, days ?? 1);
        if (!result.ok) return { status: "UNAVAILABLE", message: result.note };
        return result;
      },
    }),
    getRegionalFoodPrices: tool({
      description: "查询用户所在城市或省份最新一期公开的食材零售参考价，可按食材名筛选；当地公告未覆盖的会用近期采集价、全国中位价或内置参考/通用估算价补齐，每项 origin 标明来源，回答时须说明不是全部为当地公示价，不得编造。",
      inputSchema: z.object({ city: z.string().trim().min(2).max(30), items: z.array(z.string().trim().min(1).max(30)).max(30).optional() }),
      execute: async ({ city, items }) => getRegionalFoodPrices(city, items),
    }),
    getFoodPriceTrend: tool({
      description: "查询某食材在用户所在地区的历史公开价格变化；至少需要两期记录，数据不足或没有记录时如实说明，不得推测趋势。",
      inputSchema: z.object({ city: z.string().trim().min(2).max(30), item: z.string().trim().min(1).max(30), days: z.number().int().min(7).max(90).optional() }),
      execute: async ({ city, item, days }) => getFoodPriceTrend(city, item, days ?? 30),
    }),
    findAffordableAlternatives: tool({
      description: "在同类食材中按每 100 克蛋白质的估算成本寻找更便宜的替代（优先当地公告价，未覆盖时用全国近期采集中位价或内置参考价）；属于估算参考。",
      inputSchema: z.object({ city: z.string().trim().min(2).max(30), item: z.string().trim().min(1).max(30), limit: z.number().int().min(1).max(8).optional() }),
      execute: async ({ city, item, limit }) => findAffordableAlternatives(city, item, limit ?? 4),
    }),
    optimizeMealBudget: tool({
      description: "比较若干餐食组合或方案的每日费用与营养数字（是否在预算内、最便宜、蛋白性价比）；只做算术比较，不修改计划。",
      inputSchema: z.object({
        options: z.array(z.object({ name: z.string().trim().min(1).max(60), cost: z.number().min(0).max(100000).nullable(), kcal: z.number().min(0).max(20000).nullable().optional(), proteinG: z.number().min(0).max(2000).nullable().optional() })).min(1).max(20),
        budget: z.number().min(0).max(100000).nullable().optional(),
      }),
      execute: async ({ options, budget }) => optimizeMealBudget({ options, budget: budget ?? null }),
    }),
  };
}

export const healthTools = createHealthToolSet();

export function createHealthTools(options: HealthToolOptions = {}) {
  return createHealthToolSet(options);
}

function withThinking(mode: "enabled" | "disabled", effort?: string): typeof fetch {
  return async (input, init) => {
    if (!init?.body || typeof init.body !== "string") return fetch(input, init);
    try {
      const body = JSON.parse(init.body);
      if (body && typeof body === "object" && body.thinking === undefined) {
        const next = { ...body, thinking: { type: mode } };
        if (effort) next.reasoning_effort = effort;
        init = { ...init, body: JSON.stringify(next) };
      }
    } catch {
      // Non-JSON request bodies are passed through unchanged.
    }
    return fetch(input, init);
  };
}

export function getProvider() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  return baseURL ? createOpenAI({ apiKey, baseURL }) : openai;
}

function getChatProvider() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  const chatFetch = process.env.CHAT_DISABLE_THINKING === "true" ? withThinking("disabled") : undefined;
  return createOpenAI({ apiKey, ...(baseURL ? { baseURL } : {}), ...(chatFetch ? { fetch: chatFetch } : {}) });
}

function getPlanProvider() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  const planFetch = process.env.PLAN_ENABLE_THINKING === "true"
    ? withThinking("enabled", process.env.PLAN_REASONING_EFFORT?.trim() || undefined)
    : undefined;
  return createOpenAI({ apiKey, ...(baseURL ? { baseURL } : {}), ...(planFetch ? { fetch: planFetch } : {}) });
}

export function getChatModelName() {
  return process.env.OPENAI_MODEL || "gpt-4.1-mini";
}

export function getPlanModelName() {
  return process.env.PLAN_MODEL?.trim() || getChatModelName();
}

export function getModel() {
  return getChatProvider()(getChatModelName());
}

function getAltChatCredentials() {
  const apiKey = process.env.ALT_CHAT_API_KEY?.trim();
  const baseURL = process.env.ALT_CHAT_BASE_URL?.trim();
  if (apiKey && baseURL) return { apiKey, baseURL };
  const embeddingKey = process.env.EMBEDDING_API_KEY?.trim();
  const embeddingBaseURL = process.env.EMBEDDING_BASE_URL?.trim();
  if (embeddingKey && embeddingBaseURL) return { apiKey: embeddingKey, baseURL: embeddingBaseURL };
  return null;
}

// 健康搭子切换的模型都在同一个 OpenAI 兼容聚合通道上；未单独配置 ALT_CHAT_* 时复用 EMBEDDING_*。
export function isChatModelConfigured(modelId: ChatModelId) {
  return Boolean(findChatModel(modelId)) && Boolean(getAltChatCredentials());
}

// Switcher models default to thinking output on the aggregator, which adds
// latency and eats into maxOutputTokens; disable it for chat responses.
const altChatFetch: typeof fetch = async (input, init) => {
  if (init?.body && typeof init.body === "string") {
    try {
      const body = JSON.parse(init.body);
      if (body && typeof body === "object" && body.enable_thinking === undefined) {
        init = { ...init, body: JSON.stringify({ ...body, enable_thinking: false }) };
      }
    } catch {
      // Non-JSON request bodies are passed through unchanged.
    }
  }
  return fetch(input, init);
};

export function getChatModel(modelId: ChatModelId) {
  if (!findChatModel(modelId)) throw new Error(`Unsupported chat model: ${modelId}`);
  const credentials = getAltChatCredentials();
  if (!credentials) throw new Error("ALT_CHAT_API_KEY / ALT_CHAT_BASE_URL is not configured.");
  return createOpenAI({ ...credentials, fetch: altChatFetch })(modelId);
}

export function getPlanModel() {
  return getPlanProvider()(getPlanModelName());
}

// Vision can use its own provider so it can be swapped independently of the
// chat model. Falls back to the chat provider when no dedicated config exists.
export function getVisionProvider() {
  const apiKey = process.env.VISION_API_KEY?.trim();
  const baseURL = process.env.VISION_BASE_URL?.trim();
  if (apiKey && baseURL) return createOpenAI({ apiKey, baseURL });
  return getProvider();
}

export function getVisionModel() {
  return getVisionProvider()(process.env.VISION_MODEL || process.env.OPENAI_MODEL || "gpt-4.1-mini");
}

// Meal recognition has its own model knobs so it can use a low-latency model
// without changing the general assistant/plan models. With
// MEAL_DISABLE_THINKING=true we also turn off reasoning tokens for providers
// that support enable_thinking, which is the main latency difference here.
const mealFetch: typeof fetch = async (input, init) => {
  if (process.env.MEAL_DISABLE_THINKING === "true" && init?.body && typeof init.body === "string") {
    try {
      const body = JSON.parse(init.body);
      if (body && typeof body === "object" && Array.isArray(body.messages) && body.enable_thinking === undefined) {
        init = { ...init, body: JSON.stringify({ ...body, enable_thinking: false }) };
      }
    } catch {
      // Non-JSON request bodies are passed through unchanged.
    }
  }
  return fetch(input, init);
};

function getMealProvider() {
  const apiKey = process.env.MEAL_ANALYSIS_API_KEY?.trim() || process.env.VISION_API_KEY?.trim() || process.env.OPENAI_API_KEY;
  const baseURL = process.env.MEAL_ANALYSIS_BASE_URL?.trim() || process.env.VISION_BASE_URL?.trim() || process.env.OPENAI_BASE_URL?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured.");
  return createOpenAI({ apiKey, ...(baseURL ? { baseURL } : {}), fetch: mealFetch });
}

export function getMealVisionModel() {
  return getMealProvider()(process.env.MEAL_VISION_MODEL || process.env.VISION_MODEL || process.env.OPENAI_MODEL || "gpt-4.1-mini");
}

export function getMealAnalysisModel() {
  const name = process.env.MEAL_ANALYSIS_MODEL?.trim();
  if (name) return getMealProvider()(name);
  return getModel();
}

export function isVisionConfigured() {
  return Boolean(process.env.VISION_API_KEY ? process.env.VISION_API_KEY : process.env.OPENAI_API_KEY);
}

export function isEmbeddingConfigured() {
  return Boolean(process.env.EMBEDDING_API_KEY && process.env.EMBEDDING_BASE_URL);
}

// Chat provider (e.g. DeepSeek) may not expose embeddings, so embeddings use
// their own credentials/base URL and never fall back to the chat provider.
export function getEmbeddingModel() {
  const apiKey = process.env.EMBEDDING_API_KEY;
  const baseURL = process.env.EMBEDDING_BASE_URL?.trim();
  if (!apiKey || !baseURL) throw new Error("EMBEDDING_API_KEY / EMBEDDING_BASE_URL is not configured.");
  return createOpenAI({ apiKey, baseURL }).embedding(process.env.EMBEDDING_MODEL || "text-embedding-3-small");
}
