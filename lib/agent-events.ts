import { analyzePlanAdherence, type AdherenceIssue } from "./agent-adherence";
import { loadAgentState, type AgentStateSnapshot } from "./agent-state";
import type { Identity } from "./identity";

export const AGENT_EVENT_TYPES = [
  "MEAL_CONFIRMED",
  "WORKOUT_UPDATED",
  "WEIGHT_UPDATED",
  "PRICE_CHANGED",
  "WEATHER_CHANGED",
  "PROFILE_UPDATED",
  "WEEK_COMPLETED",
  "USER_FEEDBACK",
] as const;

export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

export type AgentEventAssessment = {
  event: AgentEventType;
  checkedAt: string;
  triggered: boolean;
  reason: string;
  suggestion: string;
  issueCodes: string[];
  confidence: "confirmed" | "needs_confirmation";
};

function pickIssues(issues: AdherenceIssue[], codes: string[]) {
  return issues.filter(issue => codes.includes(issue.code));
}

export function assessAgentEvent(
  event: AgentEventType,
  snapshot: AgentStateSnapshot,
  issues?: AdherenceIssue[],
): AgentEventAssessment {
  const list = issues ?? analyzePlanAdherence(snapshot).issues;
  const base = { event, checkedAt: snapshot.generatedAt, issueCodes: [] as string[], confidence: "confirmed" as const };

  const fromWarnings = (): AgentEventAssessment | null => {
    const warnings = list.filter(issue => issue.severity === "warn");
    if (!warnings.length) return null;
    return {
      ...base,
      triggered: true,
      reason: warnings.slice(0, 2).map(issue => issue.title).join("；") + "。",
      suggestion: "可以先查看执行分析，再把调整策略交给模拟校验；任何调整都需要你确认。",
      issueCodes: warnings.map(issue => issue.code),
      confidence: "needs_confirmation",
    };
  };

  switch (event) {
    case "MEAL_CONFIRMED":
      if (snapshot.meals.summary.completeDayCount < 2) {
        return { ...base, triggered: false, reason: "餐食记录还不够完整（完整日不足 2 天），暂不评价营养执行。", suggestion: "继续记录 1–2 天完整餐食后再看。" };
      }
      return fromWarnings() ?? { ...base, triggered: false, reason: "已记录餐食暂未发现需要干预的偏差。", suggestion: "保持记录即可。" };
    case "WORKOUT_UPDATED": {
      const specific = pickIssues(list, ["workout_completion_low", "shorter_training_hint"]);
      if (specific.length) {
        return {
          ...base,
          triggered: true,
          reason: specific.map(issue => issue.title).join("；") + "。",
          suggestion: "可以确认是时间不够还是时长、难度不合适，再考虑调整训练天数或每次分钟数。",
          issueCodes: specific.map(issue => issue.code),
          confidence: "needs_confirmation",
        };
      }
      if (snapshot.workouts.records === 0) {
        return { ...base, triggered: false, reason: "没有训练打卡记录；未打卡不等于没运动，暂不干预。", suggestion: "需要时向用户确认训练情况。" };
      }
      return { ...base, triggered: false, reason: "已记录的训练执行没有明显问题。", suggestion: "保持当前节奏。" };
    }
    case "WEIGHT_UPDATED":
      return {
        ...base,
        triggered: true,
        reason: snapshot.weights.latest ? `体重已更新为 ${snapshot.weights.latest.kg} kg（${snapshot.weights.latest.dateKey}）。` : "体重记录已更新。",
        suggestion: "可以重新核对营养目标是否需要重新计算（需要你确认后才会生成新计划）。",
      };
    case "PRICE_CHANGED":
      return {
        ...base,
        triggered: true,
        reason: snapshot.price ? `当地价格快照更新为 ${snapshot.price.area} · ${snapshot.price.date}。` : "价格数据有更新。",
        suggestion: "可以核对当前预算是否仍然可行；费用是公示参考价，不是实时售价。",
      };
    case "WEATHER_CHANGED":
      return { ...base, triggered: false, reason: "天气事件需要结合实时预报判断，本次事件未携带预报数据。", suggestion: "天气相关调整请用天气工具核对实时预报。" };
    case "PROFILE_UPDATED":
      return {
        ...base,
        triggered: true,
        reason: `个人资料已更新${snapshot.profile.hasProfile ? "" : "（尚未保存资料）"}。`,
        suggestion: "现有计划可能不再匹配资料，可以重新生成或先评估执行情况。",
      };
    case "WEEK_COMPLETED":
      return {
        ...base,
        triggered: true,
        reason: "本周已结束，可以生成周复盘与下一周调整建议。",
        suggestion: "先看本周记录与依从性分析，再决定是否提出待确认调整。",
      };
    case "USER_FEEDBACK":
      return {
        ...base,
        triggered: true,
        reason: "收到用户反馈，可以结合状态快照与依从性分析处理。",
        suggestion: "只依据记录与工具返回结果回应；任何计划调整先模拟校验并让用户确认。",
      };
    default:
      return { ...base, triggered: false, reason: "未知事件类型。", suggestion: "忽略。" };
  }
}

export async function runAgentEventCheck(identity: Identity, event: AgentEventType, now = new Date()): Promise<AgentEventAssessment> {
  const snapshot = await loadAgentState(identity, now);
  return assessAgentEvent(event, snapshot);
}

export function fireAgentEvent(identity: Identity, event: AgentEventType): void {
  void runAgentEventCheck(identity, event).catch(() => null);
}
