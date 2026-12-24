import type { Prisma } from "@prisma/client";
import { loadAgentState } from "./agent-state";
import {
  applyProfilePatch, baselineMetricsFor, metricsFromPlan, proposalDirective, simulatePlanChange,
  type AdjustmentPatch, type SimulationDiff, type SimulationFailure, type SimulatedMetrics,
} from "./agent-simulator";
import type { Identity } from "./identity";
import { recordConfirmedStrategyMemory } from "./agent-memory";
import { budgetOf } from "./meal-planner";
import type { PlanDocument } from "./plan-engine";
import { activatePlanVersion, generatePlanVersion, getPlanState, PlanRevisionError } from "./plan-store";
import { getPrisma } from "./prisma";
import { loadProfile, saveProfile } from "./profile-store";
import { pricesFor } from "./retail-crawler";
import type { SpaceProfile } from "./space";

export const PROPOSAL_TTL_DAYS = 7;
export const DEFAULT_OBSERVATION_DAYS = 7;

export type ProposalStatus = "pending" | "confirmed" | "rejected" | "expired";

export type ProposalBaseline = {
  planVersion: number | null;
  capturedAt: string;
  metrics: SimulatedMetrics | null;
  profile: { minutes: string; days: string; budget: number | null; diet: string };
};

export type ProposalProjected = {
  metrics: SimulatedMetrics;
  diff: SimulationDiff | null;
  warnings: string[];
};

export type AgentProposalDTO = {
  id: string;
  status: ProposalStatus;
  reason: string;
  rationale: string;
  targetGoal: string;
  patch: AdjustmentPatch;
  baseline: ProposalBaseline;
  projected: ProposalProjected;
  observationDays: number;
  basePlanVersion: number | null;
  appliedVersion: number | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
};

export type AgentProposalErrorCode =
  | "DEMO_UNSUPPORTED"
  | "NO_PROFILE"
  | "NO_ACTIVE_PLAN"
  | "INVALID_PATCH"
  | "NO_CHANGE"
  | "SIMULATION_FAILED"
  | "NOT_FOUND"
  | "NOT_PENDING"
  | "EXPIRED"
  | "STALE_PLAN"
  | "APPLY_FAILED"
  | "STORAGE_UNAVAILABLE";

export class AgentProposalError extends Error {
  code: AgentProposalErrorCode;
  failures: SimulationFailure[];
  constructor(code: AgentProposalErrorCode, message: string, failures: SimulationFailure[] = []) {
    super(message);
    this.name = "AgentProposalError";
    this.code = code;
    this.failures = failures;
  }
}

type ProposalRow = {
  id: string; profileId: string; status: string; reason: string; rationale: string; targetGoal: string;
  patch: unknown; baseline: unknown; projected: unknown; observationDays: number;
  basePlanVersion: number | null; appliedVersion: number | null;
  createdAt: Date; expiresAt: Date; decidedAt: Date | null;
};

function toDTO(row: ProposalRow): AgentProposalDTO {
  return {
    id: row.id,
    status: row.status as ProposalStatus,
    reason: row.reason,
    rationale: row.rationale,
    targetGoal: row.targetGoal,
    patch: row.patch as AdjustmentPatch,
    baseline: row.baseline as ProposalBaseline,
    projected: row.projected as ProposalProjected,
    observationDays: row.observationDays,
    basePlanVersion: row.basePlanVersion,
    appliedVersion: row.appliedVersion,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
  };
}

function clampDays(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_OBSERVATION_DAYS;
  return Math.min(30, Math.max(1, Math.round(value)));
}

