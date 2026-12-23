import { summarizeChoices, type MealFeedback } from "./behavior-signals";
import { writeDemoProfile } from "./demo-session";
import { pricesFor } from "./retail-crawler";
import { adjustmentProblem, menuProblem, visiblePlan, withoutOneTime } from "./menu-checks";
import { loadProfile } from "./profile-read";
import { listDemoSessionMeals } from "./demo-data";
import type { Identity } from "./identity";
import { clearDemoAdjustmentMemory, readTodayAdjustment } from "./plan-adjustment-store";
import type { DynamicPlanAdjustment } from "./plan-adjustment";
import { PLANS_WINDOW_DAYS, summarizeMeals, planMealRecordFromDemo, type PlanMealRecord } from "./plan-context";
import { runPlanAgent } from "./plan-agent";
import { buildPlan, planFingerprint, type PlanDocument, type PlanRevisionDirective, type PlanVersionSummary } from "./plan-engine";
import { requestPlanRevision } from "./plan-revision";
import { getPrisma } from "./prisma";
import { buildSpaceTargets, normalizeSpaceProfile, type SpaceProfile } from "./space";
import { getWeatherForecast } from "./weather";

export type StoredPlan = {
  plan: PlanDocument;
  persisted: boolean;
  demo: boolean;
};

export type PlanRevisionOverride = {
  directive: PlanRevisionDirective;
  request: string | null;
  baseVersion: number;
  skipAgent?: boolean;
};

export type PlanState = {
  plan: PlanDocument | null;
  activePlan: PlanDocument | null;
  activeVersion: number | null;
  versions: PlanVersionSummary[];
  versionTotal: number;
  persisted: boolean;
  demo: boolean;
  adjustment: DynamicPlanAdjustment | null;
  feedback: MealFeedback;
};

export class PlanStorageError extends Error {
  constructor() {
    super("PLAN_STORAGE_UNAVAILABLE");
  }
}

export class PlanRevisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanRevisionError";
  }
}

export class PlanVersionActiveError extends Error {
  constructor() {
    super("PLAN_VERSION_ACTIVE");
    this.name = "PlanVersionActiveError";
  }
}

type MemoryPlanRecord = {
  plan: PlanDocument;
  createdAt: string;
  active: boolean;
};

const globalForPlans = globalThis as unknown as { planMemory?: Map<string, MemoryPlanRecord[]> };

function memoryStore() {
  if (!globalForPlans.planMemory) globalForPlans.planMemory = new Map();
  return globalForPlans.planMemory;
}

function memoryKey(identity: Identity) {
  return identity.kind === "demo" ? `demo:${identity.sessionId}` : `user:${identity.profileId}`;
}

function memoryRecords(identity: Identity) {
  return memoryStore().get(memoryKey(identity)) ?? [];
}

export function clearDemoPlanMemory(sessionId: string) {
  memoryStore().delete(`demo:${sessionId}`);
  clearDemoAdjustmentMemory(sessionId);
}

function toSummary(plan: PlanDocument, active: boolean, isLatest: boolean): PlanVersionSummary {
  return {
    version: plan.version,
    createdAt: plan.generatedAt,
    active,
    isLatest,
    basedOnVersion: plan.revision?.basedOnVersion ?? plan.agent?.inputSummary.currentPlanVersion ?? null,
    summary: plan.revision?.summary ?? plan.coaching?.focusNote ?? "规则引擎生成的计划。",
    inputSummary: plan.agent?.inputSummary ?? null,
  };
}

function demoMealsForPlan(identity: Identity): PlanMealRecord[] {
  if (identity.kind !== "demo") return [];
  const cutoff = Date.now() - PLANS_WINDOW_DAYS * 86_400_000;
  return listDemoSessionMeals(identity.sessionId)
    .filter((meal) => meal.status === "CONFIRMED" && new Date(meal.eatenAt).getTime() >= cutoff)
    .map((meal) => planMealRecordFromDemo(meal));
}

