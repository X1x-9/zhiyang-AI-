import { NextResponse } from "next/server";
import { agentProposalErrorResponse } from "@/lib/agent-proposal-http";
import { evaluateDueAdjustments, listAgentEvaluations } from "@/lib/agent-reflection";
import { resolveIdentity } from "@/lib/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const identity = await resolveIdentity();
    if (!identity) {
      return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再查看调整效果。" }, { status: 401 });
    }
    await evaluateDueAdjustments(identity);
    const evaluations = await listAgentEvaluations(identity);
    return NextResponse.json({ evaluations });
  } catch (error) {
    return agentProposalErrorResponse(error);
  }
}
