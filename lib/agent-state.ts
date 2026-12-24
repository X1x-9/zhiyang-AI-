import { activeStrategyMemories, toMemoryBrief, type AgentMemoryBrief } from "./agent-memory";
import { chinaDateKey, chinaWeekStart, listDemoSessionMeals } from "./demo-data";
import type { WeightEntry } from "./dashboard";
import type { Identity } from "./identity";
import { budgetOf } from "./meal-planner";
import type { PlanDocument } from "./plan-engine";
import {
  PLANS_WINDOW_DAYS, planMealRecordFromDemo, summarizeMeals,
  type PlanMealRecord, type PlanMealSummary, type PlanMealType,
} from "./plan-context";
import { getPrisma } from "./prisma";
import { loadProfile } from "./profile-read";
import { getPlanState } from "./plan-store";
import { pricesFor } from "./retail-crawler";
import { buildSpaceTargets, type SpaceProfile, type SpaceTargets } from "./space";
import { summarizeTraining, type MealFeedback, type TrainingFeedback } from "./behavior-signals";
import { isWorkoutComplete, type WorkoutRecord } from "./workout";
import { listWorkoutRecords } from "./workout-store";
import { listWeightEntries } from "./weight-store";

export const AGENT_WORKOUT_WINDOW_DAYS = 7;

export type AgentStateSnapshot = {
  generatedAt: string;
  todayKey: string;
  weekStartKey: string;
  demo: boolean;
  profile: {
    hasProfile: boolean;
    name: string;
    goal: string;
    diet: string;
    city: string | null;
    budget: number | null;
    minutes: string;
    days: string;
    equipment: string[];
  };
  targets: SpaceTargets | null;
  targetsReason: string | null;
  plan: {
    hasActivePlan: boolean;
    activeVersion: number | null;
    plannedSessions: number;
    plannedMinutes: number[];
    plannedTotalMinutes: number;
    plannedWeekdays: string[];
  };
  meals: { windowDays: number; summary: PlanMealSummary };
  workouts: {
    windowDays: number;
    fromKey: string;
    toKey: string;
    records: number;
    recordedDays: number;
    completedSessions: number;
    partialSessions: number;
    untouchedSessions: number;
    plannedSessions: number;
    completionRate: number | null;
  };
  weights: { latest: { dateKey: string; kg: number } | null; change7d: number | null };
  behavior: {
    replacedFoods: { food: string; count: number }[];
    campusChoices: number;
    shorterTrainingHint: TrainingFeedback | null;
  };
  price: { area: string; date: string; source: string } | null;
  memories: AgentMemoryBrief[];
  notes: string[];
};