function planContext(profile: SpaceProfile, meals: PlanMealRecord[], currentPlan: PlanDocument | null) {
  const targets = buildSpaceTargets(profile).targets;
  const mealSummary = summarizeMeals(meals, targets, PLANS_WINDOW_DAYS);
  const nextVersion = (currentPlan?.version ?? 0) + 1;
  return { targets, mealSummary, nextVersion };
}

async function runPlanDraft(
  profile: SpaceProfile,
  meals: PlanMealRecord[],
  currentPlan: PlanDocument | null,
  revision: { directive: PlanRevisionDirective | null; request: string | null },
  options: { skipAgent?: boolean; nextVersion?: number } = {},
) {
  const { mealSummary, nextVersion: suggestedVersion, targets } = planContext(profile, meals, currentPlan);
  const nextVersion = options.nextVersion ?? suggestedVersion;
  const city = profile.city.trim();
  const [weather, market] = await Promise.all([
    city && !revision.directive?.menuOption ? getWeatherForecast(city, 3).catch(() => null) : null,
    revision.directive?.menuOption ? currentPlan?.diet.decision?.market ?? null : pricesFor(city),
  ]);
  const preview = buildPlan(profile, nextVersion, new Date(), {
    market,
    mealSummary,
    previousPlan: currentPlan,
    revisionDirective: revision.directive,
    revisionRequest: revision.request,
    weather,
  });
  if (!preview.diet.decision || preview.diet.notice) {
    throw new PlanRevisionError(preview.diet.notice || "没有找到可用的饮食组合。");
  }
  const agent = options.skipAgent
    ? {
        status: "DIRECT" as const,
        model: null,
        fallbackReason: null,
        focus: "none" as const,
        focusNote: "已按对话确认的调整直接更新计划。",
        rationale: [
          `已按确认内容直接更新：${revision.directive?.summary?.trim() || revision.request?.trim() || "本次调整"}`,
        ],
        adjustments: [],
        references: [],
        citations: [],
        toolLog: [],
        ragStatus: "NOT_CALLED" as const,
      }
    : await runPlanAgent({
        profile,
        targets,
        mealSummary,
        currentPlanVersion: currentPlan?.version ?? null,
        nextVersion,
        weather,
        movement: preview.movement,
        menu: preview.diet.decision,
      });
  return { mealSummary, agent, weather, market };
}

async function resolveRevision(
  feedback: string | null | undefined,
  profile: SpaceProfile,
  currentPlan: PlanDocument | null,
): Promise<{ directive: PlanRevisionDirective | null; request: string | null }> {
  const request = feedback?.trim().slice(0, 300) ?? "";
  if (!request) return { directive: null, request: null };
  if (!currentPlan) throw new PlanRevisionError("请先生成一版计划，再输入调整意见。");

  const outcome = await requestPlanRevision({ feedback: request, profile, plan: currentPlan });
  if (outcome.status !== "OK") throw new PlanRevisionError(outcome.message);
  return { directive: outcome.directive, request };
}

function resolveRevisionOverride(
  currentPlan: PlanDocument | null,
  override: PlanRevisionOverride,
): { directive: PlanRevisionDirective; request: string | null } {
  if (!currentPlan) throw new PlanRevisionError("请先生成一版计划，再调整。");
  if (currentPlan.version !== override.baseVersion) {
    throw new PlanRevisionError("计划刚刚有了新版本，请先看一眼再调整。");
  }
  return { directive: override.directive, request: override.request };
}

function composePlan(
  profile: SpaceProfile,
  mealSummary: Awaited<ReturnType<typeof runPlanDraft>>["mealSummary"],
  agent: Awaited<ReturnType<typeof runPlanDraft>>["agent"],
  previousPlan: PlanDocument | null,
  revision: { directive: PlanRevisionDirective | null; request: string | null },
  weather: Awaited<ReturnType<typeof runPlanDraft>>["weather"],
  market: Awaited<ReturnType<typeof runPlanDraft>>["market"],
  nextVersion: number,
) {
  return buildPlan(profile, nextVersion, new Date(), {
    market,
    mealSummary,
    agent,
    previousPlan,
    revisionDirective: revision.directive,
    revisionRequest: revision.request,
    weather,
  });
}

