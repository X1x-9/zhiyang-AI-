import type { Identity } from "./identity";
import { getPrisma } from "./prisma";

export const AGENT_MEMORY_KINDS = ["minutes", "days", "budget", "diet", "note"] as const;
export type AgentMemoryKind = (typeof AGENT_MEMORY_KINDS)[number];
export type AgentMemoryLayer = "long" | "period";
export type AgentMemoryStatus = "pending" | "active" | "rejected" | "expired";
export const MAX_AGENT_MEMORIES = 24;

export type AgentMemoryDTO = {
  id: string;
  kind: AgentMemoryKind;
  value: string;
  label: string;
  layer: AgentMemoryLayer;
  status: AgentMemoryStatus;
  source: "user" | "proposal";
  evidence: string;
  expiresAt: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentMemoryBrief = { id: string; kind: string; value: string; label: string; layer: string; expiresAt: string | null };

export type AgentMemoryErrorCode =
  | "DEMO_UNSUPPORTED" | "INVALID_MEMORY" | "TOO_MANY" | "NOT_FOUND" | "NOT_PENDING"
  | "INVALID_TRANSITION" | "EXPIRED" | "STORAGE_UNAVAILABLE";

export class AgentMemoryError extends Error {
  code: AgentMemoryErrorCode;
  constructor(code: AgentMemoryErrorCode, message: string) {
    super(message);
    this.name = "AgentMemoryError";
    this.code = code;
  }
}

const DIET_LABELS: Record<string, string> = {
  balanced: "家常均衡", takeout: "外食省事", protein: "蛋白质优先", vegetarian: "素食", light: "清淡少油",
};
const EXCLUSIVE_KINDS = new Set<string>(["minutes", "days", "budget", "diet"]);

export function defaultMemoryLabel(kind: AgentMemoryKind, value: string): string {
  if (kind === "minutes") return `训练时长偏好：${value} 分钟`;
  if (kind === "days") return `每周训练天数：${value} 天`;
  if (kind === "budget") return `每日预算：${value} 元`;
  if (kind === "diet") return `饮食偏好：${DIET_LABELS[value] ?? value}`;
  return `备注：${value}`;
}

export function normalizeMemoryValue(rawKind: unknown, rawValue: unknown): { kind: AgentMemoryKind; value: string } | { error: string } {
  const kindText = typeof rawKind === "string" ? rawKind : "";
  if (!(AGENT_MEMORY_KINDS as readonly string[]).includes(kindText)) {
    return { error: "只支持 minutes / days / budget / diet / note；忌口与过敏不走策略记忆。" };
  }
  const kind = kindText as AgentMemoryKind;
  const value = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!value) return { error: "记忆内容不能为空。" };
  if (kind === "minutes" && !["15", "25", "40"].includes(value)) return { error: "训练时长只能是 15 / 25 / 40 分钟。" };
  if (kind === "days" && !["2", "3", "4", "5"].includes(value)) return { error: "每周训练天数只能是 2–5 天。" };
  if (kind === "budget" && (!/^\d{1,4}(?:\.\d{1,2})?$/.test(value) || Number(value) > 1000)) return { error: "每日预算需为 0–1000 元的数字。" };
  if (kind === "diet" && !Object.hasOwn(DIET_LABELS, value)) return { error: "饮食偏好不在可选范围。" };
  if (kind === "note" && value.length > 120) return { error: "备注最多 120 个字。" };
  return { kind, value };
}

function normalizeLayer(rawLayer: unknown, rawExpiresAt: unknown, now: Date): { layer: AgentMemoryLayer; expiresAt: Date | null } | { error: string } {
  const layer = rawLayer === undefined || rawLayer === null ? "long" : rawLayer;
  if (layer !== "long" && layer !== "period") return { error: "记忆有效期只支持 long 或 period。" };
  if (layer === "long") return { layer: "long", expiresAt: null };
  if (typeof rawExpiresAt !== "string" || !rawExpiresAt.trim()) return { error: "周期记忆需要 expiresAt。" };
  const expiresAt = new Date(rawExpiresAt);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) return { error: "expiresAt 需要是未来时间。" };
  return { layer: "period", expiresAt };
}

