import { appUrl, money } from "./config";
import { db } from "./db";
import { notifyAdmin, sendMail, statementEmail } from "./email";
import { billableRows, monthLabel, monthSummary, purchaseTotals } from "./billing";

// Emails each firm a summary of the leads it received in the month (firms prepay with
// credits, so there is nothing to pay here). Safe to run twice: firms already emailed
// for that month are skipped.
export async function sendMonthlyStatements(month: string, opts: { firmId?: string; force?: boolean } = {}) {
  const sql = await db();
  const summary = await monthSummary(month);
  const label = monthLabel(month);
  const sent: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const s of summary) {
    if (opts.firmId && s.firm.id !== opts.firmId) continue;
    if (s.billable === 0) continue;
    if (s.statement?.emailed_at && !opts.force) {
      skipped.push(s.firm.company);
      continue;
    }
    const rows = await billableRows(s.firm.id, month);
    try {
      const { subject, html } = statementEmail(s.firm, label, rows.map((r) => ({ ...r, date: new Date(r.date) })));
      await sendMail({ to: s.firm.email, subject, html });
      await sql`
        insert into statements (firm_id, month, lead_count, amount_cents, emailed_at)
        values (${s.firm.id}, ${month}, ${s.billable}, ${s.amount_cents}, now())
        on conflict (firm_id, month) do update
          set lead_count = excluded.lead_count, amount_cents = excluded.amount_cents, emailed_at = now()`;
      sent.push(s.firm.company);
    } catch (e) {
      failed.push(`${s.firm.company}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (!opts.firmId) {
    const t = await purchaseTotals(month);
    await notifyAdmin(
      `Monthly summary for ${label}`,
      [
        `Lead summaries sent to firms: ${sent.length}. Already sent before: ${skipped.length}. Failed: ${failed.length}.`,
        `Credit sales in ${label}: <b>${money(t.total_cents)}</b> from ${t.count} purchase${t.count === 1 ? "" : "s"}.`,
        t.uninvoiced > 0 ? `<b>${t.uninvoiced}</b> paid purchase${t.uninvoiced === 1 ? " is" : "s are"} still waiting for an invoice.` : "Every paid purchase is marked invoiced.",
        ...failed.map((f) => `Failed: ${f}`),
      ],
      { label: "Open billing", href: `${appUrl()}/admin/billing?month=${month}` },
    );
  }
  return { sent, skipped, failed };
}
