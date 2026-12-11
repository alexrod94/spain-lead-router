import { NextResponse } from "next/server";
import { grantConsentLater } from "@/lib/leads";

export const dynamic = "force-dynamic";

// The "free case check" button on the quiz result page posts here from /case-check.
// It always answers the same way, so it can't be used to find out which emails took the quiz.
export async function POST(req: Request) {
  let body: { email?: unknown; phone?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    const result = await grantConsentLater(body);
    if (result.status !== "updated") console.info("case check:", result.status);
  } catch (e) {
    console.error("case check failed", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
