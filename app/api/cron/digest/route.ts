import { NextResponse } from "next/server";
import { bearerOk } from "@/lib/auth";
import { sendDailyDigests } from "@/lib/digest";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Cron calls this every day at 20:00 UTC (21:00 or 22:00 in Spain) with
// "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  if (!bearerOk(req, "CRON_SECRET")) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const result = await sendDailyDigests();
  return NextResponse.json({ ok: true, ...result });
}