function assertCurrent(plan: PlanDocument, expected: SpaceProfile, current: SpaceProfile | null) {
  if (!current || planFingerprint(expected) !== planFingerprint(current) || expected.savedAt !== current.savedAt) {
    throw new PlanRevisionError("生成期间个人资料有变化，请按最新资料重新生成。");
  }
  const problem = menuProblem(plan, current);
  if (problem) throw new PlanRevisionError(problem);
}

function isVersionConflict(error: unknown) {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && (error as { code?: unknown }).code === "P2002";
}

function saveToMemory(identity: Identity, plan: PlanDocument, activate = false): StoredPlan {
  if (identity.kind === "demo") clearDemoAdjustmentMemory(identity.sessionId);
  const store = memoryStore();
  const key = memoryKey(identity);
  const versions = store.get(key) ?? [];
  if (activate) {
    for (const record of versions) record.active = false;
  }
  versions.push({ plan, createdAt: plan.generatedAt, active: activate });
  store.set(key, versions);
  return { plan, persisted: false, demo: identity.kind === "demo" };
}

export async function generatePlanVersion(
  identity: Identity,
  profile: SpaceProfile,
  feedback?: string | null,
  revisionOverride?: PlanRevisionOverride | null,
): Promise<StoredPlan> {
  if (identity.kind === "demo") {
    const stored = memoryRecords(identity);
    const last = stored.at(-1)?.plan;
    const current = stored.find(record => record.active)?.plan ?? last ?? null;
    const nextVersion = (last?.version ?? 0) + 1;
    const revision = revisionOverride
      ? resolveRevisionOverride(current, revisionOverride)
      : await resolveRevision(feedback, profile, current);
    const draft = await runPlanDraft(profile, demoMealsForPlan(identity), current, revision, {
      skipAgent: revisionOverride?.skipAgent, nextVersion,
    });
    const plan = composePlan(profile, draft.mealSummary, draft.agent, current, revision, draft.weather, draft.market, nextVersion);
    const fresh = await loadProfile(identity);
    assertCurrent(plan, profile, fresh);
    if (memoryRecords(identity).at(-1)?.plan.version !== last?.version ||
      memoryRecords(identity).find(r => r.active)?.plan.version !== current?.version) {
      throw new PlanRevisionError("当前版本刚刚变化，请按最新计划重新操作。");
    }
    const cleaned = withoutOneTime(profile);
    if (cleaned !== profile) writeDemoProfile(identity.sessionId, cleaned);
    return saveToMemory(identity, plan, true);
  }
  if (!process.env.DATABASE_URL) throw new PlanStorageError();

  const prisma = getPrisma();
  let latestRow;
  let activeRow;
  let mealRows;
  try {
    [latestRow, activeRow, mealRows] = await Promise.all([
      prisma.planVersion.findFirst({
        where: { profileId: identity.profileId },
        orderBy: { version: "desc" },
      }),
      prisma.planVersion.findFirst({
        where: { profileId: identity.profileId, activeAt: { not: null } },
        orderBy: { activeAt: "desc" },
      }),
      prisma.mealRecord.findMany({
        where: {
          profileId: identity.profileId,
          status: "CONFIRMED",
          eatenAt: { gte: new Date(Date.now() - PLANS_WINDOW_DAYS * 86_400_000) },
        },
        select: {
          title: true,
          mealType: true,
          eatenAt: true,
          estimatedKcal: true,
          proteinG: true,
          carbsG: true,
          fatG: true,
        },
        orderBy: { eatenAt: "desc" },
        take: 50,
      }),
    ]);
  } catch (error) {
    console.error("PLAN INPUT READ ERROR", error);
    throw new PlanStorageError();
  }

  const currentPlan = ((activeRow?.plan ?? latestRow?.plan) as unknown as PlanDocument | undefined) ?? null;
  const nextVersion = (latestRow?.version ?? 0) + 1;
  const revision = revisionOverride
    ? resolveRevisionOverride(currentPlan, revisionOverride)
    : await resolveRevision(feedback, profile, currentPlan);
  const meals: PlanMealRecord[] = mealRows.map((meal) => ({
    title: meal.title,
    mealType: meal.mealType,
    eatenAt: meal.eatenAt,
    kcal: meal.estimatedKcal,
    proteinG: meal.proteinG,
    carbsG: meal.carbsG,
    fatG: meal.fatG,
  }));
  const draft = await runPlanDraft(profile, meals, currentPlan, revision, {
    skipAgent: revisionOverride?.skipAgent, nextVersion,
  });

  const plan = composePlan(profile, draft.mealSummary, draft.agent, currentPlan, revision, draft.weather, draft.market, nextVersion);
    try {
      await prisma.$transaction(async tx => {
        const row = await tx.healthProfile.findUnique({ where: { id: identity.profileId }, select: { data: true, updatedAt: true } });
        const current = normalizeSpaceProfile(row?.data);
        assertCurrent(plan, profile, current);
        const active = await tx.planVersion.findFirst({
          where: { profileId: identity.profileId, activeAt: { not: null } },
          orderBy: { activeAt: "desc" }, select: { id: true },
        });
        if (active?.id !== activeRow?.id) throw new PlanRevisionError("启用的计划有变化，请重新生成。");
        const cleaned = withoutOneTime(profile);
        if (cleaned !== profile && row) {
          const saved = await tx.healthProfile.updateMany({
            where: { id: identity.profileId, updatedAt: row.updatedAt }, data: { data: cleaned },
          });
          if (!saved.count) throw new PlanRevisionError("偏好已变化，请重新生成。");
        }
        await tx.planVersion.updateMany({ where: { profileId: identity.profileId, activeAt: { not: null } }, data: { activeAt: null } });
        await tx.planVersion.create({
          data: { profileId: identity.profileId, version: plan.version, plan, activeAt: new Date() },
        });
        await tx.planAdjustment.deleteMany({ where: { profileId: identity.profileId } });
      });
      return { plan, persisted: true, demo: false };
    } catch (error) {
      if (error instanceof PlanRevisionError) throw error;
      if (isVersionConflict(error)) throw new PlanRevisionError("已有新计划，请刷新后再试。");
      console.error("PLAN VERSION WRITE ERROR", error);
      throw new PlanStorageError();
    }
}

