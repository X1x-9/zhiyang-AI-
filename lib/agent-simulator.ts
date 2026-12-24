import { menuProblem } from "./menu-checks";
import type { PlanMealSummary } from "./plan-context";
import { buildPlan, type PlanDocument, type PlanRevisionDirective } from "./plan-engine";
import type { PriceBook } from "./regional-prices";
import { buildSpaceTargets, type SpaceDays, type SpaceDiet, type SpaceMinutes, type SpaceProfile } from "./space";

export const MAX_SIMULATION_ATTEMPTS = 3;

export type AdjustmentPatch = {
  minutes?: SpaceMinutes;
  days?: SpaceDays;
  budget?: string;
  diet?: SpaceDiet;
};

export type SimulationFailureCode =
  | "INVALID_PATCH"
  | "PROFILE_INCOMPLETE"
  | "NO_COMBINATION"
  | "BUDGET_OVER"
  | "MISSING_PRICE"
  | "DIET_CONFLICT"
  | "CONSTRAINT_VIOLATION";

export type SimulationFailure = { code: SimulationFailureCode; message: string };

export type SimulatedMetrics = {
  dailyCost: number | null;
  budget: number | null;
  withinBudget: boolean | null;
  energy: number | null;
  protein: number | null;
  calorieRange: { low: number; high: number } | null;
  proteinRange: { low: number; high: number } | null;
  plannedSessions: number;
  plannedMinutes: number[];
  weeklyMinutes: number;
  weeklyPlan: { day: string; title: string; minutes: number }[];
  meals: { label: string; title: string; cost: number | null }[];
};

export type SimulationDiff = {
  dailyCost: number | null;
  weeklyMinutes: number | null;
  plannedSessions: number | null;
};

export type SimulationResult = {
  status: "passed" | "failed";
  patch: AdjustmentPatch;
  failures: SimulationFailure[];
  warnings: string[];
  metrics: SimulatedMetrics | null;
  diff: SimulationDiff | null;
  plan: PlanDocument | null;
};

export type SimulationOptions = {
  market?: PriceBook | null;
  baselinePlan?: PlanDocument | null;
  baselineProfile?: SpaceProfile | null;
  mealSummary?: PlanMealSummary | null;
  now?: Date;
};

// One builder shared by the simulator and proposal confirmation so the preview
// and the applied plan inherit the same previous revision state.
export function proposalDirective(patched: SpaceProfile, summary: string): PlanRevisionDirective {
  return {
    summary: summary.slice(0, 120),
    notes: [],
    diet: { style: patched.diet || null, removeSnack: false, extraAvoid: null, meals: [] },
    movement: { days: patched.days || null, weekdays: [], minutes: patched.minutes || null, equipment: patched.equipment },
  };
}

const MINUTES: SpaceMinutes[] = ["15", "25", "40"];
const DAYS: SpaceDays[] = ["2", "3", "4", "5"];
const DIETS: SpaceDiet[] = ["balanced", "takeout", "protein", "vegetarian", "light"];

function round2(value: number) { return Math.round(value * 100) / 100; }

export function applyProfilePatch(profile: SpaceProfile, patch: AdjustmentPatch): SpaceProfile {
  return {
    ...profile,
    ...(patch.minutes !== undefined ? { minutes: patch.minutes } : {}),
    ...(patch.days !== undefined ? { days: patch.days } : {}),
    ...(patch.diet !== undefined ? { diet: patch.diet } : {}),
    ...(patch.budget !== undefined ? { budget: patch.budget.trim() } : {}),
  };
}

function patchErrors(patch: AdjustmentPatch): string[] {
  const errors: string[] = [];
  if (patch.minutes !== undefined && !MINUTES.includes(patch.minutes)) errors.push(`训练时长必须是 ${MINUTES.join("/")} 分钟之一`);
  if (patch.days !== undefined && !DAYS.includes(patch.days)) errors.push(`每周训练天数必须是 ${DAYS.join("/")} 天之一`);
  if (patch.diet !== undefined && !DIETS.includes(patch.diet)) errors.push(`饮食偏好必须是 ${DIETS.join("/")} 之一`);
  if (patch.budget !== undefined) {
    if (typeof patch.budget !== "string" || !/^\d{1,4}(?:\.\d{1,2})?$/.test(patch.budget.trim()) || Number(patch.budget) > 1000) {
      errors.push("每日预算必须是 0–1000 元的数字");
    }
  }
  return errors;
}

