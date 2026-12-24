import type { Prisma } from "@prisma/client";
import type { SimulatedMetrics } from "./agent-simulator";
import { chinaDateKey } from "./demo-data";
import type { Identity } from "./identity";
import { summarizeMeals, type PlanMealRecord, type PlanMealType } from "./plan-context";
import { getPrisma } from "./prisma";
import { loadProfile } from "./profile-store";
import { buildSpaceTargets, type SpaceTargets } from "./space";
import { isWorkoutComplete, type WorkoutRecord } from "./workout";
import { listWorkoutRecords } from "./workout-store";

export type AdjustmentVerdict = "achieved" | "partial" | "not_met" | "insufficient";

export type ReflectionPatch = { minutes?: string; days?: string; budget?: string; diet?: string };

export type ReflectionActual = {
  completedSessions: number;
  partialSessions: number;
  records: number;
  recordedDays: number;
  completeMealDays: number;
  avgProteinPerCompleteDay: number | null;
};

export type ReflectionInput = {
  observationDays: number;
  patch?: ReflectionPatch | null;
  projected: { metrics: Pick<SimulatedMetrics, "plannedSessions" | "weeklyMinutes"> } | null;
  baseline: { metrics: Pick<SimulatedMetrics, "plannedSessions" | "weeklyMinutes"> | null } | null;
  actual: ReflectionActual;
  proteinLow?: number | null;
};

export type ReflectionOutcome = {
  verdict: AdjustmentVerdict;
  summary: string;
  planned: { sessions: number; weeklyMinutes: number | null; expectedSessions: number };
  actual: ReflectionActual;
  note: string;
};

const DAY_MS = 86400000;

export function expectedSessionsFor(weeklyPlanned: number, observationDays: number) {
  if (weeklyPlanned <= 0) return 0;
  return Math.max(1, Math.round(weeklyPlanned * Math.max(1, observationDays) / 7));
}

export function summarizeAdjustmentOutcome(input: ReflectionInput): ReflectionOutcome {
  const observationDays = Math.max(1, Math.round(input.observationDays || 7));
  const weeklyPlanned = input.projected?.metrics.plannedSessions ?? input.baseline?.metrics?.plannedSessions ?? 0;
  const plannedMinutes = input.projected?.metrics.weeklyMinutes ?? input.baseline?.metrics?.weeklyMinutes ?? null;
  const expectedSessions = expectedSessionsFor(weeklyPlanned, observationDays);
  const actual = input.actual;
  const patch = input.patch ?? {};
  const hasPatch = Object.keys(patch).length > 0;
  const trainingRelevant = patch.minutes !== undefined || patch.days !== undefined || !hasPatch
    || (patch.budget === undefined && patch.diet === undefined);
  const dietRelevant = patch.budget !== undefined || patch.diet !== undefined;
  const planned = { sessions: weeklyPlanned, weeklyMinutes: plannedMinutes, expectedSessions };
  const note = "只反映观察期内的记录事实，不等于健康效果改善；降低目标本身不算改善，未记录也不等于没做。系统没有记录实际花费，无法验证预算是否真的省下来了。";

  let verdict: AdjustmentVerdict = "insufficient";
  const parts: string[] = [];

  if (trainingRelevant) {
    if (actual.records === 0) {
      verdict = "insufficient";
      parts.push(`观察期 ${observationDays} 天内没有训练打卡记录，无法判断调整是否改善了执行（原计划每周 ${weeklyPlanned} 次，折算应完成约 ${expectedSessions} 次）。`);
    } else {
      const progress = `观察期 ${observationDays} 天内完整完成 ${actual.completedSessions}/${expectedSessions} 次`
        + (actual.partialSessions ? `，部分完成 ${actual.partialSessions} 次` : "");
      if (expectedSessions > 0 && actual.completedSessions >= expectedSessions) {
        verdict = "achieved";
        parts.push(`${progress}，达到按观察期折算的计划次数。`);
      } else if (actual.completedSessions > 0) {
        verdict = "partial";
        parts.push(`${progress}。`);
      } else {
        verdict = "not_met";
        parts.push(`${progress}，观察期内没有完整完成记录；可以进一步确认原因。`);
      }
    }
  }

  if (dietRelevant) {
    if (actual.completeMealDays < 2) {
      if (!trainingRelevant) verdict = "insufficient";
      parts.push("餐食记录较完整天数不足 2 天，暂不评价饮食执行。");
    } else {
      const proteinLow = input.proteinLow ?? null;
      const proteinText = actual.avgProteinPerCompleteDay !== null
        ? `已记录蛋白质日均约 ${actual.avgProteinPerCompleteDay} g${proteinLow !== null ? `（参考下限 ${proteinLow} g）` : ""}` : "";
      parts.push(`观察期内餐食记录较完整 ${actual.completeMealDays} 天${proteinText ? "，" + proteinText : ""}。`);
      if (patch.budget !== undefined) parts.push("系统没有记录实际支出，无法验证预算目标是否达成。");
      if (!trainingRelevant) {
        if (proteinLow !== null && actual.avgProteinPerCompleteDay !== null) {
          verdict = actual.avgProteinPerCompleteDay >= proteinLow ? "achieved" : "partial";
        } else {
          verdict = actual.completeMealDays >= Math.ceil(observationDays / 2) ? "achieved" : "partial";
        }
      }
    }
  }

  if (!parts.length) parts.push("没有可评估的维度。");
  return { verdict, summary: parts.join(""), planned, actual, note };
}

