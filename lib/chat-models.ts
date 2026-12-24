export const CHAT_MODELS = [
  {
    id: "deepseek-v4.1-flash-1214",
    label: "DeepSeek V4.1 Flash",
    short: "V4.1 Flash",
    tag: "默认",
    summary: "日常问答，响应更快",
  },
  {
    id: "deepseek-v4-pro-0813",
    label: "DeepSeek V4 Pro",
    short: "V4 Pro",
    tag: "进阶",
    summary: "复杂问题更稳，回答稍慢",
  },
  {
    id: "qwen4-max",
    label: "Qwen 4 Max",
    short: "Qwen 4 Max",
    tag: "新旗舰",
    summary: "新一代旗舰，复杂任务更稳",
  },
  {
    id: "qwen3.8-max",
    label: "Qwen 3.8 Max",
    short: "Qwen 3.8 Max",
    tag: "旗舰",
    summary: "通义旗舰，复杂问题更稳",
  },
  {
    id: "qwen3.8-flash",
    label: "Qwen 3.8 Flash",
    short: "Qwen 3.8 Flash",
    tag: "轻快",
    summary: "轻量快速，适合简短提问",
  },
] as const;

export type ChatModelOption = (typeof CHAT_MODELS)[number];
export type ChatModelId = ChatModelOption["id"];

export const DEFAULT_CHAT_MODEL_ID: ChatModelId = CHAT_MODELS[0].id;

const CHAT_MODEL_IDS = new Set<string>(CHAT_MODELS.map((model) => model.id));

export function isChatModelId(value: unknown): value is ChatModelId {
  return typeof value === "string" && CHAT_MODEL_IDS.has(value);
}

export function findChatModel(id: string | null | undefined): ChatModelOption | undefined {
  return CHAT_MODELS.find((model) => model.id === id);
}
