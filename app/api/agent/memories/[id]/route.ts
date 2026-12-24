import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteAgentMemory, updateAgentMemory } from "@/lib/agent-memory";
import { agentMemoryErrorResponse } from "@/lib/agent-proposal-http";
import { resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  value: z.string().trim().min(1).max(120).optional(),
  label: z.string().trim().max(200).optional(),
  layer: z.enum(["long", "period"]).optional(),
  expiresAt: z.string().trim().max(40).nullable().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(clientKey(request, "agent-memories-update"), 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ message: "操作有点频繁，请稍等片刻再试。" }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再修改长期记忆。" }, { status: 401 });
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "INVALID_MEMORY", message: "记忆内容格式不正确。" }, { status: 400 });
    const { id } = await params;
    const memory = await updateAgentMemory(identity, id, parsed.data);
    return NextResponse.json({ memory });
  } catch (error) {
    return agentMemoryErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(clientKey(request, "agent-memories-delete"), 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ message: "操作有点频繁，请稍等片刻再试。" }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再删除长期记忆。" }, { status: 401 });
    const { id } = await params;
    const deleted = await deleteAgentMemory(identity, id);
    if (!deleted) return NextResponse.json({ error: "NOT_FOUND", message: "找不到这条记忆。" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return agentMemoryErrorResponse(error);
  }
}
