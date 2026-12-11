import { NextResponse } from "next/server";
import { bearerOk } from "@/lib/auth";
import { grantConsentLater } from "@/lib/leads";

export const dynamic = "force-dynamic";

// The "free case check" form on the quiz result page posts here: { email, phone? }.
// Same auth as /api/leads. Safe to retry: a lead that already has consent is left alone.
export async function POST(req: Request) {
  if (!bearerOk(req, "LEAD_WEBHOOK_SECRET")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await grantConsentLater(body)) });
  } catch (e) {
    console.error("consent update failed", e);
    return NextResponse.json({ ok: false, error: "consent update failed" }, { status: 500 });
  }
}