export async function deletePlanVersions(identity: Identity, versions: number[]): Promise<number> {
  const targets = new Set(versions);
  if (targets.size === 0) return 0;

  if (identity.kind === "demo") {
    const records = memoryRecords(identity);
    if (records.some((record) => targets.has(record.plan.version) && record.active)) {
      throw new PlanVersionActiveError();
    }
    const kept = records.filter((record) => !targets.has(record.plan.version));
    memoryStore().set(memoryKey(identity), kept);
    return records.length - kept.length;
  }
  if (!process.env.DATABASE_URL) throw new PlanStorageError();

  try {
    const prisma = getPrisma();
    const active = await prisma.planVersion.findFirst({
      where: {
        profileId: identity.profileId,
        version: { in: [...targets] },
        activeAt: { not: null },
      },
      select: { version: true },
    });
    if (active) throw new PlanVersionActiveError();
    const result = await prisma.planVersion.deleteMany({
      where: { profileId: identity.profileId, version: { in: [...targets] } },
    });
    return result.count;
  } catch (error) {
    if (error instanceof PlanVersionActiveError) throw error;
    console.error("PLAN DELETE ERROR", error);
    throw new PlanStorageError();
  }
}

export async function activatePlanVersion(identity: Identity, version: number): Promise<PlanDocument | null> {
  const profile = await loadProfile(identity);
  const verify = (plan: PlanDocument) => {
    const reason = menuProblem(plan, profile);
    if (reason) throw new PlanRevisionError(reason);
  };
  if (identity.kind === "demo") {
    const records = memoryRecords(identity);
    const target = records.find((record) => record.plan.version === version);
    if (!target) return null;
    verify(target.plan);
    if (!target.active) clearDemoAdjustmentMemory(identity.sessionId);
    for (const record of records) record.active = record === target;
    return target.plan;
  }
  if (!process.env.DATABASE_URL) throw new PlanStorageError();

  try {
    const prisma = getPrisma();
    const target = await prisma.planVersion.findFirst({
      where: { profileId: identity.profileId, version },
    });
    if (!target) return null;
    verify(target.plan as unknown as PlanDocument);
    await prisma.$transaction([
      prisma.planAdjustment.deleteMany({ where: { profileId: identity.profileId, baseVersion: { not: version } } }),
      prisma.planVersion.updateMany({
        where: { profileId: identity.profileId, activeAt: { not: null } },
        data: { activeAt: null },
      }),
      prisma.planVersion.update({
        where: { id: target.id },
        data: { activeAt: new Date() },
      }),
    ]);
    return target.plan as unknown as PlanDocument;
  } catch (error) {
    if (error instanceof PlanRevisionError) throw error;
    console.error("PLAN ACTIVATE ERROR", error);
    throw new PlanStorageError();
  }
}

