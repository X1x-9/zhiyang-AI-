import { NextResponse } from "next/server";
import { endDemoSession, startDemoSession } from "@/lib/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function POST() {
  try {
    await startDemoSession();
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    console.error("DEMO SESSION ERROR", error);
    return NextResponse.json({ error: "DEMO_UNAVAILABLE", message: "演示沙盒暂时不可用，请稍后再试。" }, { status: 503, headers });
  }
}

export async function DELETE() {
  try {
    await endDemoSession();
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    console.error("DEMO SESSION CLEAR ERROR", error);
    return NextResponse.json({ error: "DEMO_CLEAR_FAILED" }, { status: 500, headers });
  }
}