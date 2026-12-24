import { tool } from "ai";
import { z } from "zod";
import { analyzePlanAdherence } from "./agent-adherence";
import { AgentProposalError, listAgentProposals, proposePlanUpdate } from "./agent-proposal";
import {
  runSimulationAttempts, simulatePlanChange, validatePlanConstraints,
  type AdjustmentPatch, type SimulationBatchResult,
} from "./agent-simulator";
import { AGENT_WORKOUT_WINDOW_DAYS, loadAgentState, shiftDateKey } from "./agent-state";
import { chinaDateKey } from "./demo-data";
import type { Identity } from "./identity";
import { loadProfile } from "./profile-read";
import { getPlanState } from "./plan-store";
import { getPrisma } from "./prisma";
import { pricesFor } from "./retail-crawler";
import type { SpaceDays, SpaceMinutes, SpaceProfile } from "./space";
import { listWorkoutRecords } from "./workout-store";

const patchSchema = z.object({
  minutes: z.enum(["15", "25", "40"]).optional(),
  days: z.enum(["2", "3", "4", "5"]).optional(),
  budget: z.string().trim().max(8).optional(),
  diet: z.enum(["balanced", "takeout", "protein", "vegetarian", "light"]).optional(),
}).strict();

async function contextFor(identity: Identity) {
  const [profile, state] = await Promise.all([
    loadProfile(identity).catch(() => null),
    getPlanState(identity).catch(() => null),
  ]);
  const city = profile?.city.trim();
  const market = city ? await pricesFor(city).catch(() => null) : null;
  return { profile, activePlan: state?.activePlan ?? null, market, city: city || null };
}

function deriveDefaultPatches(profile: SpaceProfile): AdjustmentPatch[] {
  const patches: AdjustmentPatch[] = [];
  const days = Number(profile.days);
  const lessDays = Number.isFinite(days) && days > 2 ? String(days - 1) as SpaceDays : null;
  const lessMinutes = profile.minutes === "40" ? "25" : profile.minutes === "25" ? "15" : null;
  if (lessDays) patches.push({ days: lessDays });
  if (lessMinutes) patches.push({ minutes: lessMinutes as SpaceMinutes });
  if (lessDays && lessMinutes) patches.push({ days: lessDays, minutes: lessMinutes as SpaceMinutes });
  return patches.slice(0, 3);
}