type MemoryRow = {
  id: string; profileId: string; kind: string; value: string; label: string; layer: string; status: string;
  source: string; evidence: string; expiresAt: Date | null; confirmedAt: Date | null; createdAt: Date; updatedAt: Date;
};

function toDTO(row: MemoryRow): AgentMemoryDTO {
  return {
    id: row.id, kind: row.kind as AgentMemoryKind, value: row.value, label: row.label,
    layer: row.layer as AgentMemoryLayer, status: row.status as AgentMemoryStatus,
    source: row.source === "proposal" ? "proposal" : "user", evidence: row.evidence,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export function toMemoryBrief(list: AgentMemoryDTO[]): AgentMemoryBrief[] {
  return list.map(item => ({ id: item.id, kind: item.kind, value: item.value, label: item.label, layer: item.layer, expiresAt: item.expiresAt }));
}

async function expireOverdue(profileId: string, now: Date) {
  await getPrisma().agentMemory.updateMany({
    where: { profileId, status: { in: ["active", "pending"] }, expiresAt: { lt: now } },
    data: { status: "expired" },
  }).catch(() => null);
}

export async function listAgentMemories(identity: Identity, options: { now?: Date } = {}): Promise<AgentMemoryDTO[]> {
  if (identity.kind !== "user") return [];
  const now = options.now ?? new Date();
  try {
    await expireOverdue(identity.profileId, now);
    const rows = await getPrisma().agentMemory.findMany({
      where: { profileId: identity.profileId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map(toDTO);
  } catch {
    return [];
  }
}

export async function activeStrategyMemories(identity: Identity, now = new Date()): Promise<AgentMemoryDTO[]> {
  if (identity.kind !== "user") return [];
  try {
    await expireOverdue(identity.profileId, now);
    const rows = await getPrisma().agentMemory.findMany({
      where: { profileId: identity.profileId, status: "active" },
      orderBy: { createdAt: "desc" },
      take: MAX_AGENT_MEMORIES,
    });
    return rows.map(toDTO);
  } catch {
    return [];
  }
}

export type CreateMemoryInput = {
  kind: unknown; value: unknown; label?: string; layer?: unknown; expiresAt?: unknown; evidence?: string;
  now?: Date;
};

export async function createUserMemory(identity: Identity, input: CreateMemoryInput): Promise<AgentMemoryDTO> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持保存长期策略记忆；登录后可用。");
  const now = input.now ?? new Date();
  const normalized = normalizeMemoryValue(input.kind, input.value);
  if ("error" in normalized) throw new AgentMemoryError("INVALID_MEMORY", normalized.error);
  const layerResult = normalizeLayer(input.layer, input.expiresAt, now);
  if ("error" in layerResult) throw new AgentMemoryError("INVALID_MEMORY", layerResult.error);
  const prisma = getPrisma();
  try {
    await expireOverdue(identity.profileId, now);
    const count = await prisma.agentMemory.count({ where: { profileId: identity.profileId, status: { in: ["active", "pending"] } } });
    if (count >= MAX_AGENT_MEMORIES) throw new AgentMemoryError("TOO_MANY", `长期记忆最多 ${MAX_AGENT_MEMORIES} 条，请先删除不用的。`);
    const row = await prisma.$transaction(async tx => {
      if (EXCLUSIVE_KINDS.has(normalized.kind)) {
        await tx.agentMemory.updateMany({ where: { profileId: identity.profileId, kind: normalized.kind, status: "active" }, data: { status: "expired" } });
      }
      return tx.agentMemory.create({
        data: {
          profileId: identity.profileId, kind: normalized.kind, value: normalized.value,
          label: (input.label ?? "").trim().slice(0, 200) || defaultMemoryLabel(normalized.kind, normalized.value),
          layer: layerResult.layer, status: "active", source: "user",
          evidence: (input.evidence ?? "").trim().slice(0, 500),
          expiresAt: layerResult.expiresAt, confirmedAt: now,
        },
      });
    });
    return toDTO(row);
  } catch (error) {
    if (error instanceof AgentMemoryError) throw error;
    console.error("AGENT MEMORY CREATE ERROR", error);
    throw new AgentMemoryError("STORAGE_UNAVAILABLE", "暂时无法保存长期记忆，请稍后重试。");
  }
}

export async function proposeAgentMemory(identity: Identity, input: CreateMemoryInput): Promise<AgentMemoryDTO> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持保存长期策略记忆；登录后可用。");
  const now = input.now ?? new Date();
  const normalized = normalizeMemoryValue(input.kind, input.value);
  if ("error" in normalized) throw new AgentMemoryError("INVALID_MEMORY", normalized.error);
  const layerResult = normalizeLayer(input.layer, input.expiresAt, now);
  if ("error" in layerResult) throw new AgentMemoryError("INVALID_MEMORY", layerResult.error);
  const prisma = getPrisma();
  try {
    await expireOverdue(identity.profileId, now);
    const existing = await prisma.agentMemory.findFirst({
      where: { profileId: identity.profileId, kind: normalized.kind, value: normalized.value, status: "pending" },
    });
    if (existing) return toDTO(existing);
    const count = await prisma.agentMemory.count({ where: { profileId: identity.profileId, status: { in: ["active", "pending"] } } });
    if (count >= MAX_AGENT_MEMORIES) throw new AgentMemoryError("TOO_MANY", `长期记忆最多 ${MAX_AGENT_MEMORIES} 条，请先删除不用的。`);
    const row = await prisma.$transaction(async tx => {
      if (EXCLUSIVE_KINDS.has(normalized.kind)) {
        await tx.agentMemory.updateMany({ where: { profileId: identity.profileId, kind: normalized.kind, status: "pending" }, data: { status: "rejected" } });
      }
      return tx.agentMemory.create({
        data: {
          profileId: identity.profileId, kind: normalized.kind, value: normalized.value,
          label: (input.label ?? "").trim().slice(0, 200) || defaultMemoryLabel(normalized.kind, normalized.value),
          layer: layerResult.layer, status: "pending", source: "proposal",
          evidence: (input.evidence ?? "").trim().slice(0, 500), expiresAt: layerResult.expiresAt, confirmedAt: null,
        },
      });
    });
    return toDTO(row);
  } catch (error) {
    if (error instanceof AgentMemoryError) throw error;
    console.error("AGENT MEMORY PROPOSE ERROR", error);
    throw new AgentMemoryError("STORAGE_UNAVAILABLE", "暂时无法保存记忆建议，请稍后重试。");
  }
}

export async function confirmAgentMemory(identity: Identity, memoryId: string, options: { now?: Date } = {}): Promise<AgentMemoryDTO> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持确认记忆。");
  const now = options.now ?? new Date();
  const prisma = getPrisma();
  const row = await prisma.agentMemory.findFirst({ where: { id: memoryId, profileId: identity.profileId } }).catch(() => null);
  if (!row) throw new AgentMemoryError("NOT_FOUND", "找不到这条记忆。");
  if (row.status !== "pending") throw new AgentMemoryError("NOT_PENDING", "这条记忆已经处理过或已失效。");
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
    await prisma.agentMemory.update({ where: { id: row.id }, data: { status: "expired" } }).catch(() => null);
    throw new AgentMemoryError("EXPIRED", "这条记忆已过期。");
  }
  const updated = await prisma.$transaction(async tx => {
    if (EXCLUSIVE_KINDS.has(row.kind)) {
      await tx.agentMemory.updateMany({
        where: { profileId: identity.profileId, kind: row.kind, status: "active", id: { not: row.id } },
        data: { status: "expired" },
      });
    }
    return tx.agentMemory.update({ where: { id: row.id }, data: { status: "active", confirmedAt: now } });
  });
  return toDTO(updated);
}

export async function rejectAgentMemory(identity: Identity, memoryId: string): Promise<AgentMemoryDTO> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持处理记忆。");
  const prisma = getPrisma();
  const row = await prisma.agentMemory.findFirst({ where: { id: memoryId, profileId: identity.profileId } }).catch(() => null);
  if (!row) throw new AgentMemoryError("NOT_FOUND", "找不到这条记忆。");
  if (row.status !== "pending") throw new AgentMemoryError("NOT_PENDING", "这条记忆已经处理过或已失效。");
  const updated = await prisma.agentMemory.update({ where: { id: row.id }, data: { status: "rejected" } });
  return toDTO(updated);
}