export function metricsFromPlan(plan: PlanDocument): SimulatedMetrics {
  const decision = plan.diet.decision;
  const selected = decision?.options.find(option => option.id === decision.selected) ?? decision?.options[0] ?? null;
  const budget = decision?.budget ?? null;
  const dailyCost = selected?.cost ?? null;
  const sessions = plan.movement.sessions;
  return {
    dailyCost,
    budget,
    withinBudget: budget === null ? null : dailyCost !== null && dailyCost <= budget,
    energy: selected?.energy ?? null,
    protein: selected?.protein ?? null,
    calorieRange: plan.targets ? { low: plan.targets.calorieLow, high: plan.targets.calorieHigh } : null,
    proteinRange: plan.targets ? { low: plan.targets.proteinLow, high: plan.targets.proteinHigh } : null,
    plannedSessions: sessions.length,
    plannedMinutes: [...new Set(sessions.map(session => session.minutes))].sort((a, b) => a - b),
    weeklyMinutes: sessions.reduce((sum, session) => sum + session.minutes, 0),
    weeklyPlan: sessions.map(session => ({ day: session.day, title: session.title, minutes: session.minutes })),
    meals: plan.diet.meals.map(meal => ({ label: meal.label, title: meal.title, cost: meal.cost ?? null })),
  };
}

function failureFromNotice(message: string): SimulationFailure {
  if (/超过每日上限|预算/.test(message)) return { code: "BUDGET_OVER", message };
  if (/缺少可核实的价格|缺价/.test(message)) return { code: "MISSING_PRICE", message };
  if (/冲突|忌口|过敏/.test(message)) return { code: "DIET_CONFLICT", message };
  if (/偏好|资料|年龄|未成年/.test(message)) return { code: "PROFILE_INCOMPLETE", message };
  return { code: "NO_COMBINATION", message };
}

export function validatePlanConstraints(plan: PlanDocument, profile: SpaceProfile): SimulationFailure[] {
  const failures: SimulationFailure[] = [];
  const notice = plan.diet.notice ?? plan.diet.decision?.notice ?? "";
  if (notice) failures.push(failureFromNotice(notice));
  const problem = menuProblem(plan, profile);
  if (problem && !failures.some(item => item.message === problem)) failures.push(failureFromNotice(problem));
  const decision = plan.diet.decision;
  const selected = decision?.options.find(option => option.id === decision.selected) ?? decision?.options[0];
  if (decision && decision.options.length > 0) {
    if (selected && decision.budget !== null) {
      if (selected.cost === null) failures.push({ code: "MISSING_PRICE", message: `已设置每日预算 ${decision.budget} 元，但当前组合缺少可核实价格。` });
      else if (selected.cost > decision.budget) failures.push({ code: "BUDGET_OVER", message: `当前组合每日约 ¥${selected.cost.toFixed(2)}，超过每日上限 ¥${decision.budget.toFixed(2)}。` });
    }
  }
  return failures;
}

function diffFrom(baseline: SimulatedMetrics | null, candidate: SimulatedMetrics | null): SimulationDiff | null {
  if (!baseline || !candidate) return null;
  return {
    dailyCost: baseline.dailyCost !== null && candidate.dailyCost !== null ? round2(candidate.dailyCost - baseline.dailyCost) : null,
    weeklyMinutes: candidate.weeklyMinutes - baseline.weeklyMinutes,
    plannedSessions: candidate.plannedSessions - baseline.plannedSessions,
  };
}

