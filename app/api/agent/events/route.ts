import { NextResponse } from "next/server";
import { z } from "zod";
import { AGENT_EVENT_TYPES, runAgentEventCheck } from "@/lib/agent-events";
import { agentProposalErrorResponse } from "@/lib/agent-proposal-http";
import { resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ type: z.enum(AGENT_EVENT_TYPES) });

export async function POST(request: Request) {
  const limited = rateLimit(clientKey(request, "agent-events"), 30, 60_000);
  if (!limited.ok) {
    return NextResponse.json({ message: "操作有点频繁，请稍等片刻再试。" }, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) {
      return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再处理事件。" }, { status: 401 });
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "INVALID_EVENT", message: "事件类型不正确。" }, { status: 400 });
    }
    const assessment = await runAgentEventCheck(identity, parsed.data.type);
    return NextResponse.json({ assessment });
  } catch (error) {
    return agentProposalErrorResponse(error);
  }
}