export async function getPlanState(identity: Identity): Promise<PlanState> {
  const [raw, profile] = await Promise.all([readPlanState(identity), loadProfile(identity)]);
  const plan = visiblePlan(raw.plan, profile);
  const activePlan = raw.activePlan?.version === plan?.version ? plan : visiblePlan(raw.activePlan, profile);
  const adjustment = activePlan && raw.adjustment && !adjustmentProblem(activePlan, raw.adjustment) ? raw.adjustment : null;
  return { ...raw, plan: activePlan ?? plan, activePlan, adjustment };
}

async function readPlanState(identity: Identity): Promise<PlanState> {
  if (identity.kind === "demo") {
    const records = memoryRecords(identity);
    const latest = records.length > 0 ? records[records.length - 1] : null;
    const active = [...records].reverse().find((record) => record.active) ?? null;
    const adjustment = active?.plan
      ? await readTodayAdjustment(identity, active.plan.version).catch(() => null)
      : null;
    return {
      plan: latest?.plan ?? null,
      activePlan: active?.plan ?? null,
      activeVersion: active?.plan.version ?? null,
      feedback: summarizeChoices(records.slice(-8).map(r => r.plan)),
      versions: [...records].reverse().map((record, index) => toSummary(record.plan, record.active, index === 0)),
      versionTotal: records.length,
      persisted: false,
      demo: true,
      adjustment,
    };
  }
  if (!process.env.DATABASE_URL) throw new PlanStorageError();

  try {
    const prisma = getPrisma();
    const [rows, activeRow, versionTotal] = await Promise.all([
      prisma.planVersion.findMany({
        where: { profileId: identity.profileId },
        orderBy: { version: "desc" },
        take: 8,
      }),
      prisma.planVersion.findFirst({
        where: { profileId: identity.profileId, activeAt: { not: null } },
        orderBy: { activeAt: "desc" },
      }),
      prisma.planVersion.count({ where: { profileId: identity.profileId } }),
    ]);
    const latest = rows[0] ?? null;
    const allRows = activeRow && !rows.some((row) => row.id === activeRow.id)
      ? [...rows, activeRow].sort((a, b) => b.version - a.version)
      : rows;
    const latestPlan = (latest?.plan as unknown as PlanDocument | undefined) ?? null;
    let adjustment: DynamicPlanAdjustment | null = null;
    if (activeRow) {
      try {
        adjustment = await readTodayAdjustment(identity, activeRow.version);
      } catch (error) {
        console.error("PLAN ADJUSTMENT READ ERROR", error);
      }
    }
    return {
      plan: latestPlan,
      activePlan: (activeRow?.plan as unknown as PlanDocument | undefined) ?? null,
      activeVersion: activeRow?.version ?? null,
      feedback: summarizeChoices(allRows.map(r => r.plan as unknown as PlanDocument)),
      versions: allRows.map((row) => {
        const plan = row.plan as unknown as PlanDocument;
        return toSummary(plan, row.activeAt !== null, row.id === latest?.id);
      }),
      versionTotal,
      persisted: true,
      demo: false,
      adjustment,
    };
  } catch (error) {
    console.error("PLAN LATEST ERROR", error);
    throw new PlanStorageError();
  }
}

export async function getLatestPlan(identity: Identity): Promise<StoredPlan | null> {
  const state = await getPlanState(identity);
  return state.plan
    ? { plan: state.plan, persisted: state.persisted, demo: state.demo }
    : null;
}