export async function updateAgentMemory(
  identity: Identity,
  memoryId: string,
  patch: { value?: unknown; label?: string; layer?: unknown; expiresAt?: unknown },
  options: { now?: Date } = {},
): Promise<AgentMemoryDTO> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持修改记忆。");
  const now = options.now ?? new Date();
  const prisma = getPrisma();
  const row = await prisma.agentMemory.findFirst({ where: { id: memoryId, profileId: identity.profileId } }).catch(() => null);
  if (!row) throw new AgentMemoryError("NOT_FOUND", "找不到这条记忆。");
  if (row.status === "rejected" || row.status === "expired") throw new AgentMemoryError("INVALID_TRANSITION", "已拒绝或已过期的记忆不能再修改。");
  const valueResult = patch.value !== undefined ? normalizeMemoryValue(row.kind, patch.value) : { kind: row.kind as AgentMemoryKind, value: row.value };
  if ("error" in valueResult) throw new AgentMemoryError("INVALID_MEMORY", valueResult.error);
  const layerSource = patch.layer !== undefined ? patch.layer : row.layer;
  const expirySource = patch.expiresAt !== undefined ? patch.expiresAt : row.layer === "period" && row.expiresAt ? row.expiresAt.toISOString() : undefined;
  const layerResult = normalizeLayer(layerSource, expirySource, now);
  if ("error" in layerResult) throw new AgentMemoryError("INVALID_MEMORY", layerResult.error);
  const nextLabel = patch.label !== undefined
    ? patch.label.trim().slice(0, 200)
    : patch.value !== undefined ? defaultMemoryLabel(valueResult.kind, valueResult.value) : row.label;
  const updated = await prisma.agentMemory.update({
    where: { id: row.id },
    data: { value: valueResult.value, label: nextLabel, layer: layerResult.layer, expiresAt: layerResult.expiresAt },
  });
  return toDTO(updated);
}

