import type { AgentStateSnapshot } from "./agent-state";

export type AdherenceIssueCode =
  | "no_profile"
  | "no_plan"
  | "meal_logging_sparse"
  | "protein_below_reference"
  | "portion_above_reference"
  | "workout_logging_absent"
  | "workout_completion_low"
  | "shorter_training_hint"
  | "repeated_food_replacement";

export type AdherenceIssue = {
  code: AdherenceIssueCode;
  severity: "info" | "warn";
  confidence: "confirmed" | "needs_confirmation";
  title: string;
  evidence: string;
  suggestion: string;
  data?: Record<string, unknown>;
};

export type AdherenceAnalysis = {
  generatedAt: string;
  windowDays: number;
  issues: AdherenceIssue[];
  notes: string[];
};

export function analyzePlanAdherence(snapshot: AgentStateSnapshot): AdherenceAnalysis {
  const issues: AdherenceIssue[] = [];
  const summary = snapshot.meals.summary;
  const days = snapshot.meals.windowDays;
  const notes = [
    ...snapshot.notes,
    "问题分为「已证实」与「待确认」：只有明确记录支持的才标为已证实；未记录餐食、未打卡训练不计为负面事实。",
  ];

  if (!snapshot.profile.hasProfile) {
    issues.push({
      code: "no_profile", severity: "info", confidence: "confirmed",
      title: "尚未保存个人资料",
      evidence: "当前账户没有可用的健康资料快照。",
      suggestion: "先在我的空间保存资料，再做执行分析。",
    });
    return { generatedAt: snapshot.generatedAt, windowDays: days, issues, notes };
  }

  if (!snapshot.plan.hasActivePlan) {
    issues.push({
      code: "no_plan", severity: "info", confidence: "confirmed",
      title: "还没有已启用的计划",
      evidence: "当前没有 active 的饮食 / 训练计划，无法对照计划分析执行。",
      suggestion: "可以先在计划页生成并启用一版计划。",
    });
  }

  if (summary.recordCount === 0) {
    issues.push({
      code: "meal_logging_sparse", severity: "info", confidence: "confirmed",
      title: `近 ${days} 天没有已确认的餐食记录`,
      evidence: `近 ${days} 天没有已确认的餐食记录；未记录不等于没吃。`,
      suggestion: "可以从记录一餐开始，再评估饮食执行。",
    });
  } else if (summary.completeDayCount < 2) {
    issues.push({
      code: "meal_logging_sparse", severity: "info", confidence: "confirmed",
      title: "餐食记录还不够完整",
      evidence: `近 ${days} 天有 ${summary.recordCount} 餐记录，但「当日至少 2 餐且营养字段齐全」的天数只有 ${summary.completeDayCount} 天，少于 2 天，暂不评价营养执行。`,
      suggestion: "连续记录几天完整餐食后再看营养执行更可靠。",
    });
  } else {
    for (const signal of summary.signals) {
      if (signal.type === "protein_focus") {
        issues.push({
          code: "protein_below_reference", severity: "warn", confidence: "needs_confirmation",
          title: "已记录蛋白质可能低于参考",
          evidence: `${signal.evidence}（仅按记录较完整日计算；未记录的餐食没有计入。）`,
          suggestion: "可以先确认记录是否齐全，再比较蛋白质更多的餐食组合。",
          data: { avgProteinPerCompleteDay: summary.avgProteinPerCompleteDay, proteinLow: snapshot.targets?.proteinLow ?? null },
        });
      }
      if (signal.type === "portion_focus") {
        issues.push({
          code: "portion_above_reference", severity: "warn", confidence: "needs_confirmation",
          title: "已记录热量可能高于参考",
          evidence: `${signal.evidence}（仅按记录较完整日计算；未记录的餐食没有计入。）`,
          suggestion: "可以先确认记录是否齐全，再看份量与加餐。",
          data: { avgKcalPerCompleteDay: summary.avgKcalPerCompleteDay, calorieHigh: snapshot.targets?.calorieHigh ?? null },
        });
      }
    }
  }

  const workouts = snapshot.workouts;
  if (snapshot.plan.hasActivePlan && workouts.plannedSessions > 0) {
    if (workouts.records === 0) {
      issues.push({
        code: "workout_logging_absent", severity: "info", confidence: "needs_confirmation",
        title: `近 ${workouts.windowDays} 天没有训练打卡记录`,
        evidence: `计划每周 ${workouts.plannedSessions} 次；近 ${workouts.windowDays} 天没有训练步骤打卡。未打卡不等于没运动。`,
        suggestion: "需要先确认这周是否训练过，是时间不够还是难度、时长不合适。",
        data: { plannedSessions: workouts.plannedSessions },
      });
    } else if (workouts.completedSessions < workouts.plannedSessions * 0.5) {
      issues.push({
        code: "workout_completion_low", severity: "warn", confidence: "needs_confirmation",
        title: "已记录的训练完成率偏低",
        evidence: `近 ${workouts.windowDays} 天计划每周 ${workouts.plannedSessions} 次，记录到完整完成 ${workouts.completedSessions} 次、部分完成 ${workouts.partialSessions} 次；未打卡的天数没有算作「没运动」。`,
        suggestion: "可以先确认是时间不够还是时长、难度不合适，再考虑调整训练天数或每次分钟数。",
        data: {
          plannedSessions: workouts.plannedSessions,
          completedSessions: workouts.completedSessions,
          partialSessions: workouts.partialSessions,
        },
      });
    }
  }

  if (snapshot.behavior.shorterTrainingHint) {
    const hint = snapshot.behavior.shorterTrainingHint;
    issues.push({
      code: "shorter_training_hint", severity: "info", confidence: "needs_confirmation",
      title: "可能更短的训练时长更合适",
      evidence: `有 ${hint.days} 天出现「计划 ${hint.from} 分钟、只完成部分步骤」的打卡记录。`,
      suggestion: `可以询问是否愿意尝试 ${hint.to} 分钟版本（需要你确认后才会调整）。`,
      data: hint,
    });
  }

  for (const replaced of snapshot.behavior.replacedFoods) {
    issues.push({
      code: "repeated_food_replacement", severity: "info", confidence: "confirmed",
      title: `你多次主动换掉「${replaced.food}」`,
      evidence: `最近几次计划修改中，你主动换掉「${replaced.food}」共 ${replaced.count} 次。`,
      suggestion: "可以确认是否把它加入长期偏好（需要你确认后再保存）。",
      data: { food: replaced.food, count: replaced.count },
    });
  }

  return { generatedAt: snapshot.generatedAt, windowDays: days, issues, notes };
}
