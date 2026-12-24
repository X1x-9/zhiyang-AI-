export const ASSISTANT_META_MARKER = "\u0000ZY-META\u0000";
export const ASSISTANT_TOOL_MARKER = "\u0000ZY-TOOL\u0000";
export const ASSISTANT_ERROR_MARKER = "\u0000ZY-ERR\u0000";

export type AssistantSource = {
  index: number;
  title: string;
  section?: string;
  source: string;
  url: string;
  excerpt: string;
  similarity: number;
  cited: boolean;
};

export type AssistantTraceTool = {
  name: string;
  label: string;
  status: "ok" | "warn";
  summary: string;
};

export type AssistantTraceStep = {
  step: number;
  latencyMs: number | null;
  tools: AssistantTraceTool[];
};

export type AssistantTrace = {
  steps: AssistantTraceStep[];
  durationMs: number;
  toolsSource: "mcp" | "local";
  model: string;
  finishReason: string | null;
};

export type AssistantMeta = {
  version: 1;
  sources: AssistantSource[];
  trace: AssistantTrace;
};

export type AssistantToolEvent = {
  id: string;
  name: string;
  label: string;
  phase: "start" | "done";
  status?: "ok" | "warn";
  summary?: string;
};

export type AssistantFailureKind = "network" | "rate_limit" | "unauthorized" | "unavailable" | "invalid" | "unknown";

export type AssistantFailure = {
  kind: AssistantFailureKind;
  retryable: boolean;
  retryAfter?: number;
};

export function sourceLabel(source: string) {
  return source.replace(/\s*·?\s*https?:\/\/\S+/g, "").trim();
}

const FRAME_MARKERS = [ASSISTANT_TOOL_MARKER, ASSISTANT_ERROR_MARKER, ASSISTANT_META_MARKER];
const LONGEST_MARKER = Math.max(...FRAME_MARKERS.map((marker) => marker.length));

function parseFrame<T>(payload: string): T | null {
  try {
    return JSON.parse(payload) as T;
  } catch {
    return null;
  }
}

export function drainAssistantStream(raw: string): {
  text: string;
  tools: AssistantToolEvent[];
  failure: AssistantFailure | null;
  meta: AssistantMeta | null;
} {
  const tools: AssistantToolEvent[] = [];
  let text = "";
  let failure: AssistantFailure | null = null;
  let meta: AssistantMeta | null = null;
  let cursor = 0;
  while (cursor < raw.length) {
    const at = raw.indexOf("\u0000", cursor);
    if (at === -1) {
      text += raw.slice(cursor);
      break;
    }
    text += raw.slice(cursor, at);
    const tail = raw.slice(at);
    // 半截标记或半截控制帧留给下一批数据，避免把 JSON 当正文显示
    if (tail.length < LONGEST_MARKER && FRAME_MARKERS.some((marker) => marker.startsWith(tail))) break;
    const marker = FRAME_MARKERS.find((item) => tail.startsWith(item));
    if (!marker) {
      text += "\u0000";
      cursor = at + 1;
      continue;
    }
    if (marker === ASSISTANT_META_MARKER) {
      const parsed = parseFrame<AssistantMeta>(tail.slice(marker.length));
      if (parsed?.version === 1 && Array.isArray(parsed.sources) && parsed.trace) meta = parsed;
      break;
    }
    const end = tail.indexOf("\u0000", marker.length);
    if (end === -1) break;
    const payload = tail.slice(marker.length, end);
    if (marker === ASSISTANT_TOOL_MARKER) {
      const event = parseFrame<AssistantToolEvent>(payload);
      if (event?.id) {
        const index = tools.findIndex((item) => item.id === event.id);
        if (index === -1) tools.push(event);
        else tools[index] = event;
      }
    } else {
      const parsed = parseFrame<AssistantFailure>(payload);
      if (parsed?.kind) failure = parsed;
    }
    cursor = at + end + 1;
  }
  return { text, tools, failure, meta };
}

export function failureFromResponse(response: Response, code: string | null): AssistantFailure {
  if (response.status === 401 || response.status === 403 || code === "AUTH_REQUIRED") return { kind: "unauthorized", retryable: false };
  if (response.status === 429 || code === "RATE_LIMITED") {
    const retryAfter = Number(response.headers.get("Retry-After"));
    return { kind: "rate_limit", retryable: true, ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfter: Math.ceil(retryAfter) } : {}) };
  }
  if (response.status === 400 || code === "INVALID_MESSAGES") return { kind: "invalid", retryable: false };
  if (response.status >= 500) return { kind: "unavailable", retryable: true };
  return { kind: "unknown", retryable: true };
}

export function failureMessage(failure: AssistantFailure, serverMessage = "") {
  switch (failure.kind) {
    case "unauthorized":
      return "AI 对话当前未对该环境开放。需要部署方配置模型服务与访问控制后才能使用。";
    case "rate_limit":
      return failure.retryAfter ? `提问有点频繁，请等 ${failure.retryAfter} 秒再试。` : "提问有点频繁，请稍等片刻再试。";
    case "network":
      return "网络没连上，检查网络后重试。";
    case "invalid":
      return serverMessage || "这条消息没能发出，请换个说法再试。";
    default:
      return serverMessage || "健康助手服务暂时不可用，请稍后重试。";
  }
}