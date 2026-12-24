import { NextResponse } from "next/server";
import { confirmAgentMemory } from "@/lib/agent-memory";
import { agentMemoryErrorResponse } from "@/lib/agent-proposal-http";
import { resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(clientKey(request, "agent-memory-confirm"), 20, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ message: "操作有点频繁，请稍等片刻再试。" }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再确认记忆。" }, { status: 401 });
    const { id } = await params;
    const memory = await confirmAgentMemory(identity, id);
    return NextResponse.json({ memory });
  } catch (error) {
    return agentMemoryErrorResponse(error);
  }
}