export async function deleteAgentMemory(identity: Identity, memoryId: string): Promise<boolean> {
  if (identity.kind !== "user") throw new AgentMemoryError("DEMO_UNSUPPORTED", "演示模式不支持删除记忆。");
  const result = await getPrisma().agentMemory.deleteMany({ where: { id: memoryId, profileId: identity.profileId } });
  return result.count > 0;
}

// Called after a proposal is confirmed: the user has explicitly accepted this strategy.
export async function recordConfirmedStrategyMemory(
  identity: Identity,
  patch: Record<string, string | undefined>,
  reason: string,
  now = new Date(),
): Promise<number> {
  if (identity.kind !== "user") return 0;
  const prisma = getPrisma();
  let saved = 0;
  for (const key of ["minutes", "days", "budget", "diet"] as const) {
    const raw = patch[key];
    if (raw === undefined) continue;
    const normalized = normalizeMemoryValue(key, raw);
    if ("error" in normalized) continue;
    try {
      await prisma.$transaction(async tx => {
        await tx.agentMemory.updateMany({ where: { profileId: identity.profileId, kind: key, status: "active" }, data: { status: "expired" } });
        await tx.agentMemory.create({
          data: {
            profileId: identity.profileId, kind: key, value: normalized.value,
            label: defaultMemoryLabel(key, normalized.value), layer: "long", status: "active", source: "proposal",
            evidence: `确认调整建议：${reason}`.slice(0, 500), confirmedAt: now,
          },
        });
      });
      saved++;
    } catch (error) {
      console.error("AGENT MEMORY RECORD ERROR", error);
    }
  }
  return saved;
}
