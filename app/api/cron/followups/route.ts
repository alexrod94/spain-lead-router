import { NextResponse } from "next/server";
import { bearerOk } from "@/lib/auth";
import { sendFollowups } from "@/lib/followups";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Cron calls this every day at 08:00 UTC (09:00 or 10:00 in Spain) with
// "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  if (!bearerOk(req, "CRON_SECRET")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ ok: true, ...(await sendFollowups()) });
}
