import { NextResponse } from "next/server";
import { z } from "zod";
import { createUserMemory, listAgentMemories } from "@/lib/agent-memory";
import { agentMemoryErrorResponse } from "@/lib/agent-proposal-http";
import { resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  kind: z.enum(["minutes", "days", "budget", "diet", "note"]),
  value: z.string().trim().min(1).max(120),
  label: z.string().trim().max(200).optional(),
  layer: z.enum(["long", "period"]).optional(),
  expiresAt: z.string().trim().max(40).optional(),
});

export async function GET() {
  try {
    const identity = await resolveIdentity();
    if (!identity) return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再查看长期记忆。" }, { status: 401 });
    return NextResponse.json({ memories: await listAgentMemories(identity) });
  } catch (error) {
    return agentMemoryErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(clientKey(request, "agent-memories"), 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ message: "操作有点频繁，请稍等片刻再试。" }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再保存长期记忆。" }, { status: 401 });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "INVALID_MEMORY", message: "记忆内容格式不正确。" }, { status: 400 });
    const memory = await createUserMemory(identity, parsed.data);
    return NextResponse.json({ memory }, { status: 201 });
  } catch (error) {
    return agentMemoryErrorResponse(error);
  }
}