function sanitizePatch(raw: unknown): AdjustmentPatch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const patch: AdjustmentPatch = {};
  const allowed = ["minutes", "days", "budget", "diet"] as const;
  if (Object.keys(src).some(key => !(allowed as readonly string[]).includes(key))) return null;
  for (const key of allowed) {
    const value = src[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return null;
    if (key === "minutes") patch.minutes = value as AdjustmentPatch["minutes"];
    else if (key === "days") patch.days = value as AdjustmentPatch["days"];
    else if (key === "diet") patch.diet = value as AdjustmentPatch["diet"];
    else patch.budget = value.trim();
  }
  return Object.keys(patch).length ? patch : null;
}

function sameProfileFields(a: SpaceProfile, b: SpaceProfile) {
  return a.minutes === b.minutes && a.days === b.days && a.budget.trim() === b.budget.trim() && a.diet === b.diet;
}

async function marketFor(profile: SpaceProfile) {
  const city = profile.city.trim();
  if (!city) return null;
  return pricesFor(city).catch(() => null);
}

function sameNumber(a: number | null, b: number | null) {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 0.011;
}

function projectionMatches(actual: SimulatedMetrics, projected: SimulatedMetrics) {
  return sameNumber(actual.dailyCost, projected.dailyCost)
    && sameNumber(actual.energy, projected.energy)
    && sameNumber(actual.protein, projected.protein)
    && actual.plannedSessions === projected.plannedSessions
    && actual.weeklyMinutes === projected.weeklyMinutes;
}

export type ProposePlanUpdateInput = {
  patch: AdjustmentPatch | unknown;
  reason: string;
  rationale?: string;
  targetGoal?: string;
  observationDays?: number | null;
  now?: Date;
};

export async function proposePlanUpdate(identity: Identity, input: ProposePlanUpdateInput): Promise<AgentProposalDTO> {
  if (identity.kind !== "user") throw new AgentProposalError("DEMO_UNSUPPORTED", "演示模式不保存待确认建议；登录后可用。");
  const now = input.now ?? new Date();
  const reason = String(input.reason ?? "").trim().slice(0, 500);
  if (!reason) throw new AgentProposalError("INVALID_PATCH", "需要写明调整原因。");
  const patch = sanitizePatch(input.patch);
  if (!patch) throw new AgentProposalError("INVALID_PATCH", "调整内容为空或格式不正确。");

  let profile: SpaceProfile | null;
  let state;
  try {
    [profile, state] = await Promise.all([loadProfile(identity), getPlanState(identity)]);
  } catch {
    throw new AgentProposalError("STORAGE_UNAVAILABLE", "暂时无法读取资料或当前计划。");
  }
  if (!profile) throw new AgentProposalError("NO_PROFILE", "需要先保存个人资料。");
  const activePlan = state.activePlan;
  if (!activePlan) throw new AgentProposalError("NO_ACTIVE_PLAN", "需要先有一版已启用的计划。");
  if (sameProfileFields(profile, applyProfilePatch(profile, patch))) {
    throw new AgentProposalError("NO_CHANGE", `该建议与当前资料一致（当前：每周 ${profile.days} 天、每次 ${profile.minutes} 分钟、每日预算 ${budgetOf(profile)} 元），不需要调整。`);
  }

  const market = await marketFor(profile);
  const snapshot = await loadAgentState(identity, now).catch(() => null);
  const mealSummary = snapshot?.meals.summary ?? null;
  const simulation = simulatePlanChange(profile, patch, { market, baselinePlan: activePlan, mealSummary, now });
  if (simulation.status !== "passed" || !simulation.metrics) {
    throw new AgentProposalError(
      "SIMULATION_FAILED",
      "该建议没有通过模拟校验：" + (simulation.failures[0]?.message ?? "未知原因"),
      simulation.failures,
    );
  }

  const baseline: ProposalBaseline = {
    planVersion: activePlan.version,
    capturedAt: now.toISOString(),
    metrics: baselineMetricsFor(profile, { market, baselinePlan: activePlan }),
    profile: { minutes: profile.minutes, days: profile.days, budget: budgetOf(profile), diet: profile.diet },
  };
  const projected: ProposalProjected = { metrics: simulation.metrics, diff: simulation.diff, warnings: simulation.warnings };
  const observationDays = clampDays(input.observationDays);
  const prisma = getPrisma();
  try {
    await prisma.agentProposal.updateMany({
      where: { profileId: identity.profileId, status: "pending", expiresAt: { lt: now } },
      data: { status: "expired" },
    });
    const row = await prisma.agentProposal.create({
      data: {
        profileId: identity.profileId,
        status: "pending",
        reason,
        rationale: String(input.rationale ?? "").trim().slice(0, 1000),
        targetGoal: String(input.targetGoal ?? "").trim().slice(0, 200),
        patch: patch as unknown as Prisma.InputJsonValue,
        baseline: baseline as unknown as Prisma.InputJsonValue,
        projected: projected as unknown as Prisma.InputJsonValue,
        observationDays,
        basePlanVersion: activePlan.version,
        expiresAt: new Date(now.getTime() + PROPOSAL_TTL_DAYS * 86400000),
      },
    });
    return toDTO(row);
  } catch (error) {
    if (error instanceof AgentProposalError) throw error;
    console.error("AGENT PROPOSAL CREATE ERROR", error);
    throw new AgentProposalError("STORAGE_UNAVAILABLE", "暂时无法保存建议，请稍后重试。");
  }
}