export function createAgentOpsTools(identity: Identity) {
  return {
    getUserState: tool({
      description: "读取用户综合健康状态快照：资料与目标、已启用计划、当前待确认建议（pendingProposal，没有则为 null）、近 7 天餐食汇总、训练打卡、体重变化、行为信号、当地价格元信息。只读。",
      inputSchema: z.object({}),
      execute: async () => {
        const [state, pending] = await Promise.all([
          loadAgentState(identity),
          listAgentProposals(identity, { status: "pending" }).catch(() => []),
        ]);
        const proposal = pending.find(item => item.status === "pending") ?? null;
        return {
          ...state,
          pendingProposal: proposal ? {
            id: proposal.id,
            status: proposal.status,
            patch: proposal.patch,
            reason: proposal.reason,
            targetGoal: proposal.targetGoal,
            basePlanVersion: proposal.basePlanVersion,
            createdAt: proposal.createdAt,
            expiresAt: proposal.expiresAt,
          } : null,
        };
      },
    }),
    analyzePlanAdherence: tool({
      description: "基于已确认记录分析计划执行情况，返回带 evidence 与 confidence（confirmed=已证实 / needs_confirmation=待确认）的问题列表。未记录餐食不等于没吃，未打卡不等于没运动。",
      inputSchema: z.object({}),
      execute: async () => analyzePlanAdherence(await loadAgentState(identity)),
    }),
    detectBehaviorPatterns: tool({
      description: "识别重复行为信号：多次主动换掉的食材、食堂选择次数、训练时长可能偏长的信号。这些只是信号，不等于已确认的偏好。",
      inputSchema: z.object({}),
      execute: async () => {
        const snapshot = await loadAgentState(identity);
        return {
          replacedFoods: snapshot.behavior.replacedFoods,
          campusChoices: snapshot.behavior.campusChoices,
          shorterTrainingHint: snapshot.behavior.shorterTrainingHint,
          workouts: {
            plannedSessions: snapshot.workouts.plannedSessions,
            completedSessions: snapshot.workouts.completedSessions,
            partialSessions: snapshot.workouts.partialSessions,
            records: snapshot.workouts.records,
          },
          note: "这些是行为信号，不等于已确认的偏好；修改长期偏好需要用户确认。",
        };
      },
    }),
    getWorkoutHistory: tool({
      description: `获取近 ${AGENT_WORKOUT_WINDOW_DAYS}–30 天的训练打卡记录（日期、项目、分钟数、步骤完成情况）。没有记录不代表没有运动。`,
      inputSchema: z.object({ days: z.number().int().min(7).max(30).optional().describe("回看天数，默认 7") }),
      execute: async ({ days }) => {
        const span = days ?? AGENT_WORKOUT_WINDOW_DAYS;
        const toKey = chinaDateKey();
        const fromKey = shiftDateKey(toKey, -(span - 1));
        const records = await listWorkoutRecords(identity, fromKey, toKey).catch(() => []);
        return {
          windowDays: span, fromKey, toKey,
          records: records.map(record => ({
            dateKey: record.dateKey, sessionKey: record.sessionKey, title: record.title,
            minutes: record.minutes, stepsDone: record.steps.filter(Boolean).length, stepsTotal: record.steps.length,
            completed: record.completedAt !== null || (record.steps.length > 0 && record.steps.every(Boolean)),
          })),
          note: "没有打卡记录不代表没有运动。",
        };
      },
    }),
    generateAdjustmentCandidates: tool({
      description: "按指定策略（最多 3 个）或按当前资料自动推导候选调整（减少训练天数/缩短训练时长），逐个模拟并返回通过/失败结果；最多 3 轮。",
      inputSchema: z.object({
        patches: z.array(patchSchema).min(1).max(3).optional().describe("可选：指定候选策略列表（最多 3 个）；不传则由当前资料自动推导"),
      }),
      execute: async ({ patches }) => {
        const { profile, activePlan, market } = await contextFor(identity);
        if (!profile) return { status: "NO_PROFILE", candidates: [], note: "请先保存个人资料。" };
        const list = patches?.length ? patches : deriveDefaultPatches(profile);
        if (!list.length) return { status: "NO_CANDIDATE", candidates: [], note: "当前资料没有可自动推导的调整候选，请明确给出策略。" };
        const batch: SimulationBatchResult = runSimulationAttempts(profile, list, { market, baselinePlan: activePlan, now: new Date() });
        return {
          status: batch.passed ? "OK" : "NONE_PASSED",
          evaluated: batch.evaluated,
          passedPatch: batch.passed?.patch ?? null,
          candidates: batch.attempts.map(attempt => ({
            attempt: attempt.attempt,
            patch: attempt.patch,
            status: attempt.result.status,
            failures: attempt.result.failures,
            warnings: attempt.result.warnings,
            metrics: attempt.result.metrics,
            diff: attempt.result.diff,
          })),
          note: batch.passed ? "已找到通过模拟校验的候选；仍需校验并向用户确认后才能应用。" : "最多 3 个候选都没有通过校验；请如实说明哪些条件无法同时满足。",
        };
      },
    }),
    simulatePlanChanges: tool({
      description: "模拟一个调整策略（minutes/days/budget/diet）后的每日费用、营养与训练安排，并返回相对当前计划的差异；不会修改任何数据。",
      inputSchema: z.object({ patch: patchSchema }),
      execute: async ({ patch }) => {
        const { profile, activePlan, market } = await contextFor(identity);
        if (!profile) return { status: "NO_PROFILE", message: "请先保存个人资料。" };
        const result = simulatePlanChange(profile, patch as AdjustmentPatch, { market, baselinePlan: activePlan, now: new Date() });
        return {
          status: result.status, patch, failures: result.failures, warnings: result.warnings,
          metrics: result.metrics, diff: result.diff,
        };
      },
    }),
    validatePlanConstraints: tool({
      description: "校验硬性约束（忌口/过敏、预算、场景、价格完整性）。传入 patch 则模拟后校验该策略；不传则校验当前已启用计划。不会放宽任何安全约束。",
      inputSchema: z.object({ patch: patchSchema.optional().describe("候选策略；不传则校验当前已启用计划") }),
      execute: async ({ patch }) => {
        const { profile, activePlan, market } = await contextFor(identity);
        if (!profile) return { status: "NO_PROFILE", failures: [] };
        if (patch) {
          const result = simulatePlanChange(profile, patch as AdjustmentPatch, { market, baselinePlan: activePlan, now: new Date() });
          return { status: result.status === "passed" ? "VALID" : "INVALID", failures: result.failures, warnings: result.warnings };
        }
        if (!activePlan) return { status: "NO_PLAN", failures: [] };
        const failures = validatePlanConstraints(activePlan, profile);
        return { status: failures.length ? "INVALID" : "VALID", failures };
      },
    }),
    evaluatePreviousAdjustment: tool({
      description: "读取上一条已确认调整的记录（原因、前后计划、观察周期、是否到期、已保存的评估结果）。未到期时不给效果结论。",
      inputSchema: z.object({}),
      execute: async () => {
        if (identity.kind !== "user") return { status: "DEMO_UNSUPPORTED", note: "演示模式没有已保存的调整记录。" };
        try {
          const rows = await getPrisma().agentEvaluation.findMany({
            where: { profileId: identity.profileId },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: { proposal: { select: { patch: true, reason: true, targetGoal: true, appliedVersion: true, decidedAt: true } } },
          });
          if (!rows.length) return { status: "NONE", note: "还没有已确认的调整记录。" };
          const row = rows[0];
          return {
            status: row.status,
            evaluationId: row.id,
            observationDays: row.observationDays,
            dueAt: row.dueAt.toISOString(),
            due: row.dueAt.getTime() <= Date.now(),
            proposal: row.proposal ? {
              patch: row.proposal.patch, reason: row.proposal.reason, targetGoal: row.proposal.targetGoal,
              appliedVersion: row.proposal.appliedVersion,
            } : null,
            baseline: row.baseline,
            result: row.result,
            verdict: row.verdict,
            summary: row.summary,
            note: row.status === "pending" ? "观察期尚未结束或尚未评估，不对效果下结论。" : "已保存的评估结果，不代表医疗效果。",
          };
        } catch {
          return { status: "UNAVAILABLE", note: "暂时无法读取历史调整记录。" };
        }
      },
    }),
    proposePlanUpdate: tool({
      description: "创建一条待用户确认的计划调整建议（pending）。不会直接修改或启用计划；必须先用 simulatePlanChanges 通过校验，且用户确认后才会生效。不要声称已修改计划。",
      inputSchema: z.object({
        patch: patchSchema,
        reason: z.string().trim().min(1).max(500).describe("调整原因（引用用户明确表达或记录证据）"),
        rationale: z.string().trim().max(1000).optional().describe("给用户看的简短依据"),
        targetGoal: z.string().trim().max(200).optional().describe("这次调整想改善什么，如「提高计划可执行性」"),
        observationDays: z.number().int().min(1).max(30).optional().describe("确认后观察天数，默认 7"),
      }),
      execute: async (input) => {
        try {
          const proposal = await proposePlanUpdate(identity, input);
          return {
            status: "PENDING",
            proposalId: proposal.id,
            proposal,
            note: "已创建待确认建议；需要用户在计划页确认后才会生效，不要声称已修改计划。",
          };
        } catch (error) {
          if (error instanceof AgentProposalError) {
            return { status: "REJECTED", error: error.code, message: error.message, failures: error.failures };
          }
          throw error;
        }
      },
    }),
  };
}