export type AgentStateInput = {
  profile: SpaceProfile | null;
  plan: PlanDocument | null;
  meals: PlanMealRecord[];
  workouts: WorkoutRecord[];
  weights: WeightEntry[];
  feedback?: MealFeedback | null;
  price?: { area: string; date: string; source: string } | null;
  memories?: AgentMemoryBrief[];
  now?: Date;
  demo?: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function shiftDateKey(key: string, days: number) {
  return new Date(Date.parse(key + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

export function buildAgentStateSnapshot(input: AgentStateInput): AgentStateSnapshot {
  const now = input.now ?? new Date();
  const todayKey = chinaDateKey(now);
  const weekStartKey = chinaDateKey(chinaWeekStart(now));
  const fromKey = shiftDateKey(todayKey, -(AGENT_WORKOUT_WINDOW_DAYS - 1));
  const profile = input.profile;
  const targetsResult = profile ? buildSpaceTargets(profile) : { targets: null, reason: null };
  const targets = targetsResult.targets;
  const mealSummary = summarizeMeals(input.meals, targets, PLANS_WINDOW_DAYS);

  const sessions = input.plan?.movement.sessions ?? [];
  const plannedMinutes = [...new Set(sessions.map(session => session.minutes))].sort((a, b) => a - b);
  const plannedTotalMinutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
  const plannedSessions = sessions.length;

  const windowWorkouts = input.workouts.filter(record => record.dateKey >= fromKey && record.dateKey <= todayKey);
  let completedSessions = 0, partialSessions = 0, untouchedSessions = 0;
  const recordedDays = new Set<string>();
  for (const record of windowWorkouts) {
    const any = record.steps.some(Boolean);
    const done = record.completedAt !== null || isWorkoutComplete(record.steps);
    if (done) completedSessions++;
    else if (any) partialSessions++;
    else untouchedSessions++;
    if (any || done) recordedDays.add(record.dateKey);
  }
  const completionRate = plannedSessions > 0 ? Math.round((completedSessions / plannedSessions) * 100) / 100 : null;

  const datedWeights = [...input.weights]
    .filter(entry => entry.dateKey <= todayKey)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const latestWeight = datedWeights.at(-1) ?? null;
  const weekAgoKey = shiftDateKey(todayKey, -7);
  const olderWeight = [...datedWeights].reverse().find(entry => entry.dateKey <= weekAgoKey) ?? null;
  const change7d = latestWeight && olderWeight ? round1(latestWeight.kg - olderWeight.kg) : null;

  const notes: string[] = [];
  if (!profile) notes.push("尚未保存个人资料；不推断饮食或训练情况。");
  if (!input.plan) notes.push("当前没有已启用的计划；训练计划对比留空。");
  notes.push("只有已确认的餐食记录和已打卡的训练步骤参与分析；未记录餐食不视为没吃，未打卡不视为没运动。");

  return {
    generatedAt: now.toISOString(),
    todayKey,
    weekStartKey,
    demo: Boolean(input.demo),
    profile: {
      hasProfile: Boolean(profile),
      name: profile?.name ?? "",
      goal: profile?.goal ?? "",
      diet: profile?.diet ?? "",
      city: profile?.city.trim() || null,
      budget: profile ? budgetOf(profile) : null,
      minutes: profile?.minutes ?? "",
      days: profile?.days ?? "",
      equipment: [...(profile?.equipment ?? [])],
    },
    targets,
    targetsReason: targetsResult.reason,
    plan: {
      hasActivePlan: Boolean(input.plan),
      activeVersion: input.plan?.version ?? null,
      plannedSessions,
      plannedMinutes,
      plannedTotalMinutes,
      plannedWeekdays: sessions.map(session => session.day),
    },
    meals: { windowDays: PLANS_WINDOW_DAYS, summary: mealSummary },
    workouts: {
      windowDays: AGENT_WORKOUT_WINDOW_DAYS,
      fromKey,
      toKey: todayKey,
      records: windowWorkouts.length,
      recordedDays: recordedDays.size,
      completedSessions,
      partialSessions,
      untouchedSessions,
      plannedSessions,
      completionRate,
    },
    weights: {
      latest: latestWeight ? { dateKey: latestWeight.dateKey, kg: latestWeight.kg } : null,
      change7d,
    },
    behavior: {
      replacedFoods: (input.feedback?.removed ?? []).map(item => ({ food: item.food, count: item.count })),
      campusChoices: input.feedback?.campusChoices ?? 0,
      shorterTrainingHint: profile ? summarizeTraining(windowWorkouts, profile.minutes, todayKey) : null,
    },
    price: input.price ?? null,
    memories: input.memories ?? [],
    notes,
  };
}

async function loadRecentMeals(identity: Identity, now: Date): Promise<PlanMealRecord[]> {
  const cutoff = new Date(now.getTime() - PLANS_WINDOW_DAYS * 86400000);
  if (identity.kind === "demo") {
    return listDemoSessionMeals(identity.sessionId)
      .filter(meal => meal.status === "CONFIRMED" && new Date(meal.eatenAt).getTime() >= cutoff.getTime())
      .map(meal => planMealRecordFromDemo(meal));
  }
  const rows = await getPrisma().mealRecord.findMany({
    where: { profileId: identity.profileId, status: "CONFIRMED", eatenAt: { gte: cutoff } },
    select: { title: true, mealType: true, eatenAt: true, estimatedKcal: true, proteinG: true, carbsG: true, fatG: true },
    orderBy: { eatenAt: "desc" },
    take: 50,
  });
  return rows.map(row => ({
    title: row.title,
    mealType: row.mealType as PlanMealType,
    eatenAt: row.eatenAt,
    kcal: row.estimatedKcal,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
  }));
}

export async function loadAgentState(identity: Identity, now = new Date()): Promise<AgentStateSnapshot> {
  const todayKey = chinaDateKey(now);
  const fromKey = shiftDateKey(todayKey, -(AGENT_WORKOUT_WINDOW_DAYS - 1));
  const [profile, planState, workouts, weights] = await Promise.all([
    loadProfile(identity).catch(() => null),
    getPlanState(identity).catch(() => null),
    listWorkoutRecords(identity, fromKey, todayKey).catch(() => []),
    listWeightEntries(identity).catch(() => []),
  ]);
  const meals = await loadRecentMeals(identity, now).catch(() => []);
  const memories = toMemoryBrief(await activeStrategyMemories(identity, now));
  const activePlan = planState?.activePlan ?? null;
  const city = profile?.city.trim();
  const priceBook = city && activePlan ? await pricesFor(city).catch(() => null) : null;
  return buildAgentStateSnapshot({
    profile,
    plan: activePlan,
    meals,
    workouts,
    weights,
    feedback: planState?.feedback ?? null,
    price: priceBook ? { area: priceBook.area, date: priceBook.date, source: priceBook.source } : null,
    memories,
    now,
    demo: identity.kind === "demo",
  });
}