export async function listAgentProposals(
  identity: Identity,
  options: { now?: Date; status?: ProposalStatus } = {},
): Promise<AgentProposalDTO[]> {
  if (identity.kind !== "user") return [];
  const now = options.now ?? new Date();
  try {
    const prisma = getPrisma();
    await prisma.agentProposal.updateMany({
      where: { profileId: identity.profileId, status: "pending", expiresAt: { lt: now } },
      data: { status: "expired" },
    });
    const rows = await prisma.agentProposal.findMany({
      where: { profileId: identity.profileId, ...(options.status ? { status: options.status } : {}) },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return rows.map(toDTO);
  } catch {
    return [];
  }
}

export type ConfirmProposalResult = { proposal: AgentProposalDTO; plan: PlanDocument; planVersion: number };

export async function confirmAgentProposal(
  identity: Identity,
  proposalId: string,
  options: { now?: Date } = {},
): Promise<ConfirmProposalResult> {
  if (identity.kind !== "user") throw new AgentProposalError("DEMO_UNSUPPORTED", "演示模式不支持确认建议。");
  const now = options.now ?? new Date();
  const prisma = getPrisma();
  const row = await prisma.agentProposal.findFirst({ where: { id: proposalId, profileId: identity.profileId } }).catch(() => null);
  if (!row) throw new AgentProposalError("NOT_FOUND", "找不到这条建议。");
  if (row.status !== "pending") throw new AgentProposalError("NOT_PENDING", "这条建议已处理过或已失效。");
  if (row.expiresAt.getTime() < now.getTime()) {
    await prisma.agentProposal.update({ where: { id: row.id }, data: { status: "expired", decidedAt: now } }).catch(() => null);
    throw new AgentProposalError("EXPIRED", "这条建议已过期，请重新评估。");
  }

  let profile: SpaceProfile | null;
  let state;
  try {
    [profile, state] = await Promise.all([loadProfile(identity), getPlanState(identity)]);
  } catch {
    throw new AgentProposalError("STORAGE_UNAVAILABLE", "暂时无法读取资料或当前计划。");
  }
  if (!profile) throw new AgentProposalError("NO_PROFILE", "需要先保存个人资料。");
  const activePlan = state.activePlan;
  if (!activePlan || activePlan.version !== row.basePlanVersion) {
    await prisma.agentProposal.update({ where: { id: row.id }, data: { status: "expired", decidedAt: now } }).catch(() => null);
    throw new AgentProposalError("STALE_PLAN", "当前启用计划已变化，这条建议已失效，请重新评估。");
  }

  const patch = row.patch as unknown as AdjustmentPatch;
  const market = await marketFor(profile);
  const snapshot = await loadAgentState(identity, now).catch(() => null);
  const mealSummary = snapshot?.meals.summary ?? null;
  const simulation = simulatePlanChange(profile, patch, { market, baselinePlan: activePlan, mealSummary, now });
  if (simulation.status !== "passed") {
    throw new AgentProposalError(
      "SIMULATION_FAILED",
      "当前条件已变化，该建议不再通过校验：" + (simulation.failures[0]?.message ?? "未知原因"),
      simulation.failures,
    );
  }

  const patched: SpaceProfile = { ...applyProfilePatch(profile, patch), savedAt: now.toISOString() };
  const request = `确认 Agent 建议：${row.reason}`.slice(0, 300);
  const directive = proposalDirective(patched, request);

  let stored;
  try {
    await saveProfile(identity, patched);
    stored = await generatePlanVersion(identity, patched, null, {
      directive, request, baseVersion: activePlan.version, skipAgent: true,
    });
  } catch (error) {
    await saveProfile(identity, profile).catch(() => null);
    if (error instanceof PlanRevisionError) throw new AgentProposalError("APPLY_FAILED", error.message);
    console.error("AGENT PROPOSAL APPLY ERROR", error);
    throw new AgentProposalError("APPLY_FAILED", "应用建议时生成计划失败，已恢复原资料，请稍后重试。");
  }

  // The applied plan must match what the user was shown during simulation.
  const projected = (row.projected as unknown as ProposalProjected)?.metrics;
  const actualMetrics = metricsFromPlan(stored.plan);
  if (!projected || !projectionMatches(actualMetrics, projected)) {
    await saveProfile(identity, profile).catch(() => null);
    await prisma.planVersion.deleteMany({ where: { profileId: identity.profileId, version: stored.plan.version } }).catch(() => null);
    await activatePlanVersion(identity, activePlan.version).catch(() => null);
    console.error("AGENT PROPOSAL PROJECTION MISMATCH", JSON.stringify({ projected, actual: actualMetrics }).slice(0, 500));
    throw new AgentProposalError("APPLY_FAILED", "生成结果与模拟预测不一致，已回滚到原计划，请重新评估。");
  }

  const updated = await prisma.$transaction(async tx => {
    const proposal = await tx.agentProposal.update({
      where: { id: row.id },
      data: { status: "confirmed", decidedAt: now, appliedVersion: stored.plan.version },
    });
    await tx.agentEvaluation.create({
      data: {
        profileId: identity.profileId,
        proposalId: row.id,
        status: "pending",
        observationDays: row.observationDays,
        dueAt: new Date(now.getTime() + row.observationDays * 86400000),
        baseline: row.baseline as Prisma.InputJsonValue,
      },
    });
    return proposal;
  });
  await recordConfirmedStrategyMemory(identity, patch as Record<string, string | undefined>, row.reason, now).catch(() => 0);
  return { proposal: toDTO(updated), plan: stored.plan, planVersion: stored.plan.version };
}

export async function rejectAgentProposal(identity: Identity, proposalId: string, options: { now?: Date } = {}): Promise<AgentProposalDTO> {
  if (identity.kind !== "user") throw new AgentProposalError("DEMO_UNSUPPORTED", "演示模式不支持处理建议。");
  const now = options.now ?? new Date();
  const prisma = getPrisma();
  const row = await prisma.agentProposal.findFirst({ where: { id: proposalId, profileId: identity.profileId } }).catch(() => null);
  if (!row) throw new AgentProposalError("NOT_FOUND", "找不到这条建议。");
  if (row.status !== "pending") throw new AgentProposalError("NOT_PENDING", "这条建议已处理过或已失效。");
  const updated = await prisma.agentProposal.update({ where: { id: row.id }, data: { status: "rejected", decidedAt: now } });
  return toDTO(updated);
}
