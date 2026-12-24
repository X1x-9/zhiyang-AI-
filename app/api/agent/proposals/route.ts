import { NextResponse } from "next/server";
import { z } from "zod";
import { listAgentProposals, proposePlanUpdate } from "@/lib/agent-proposal";
import { agentProposalErrorResponse } from "@/lib/agent-proposal-http";
import { IdentityError, resolveIdentity } from "@/lib/identity";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  minutes: z.enum(["15", "25", "40"]).optional(),
  days: z.enum(["2", "3", "4", "5"]).optional(),
  budget: z.string().trim().max(8).optional(),
  diet: z.enum(["balanced", "takeout", "protein", "vegetarian", "light"]).optional(),
}).strict();

const bodySchema = z.object({
  patch: patchSchema,
  reason: z.string().trim().min(1).max(500),
  rationale: z.string().trim().max(1000).optional(),
  targetGoal: z.string().trim().max(200).optional(),
  observationDays: z.number().int().min(1).max(30).optional(),
});

export async function GET() {
  try {
    const identity = await resolveIdentity();
    if (!identity) {
      return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再查看调整建议。" }, { status: 401 });
    }
    const proposals = await listAgentProposals(identity);
    return NextResponse.json({ proposals });
  } catch (error) {
    if (error instanceof IdentityError) return agentProposalErrorResponse(error);
    return agentProposalErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(clientKey(request, "agent-proposals"), 10, 60_000);
  if (!limited.ok) {
    return NextResponse.json(
      { message: "操作有点频繁，请稍等片刻再试。" },
      { status: 429, headers: { "Retry-After": String(limited.retryAfter) } },
    );
  }
  try {
    const identity = await resolveIdentity();
    if (!identity) {
      return NextResponse.json({ error: "AUTH_REQUIRED", message: "请先登录后再创建调整建议。" }, { status: 401 });
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "INVALID_PATCH", message: "建议内容格式不正确。" }, { status: 400 });
    }
    const proposal = await proposePlanUpdate(identity, parsed.data);
    return NextResponse.json({ proposal }, { status: 201 });
  } catch (error) {
    return agentProposalErrorResponse(error);
  }
}
