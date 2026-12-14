import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { monthKey, monthRange } from "@/lib/routing";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const eur = (cents: number) => (cents / 100).toFixed(2);

// ?type=purchases (default): every credit purchase in the month, for invoicing.
// ?type=deliveries: every lead delivered in the month.
export async function GET(req: Request) {
  if (!(await isAdmin())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? monthKey();
  const type = url.searchParams.get("type") === "deliveries" ? "deliveries" : "purchases";
  const { start, end } = monthRange(month);
  const sql = await db();

  let header: string[];
  let lines: string[];
  if (type === "purchases") {
    const rows = await sql`
      select p.*, f.company, f.email as firm_email
      from purchases p join firms f on f.id = p.firm_id
      where p.status = 'paid' and p.paid_at >= ${start} and p.paid_at < ${end}
      order by p.paid_at`;
    header = ["paid_at", "firm", "firm_email", "credits", "unit_price_eur", "discount_percent", "net_eur", "vat_eur", "total_eur", "stripe_payment", "invoiced_at"];
    lines = rows.map((r) =>
      [
        new Date(r.paid_at).toISOString(),
        r.company,
        r.firm_email,
        r.credits,
        eur(r.unit_price_cents),
        r.discount_percent,
        eur(r.net_cents),
        eur(r.vat_cents),
        eur(r.total_cents),
        r.stripe_payment_intent,
        r.invoiced_at ? new Date(r.invoiced_at).toISOString() : "",
      ]
        .map(cell)
        .join(","),
    );
  } else {
    const rows = await sql`
      select d.created_at, f.company, f.email as firm_email, l.name as lead_name, l.email as lead_email,
             l.route, l.timeline, d.status
      from deliveries d join firms f on f.id = d.firm_id join leads l on l.id = d.lead_id
      where d.created_at >= ${start} and d.created_at < ${end}
      order by f.company, d.created_at`;
    header = ["date", "firm", "firm_email", "lead_name", "lead_email", "route", "timeline", "status", "used_credit"];
    lines = rows.map((r) =>
      [
        new Date(r.created_at).toISOString(),
        r.company,
        r.firm_email,
        r.lead_name,
        r.lead_email,
        r.route,
        r.timeline,
        r.status,
        r.status === "sent" || r.status === "failed" ? "yes" : "no",
      ]
        .map(cell)
        .join(","),
    );
  }

  return new NextResponse([header.join(","), ...lines].join("\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="spain-leads-${type}-${month}.csv"`,
    },
  });
}
