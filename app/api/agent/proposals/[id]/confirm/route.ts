import { NextResponse } from "next/server";
import { confirmAgentProposal } from "@/lib/agent-proposal";
import { agentProposalErrorResponse } from "@/lib/agent-proposal-http";
import { resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(clientKey(request, "agent-proposal-confirm"), 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "操作有点频繁，请稍等片刻再试。" },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } },
    );
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) {
      return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再确认调整建议。" }, { status: 401 });
    }
    const { id } = await params;
    const result = await confirmAgentProposal(identity, id);
    return NextResponse.json({ proposal: result.proposal, planVersion: result.planVersion });
  } catch (error) {
    return agentProposalErrorResponse(error);
  }
}
