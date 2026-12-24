import { NextResponse } from "next/server";
import { AgentMemoryError } from "./agent-memory";
import { AgentProposalError } from "./agent-proposal";
import { IdentityError } from "./identity";

export function agentProposalErrorResponse(error: unknown) {
  if (error instanceof IdentityError) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE", message: "数据服务暂时不可用，请稍后重试。" }, { status: 503 });
  }
  if (error instanceof AgentProposalError) {
    const status = error.code === "NOT_FOUND"
      ? 404
      : error.code === "STORAGE_UNAVAILABLE" || error.code === "APPLY_FAILED"
        ? 503
        : error.code === "INVALID_PATCH" || error.code === "DEMO_UNSUPPORTED"
          ? 400
          : 409;
    return NextResponse.json({
      error: error.code,
      message: error.message,
      ...(error.failures.length ? { failures: error.failures } : {}),
    }, { status });
  }
  console.error("AGENT PROPOSAL ROUTE ERROR", error);
  return NextResponse.json({ error: "AGENT_PROPOSAL_FAILED", message: "操作失败，请稍后重试。" }, { status: 503 });
}

export function agentMemoryErrorResponse(error: unknown) {
  if (error instanceof IdentityError) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE", message: "数据服务暂时不可用，请稍后重试。" }, { status: 503 });
  }
  if (error instanceof AgentMemoryError) {
    const status = error.code === "NOT_FOUND" ? 404
      : error.code === "STORAGE_UNAVAILABLE" ? 503
        : error.code === "DEMO_UNSUPPORTED" || error.code === "INVALID_MEMORY" ? 400
          : 409;
    return NextResponse.json({ error: error.code, message: error.message }, { status });
  }
  console.error("AGENT MEMORY ROUTE ERROR", error);
  return NextResponse.json({ error: "AGENT_MEMORY_FAILED", message: "操作失败，请稍后重试。" }, { status: 503 });
}