export function simulatePlanChange(profile: SpaceProfile, patch: AdjustmentPatch, options: SimulationOptions = {}): SimulationResult {
  const now = options.now ?? new Date();
  const errors = patchErrors(patch);
  if (errors.length) {
    return { status: "failed", patch, failures: errors.map(message => ({ code: "INVALID_PATCH" as const, message })), warnings: [], metrics: null, diff: null, plan: null };
  }
  const patched = applyProfilePatch(profile, patch);
  const version = (options.baselinePlan?.version ?? 0) + 1;
  const plan = buildPlan(patched, version, now, {
    market: options.market ?? null,
    ...(options.mealSummary ? { mealSummary: options.mealSummary } : {}),
    previousPlan: options.baselinePlan ?? null,
    revisionDirective: options.baselinePlan ? proposalDirective(patched, "模拟调整") : null,
    revisionRequest: options.baselinePlan ? "模拟调整" : null,
  });
  const failures = validatePlanConstraints(plan, patched);

  if (plan.diet.notice && !failures.some(item => item.message === plan.diet.notice)) {
    failures.push(failureFromNotice(plan.diet.notice));
  }
  if (!(plan.diet.decision?.options.length ?? 0) && !failures.length) {
    failures.push({ code: "NO_COMBINATION", message: "当前条件下没有可用的餐食组合。" });
  }

  const metrics = failures.length ? null : metricsFromPlan(plan);
  const warnings: string[] = [];
  if (metrics) {
    if (metrics.energy !== null && metrics.calorieRange && (metrics.energy < metrics.calorieRange.low || metrics.energy > metrics.calorieRange.high)) {
      warnings.push(`估算热量约 ${metrics.energy} kcal，不在参考区间 ${metrics.calorieRange.low}–${metrics.calorieRange.high} kcal 内。`);
    }
    if (metrics.protein !== null && metrics.proteinRange && (metrics.protein < metrics.proteinRange.low || metrics.protein > metrics.proteinRange.high)) {
      warnings.push(`估算蛋白质约 ${metrics.protein} g，不在参考区间 ${metrics.proteinRange.low}–${metrics.proteinRange.high} g 内。`);
    }
  }
  let baselineMetrics: SimulatedMetrics | null = null;
  if (options.baselinePlan) {
    const baselineProfile = options.baselineProfile ?? profile;
    const baselineValid = validatePlanConstraints(options.baselinePlan, baselineProfile).length === 0;
    baselineMetrics = baselineValid ? metricsFromPlan(options.baselinePlan) : null;
  }
  return {
    status: failures.length ? "failed" : "passed",
    patch,
    failures,
    warnings,
    metrics,
    diff: diffFrom(baselineMetrics, metrics),
    plan: failures.length ? null : plan,
  };
}

export type SimulationAttempt = {
  attempt: number;
  patch: AdjustmentPatch;
  result: SimulationResult;
};

export type SimulationBatchResult = {
  evaluated: number;
  passed: SimulationResult | null;
  attempts: SimulationAttempt[];
};

export function runSimulationAttempts(
  profile: SpaceProfile,
  patches: AdjustmentPatch[],
  options: SimulationOptions & { maxAttempts?: number } = {},
): SimulationBatchResult {
  const max = Math.min(MAX_SIMULATION_ATTEMPTS, Math.max(1, options.maxAttempts ?? MAX_SIMULATION_ATTEMPTS));
  const attempts: SimulationAttempt[] = [];
  let passed: SimulationResult | null = null;
  for (const patch of patches.slice(0, max)) {
    const result = simulatePlanChange(profile, patch, options);
    attempts.push({ attempt: attempts.length + 1, patch, result });
    if (result.status === "passed") {
      passed = result;
      break;
    }
  }
  return { evaluated: attempts.length, passed, attempts };
}

export function baselineMetricsFor(profile: SpaceProfile, options: SimulationOptions = {}): SimulatedMetrics | null {
  const plan = options.baselinePlan ?? buildPlan(profile, 1, options.now ?? new Date(), { market: options.market ?? null });
  if (validatePlanConstraints(plan, profile).length) return null;
  return metricsFromPlan(plan);
}

export function targetsAvailable(profile: SpaceProfile): boolean {
  try {
    return Boolean(buildSpaceTargets(profile).targets);
  } catch {
    return false;
  }
}