function workoutActual(records: WorkoutRecord[]) {
  let completedSessions = 0, partialSessions = 0;
  const days = new Set<string>();
  for (const record of records) {
    const any = record.steps.some(Boolean);
    const done = record.completedAt !== null || isWorkoutComplete(record.steps);
    if (done) completedSessions++;
    else if (any) partialSessions++;
    if (any || done) days.add(record.dateKey);
  }
  return { completedSessions, partialSessions, records: records.length, recordedDays: days.size };
}

async function loadMealRecordsBetween(identity: Identity, start: Date, end: Date): Promise<PlanMealRecord[]> {
  if (identity.kind !== "user") return [];
  const rows = await getPrisma().mealRecord.findMany({
    where: { profileId: identity.profileId, status: "CONFIRMED", eatenAt: { gte: start, lte: end } },
    select: { title: true, mealType: true, eatenAt: true, estimatedKcal: true, proteinG: true, carbsG: true, fatG: true },
    orderBy: { eatenAt: "desc" },
    take: 200,
  });
  return rows.map(row => ({
    title: row.title, mealType: row.mealType as PlanMealType, eatenAt: row.eatenAt,
    kcal: row.estimatedKcal, proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG,
  }));
}

export type EvaluatedReflection = {
  id: string;
  proposalId: string;
  status: string;
  verdict: AdjustmentVerdict | null;
  summary: string | null;
  dueAt: string;
  observationDays: number;
  evaluatedAt: string | null;
};

export async function evaluateDueAdjustments(identity: Identity, now = new Date()): Promise<EvaluatedReflection[]> {
  if (identity.kind !== "user") return [];
  try {
    const prisma = getPrisma();
    const due = await prisma.agentEvaluation.findMany({
      where: { profileId: identity.profileId, status: "pending", dueAt: { lte: now } },
      orderBy: { dueAt: "asc" },
      take: 5,
      include: { proposal: { select: { projected: true, patch: true, reason: true, decidedAt: true } } },
    });
    if (!due.length) return [];
    const profile = await loadProfile(identity).catch(() => null);
    const targets: SpaceTargets | null = profile ? buildSpaceTargets(profile).targets : null;
    const results: EvaluatedReflection[] = [];

    for (const row of due) {
      const startedAt = row.proposal?.decidedAt ?? row.createdAt;
      const windowEnd = new Date(Math.min(now.getTime(), startedAt.getTime() + row.observationDays * DAY_MS));
      const fromKey = chinaDateKey(startedAt);
      const toKey = chinaDateKey(windowEnd);
      const workouts = await listWorkoutRecords(identity, fromKey, toKey).catch(() => []);
      const meals = await loadMealRecordsBetween(identity, startedAt, windowEnd).catch(() => []);
      const summary = summarizeMeals(meals, targets, row.observationDays);
      const actual: ReflectionActual = {
        ...workoutActual(workouts),
        completeMealDays: summary.completeDayCount,
        avgProteinPerCompleteDay: summary.avgProteinPerCompleteDay,
      };
      const outcome = summarizeAdjustmentOutcome({
        observationDays: row.observationDays,
        patch: (row.proposal?.patch ?? null) as ReflectionPatch | null,
        projected: (row.proposal?.projected ?? null) as ReflectionInput["projected"],
        baseline: (row.baseline ?? null) as ReflectionInput["baseline"],
        actual,
        proteinLow: targets?.proteinLow ?? null,
      });
      const updated = await prisma.agentEvaluation.update({
        where: { id: row.id },
        data: {
          status: "evaluated",
          verdict: outcome.verdict,
          summary: outcome.summary.slice(0, 500),
          result: outcome as unknown as Prisma.InputJsonValue,
          evaluatedAt: now,
        },
      });
      results.push({
        id: updated.id, proposalId: updated.proposalId, status: updated.status,
        verdict: updated.verdict as AdjustmentVerdict | null, summary: updated.summary,
        dueAt: updated.dueAt.toISOString(), observationDays: updated.observationDays,
        evaluatedAt: updated.evaluatedAt ? updated.evaluatedAt.toISOString() : null,
      });
    }
    return results;
  } catch (error) {
    console.error("AGENT REFLECTION ERROR", error);
    return [];
  }
}

export type AgentEvaluationDTO = {
  id: string;
  proposalId: string;
  status: string;
  observationDays: number;
  dueAt: string;
  evaluatedAt: string | null;
  verdict: string | null;
  summary: string | null;
  result: unknown;
  proposal: { patch: unknown; reason: string; targetGoal: string | null; appliedVersion: number | null } | null;
};

export async function listAgentEvaluations(identity: Identity): Promise<AgentEvaluationDTO[]> {
  if (identity.kind !== "user") return [];
  try {
    const rows = await getPrisma().agentEvaluation.findMany({
      where: { profileId: identity.profileId },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { proposal: { select: { patch: true, reason: true, targetGoal: true, appliedVersion: true } } },
    });
    return rows.map(row => ({
      id: row.id, proposalId: row.proposalId, status: row.status, observationDays: row.observationDays,
      dueAt: row.dueAt.toISOString(), evaluatedAt: row.evaluatedAt ? row.evaluatedAt.toISOString() : null,
      verdict: row.verdict, summary: row.summary, result: row.result,
      proposal: row.proposal ? {
        patch: row.proposal.patch, reason: row.proposal.reason,
        targetGoal: row.proposal.targetGoal, appliedVersion: row.proposal.appliedVersion,
      } : null,
    }));
  } catch {
    return [];
  }
}
