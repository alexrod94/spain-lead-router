import { money } from "@/lib/config";
import { db, type Purchase } from "@/lib/db";
import { monthLabel, monthSummary, purchaseTotals } from "@/lib/billing";
import { monthKey, monthRange } from "@/lib/routing";
import { resolveDispute, sendStatementNow, setPurchaseInvoiced } from "../../actions";

export const dynamic = "force-dynamic";

function recentMonths(n = 12): string[] {
  const now = new Date();
  return Array.from({ length: n }, (_, i) => monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
}

const purchaseClass: Record<Purchase["status"], string> = { paid: "ok", pending: "warn", failed: "bad", expired: "muted" };

export default async function BillingPage(props: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await props.searchParams;
  const month = searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month) ? searchParams.month : monthKey();
  const { start, end } = monthRange(month);
  const sql = await db();
  const [summary, totals, purchases, uninvoiced, disputes] = await Promise.all([
    monthSummary(month),
    purchaseTotals(month),
    sql<(Purchase & { company: string; email: string })[]>`
      select p.*, f.company, f.email from purchases p join firms f on f.id = p.firm_id
      where p.created_at >= ${start} and p.created_at < ${end} and p.status <> 'expired'
      order by p.created_at desc`,
    sql<(Purchase & { company: string; email: string })[]>`
      select p.*, f.company, f.email from purchases p join firms f on f.id = p.firm_id
      where p.status = 'paid' and p.invoiced_at is null and (p.paid_at < ${start} or p.paid_at >= ${end})
      order by p.paid_at`,
    sql<{ id: string; created_at: Date; disputed_at: Date; dispute_reason: string; company: string; lead_name: string; lead_email: string; lead_phone: string }[]>`
      select d.id, d.created_at, d.disputed_at, d.dispute_reason, f.company, l.name as lead_name, l.email as lead_email, l.phone as lead_phone
      from deliveries d join firms f on f.id = d.firm_id join leads l on l.id = d.lead_id
      where d.status = 'disputed' order by d.disputed_at`,
  ]);

  const PurchaseRows = ({ rows }: { rows: (Purchase & { company: string; email: string })[] }) => (
    <>
      {rows.map((p) => (
        <tr key={p.id}>
          <td className="small">{new Date(p.paid_at ?? p.created_at).toISOString().slice(0, 10)}</td>
          <td><b>{p.company}</b><div className="small muted">{p.email}</div></td>
          <td className="num">{p.credits}</td>
          <td className="num">
            {money(p.total_cents)}
            {p.vat_cents ? <div className="small muted">{money(p.net_cents)} + VAT {money(p.vat_cents)}</div> : null}
          </td>
          <td>
            <span className={`pill ${purchaseClass[p.status]}`}>{p.status}</span>
            {p.stripe_payment_intent ? (
              <div className="small">
                <a href={`https://dashboard.stripe.com/payments/${p.stripe_payment_intent}`} target="_blank" rel="noreferrer">Stripe</a>
              </div>
            ) : null}
          </td>
          <td>
            {p.status !== "paid" ? null : p.invoiced_at ? (
              <form action={setPurchaseInvoiced} className="row">
                <span className="pill ok">Invoiced {new Date(p.invoiced_at).toISOString().slice(0, 10)}</span>
                <input type="hidden" name="purchase_id" value={p.id} />
                <input type="hidden" name="undo" value="1" />
                <button className="ghost small" type="submit">Undo</button>
              </form>
            ) : (
              <form action={setPurchaseInvoiced}>
                <input type="hidden" name="purchase_id" value={p.id} />
                <button className="small" type="submit">Mark invoiced</button>
              </form>
            )}
          </td>
        </tr>
      ))}
    </>
  );

  return (
    <>
      <h1>Billing</h1>
      <form className="row" style={{ marginBottom: 14 }}>
        <label style={{ flexDirection: "row", alignItems: "center" }}>
          Month
          <select id="month" name="month" defaultValue={month}>
            {recentMonths().map((m) => (
              <option key={m} value={m}>{monthLabel(m)}</option>
            ))}
          </select>
        </label>
        <button className="ghost" type="submit">Show</button>
        <a className="btn ghost" href={`/api/billing/export?month=${month}&type=purchases`}>Purchases CSV</a>
        <a className="btn ghost" href={`/api/billing/export?month=${month}&type=deliveries`}>Deliveries CSV</a>
      </form>

      <p>
        <b>{money(totals.total_cents)}</b> in credit sales in {monthLabel(month)} ({totals.count} purchase{totals.count === 1 ? "" : "s"}, {totals.credits} credits
        {totals.vat_cents ? `, of which VAT ${money(totals.vat_cents)}` : ""}). Firms pay up front in Stripe; you send the invoice and mark it here.
      </p>

      <h2>Credit purchases</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Date</th><th>Firm</th><th className="num">Credits</th><th className="num">Paid</th><th>Status</th><th>Invoice</th></tr>
          </thead>
          <tbody>
            {purchases.length === 0 ? <tr><td colSpan={6} className="muted">No purchases in this month.</td></tr> : null}
            <PurchaseRows rows={purchases} />
          </tbody>
        </table>
      </div>

      {uninvoiced.length > 0 ? (
        <>
          <h2>Still to invoice from other months</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Paid</th><th>Firm</th><th className="num">Credits</th><th className="num">Paid</th><th>Status</th><th>Invoice</th></tr>
              </thead>
              <tbody>
                <PurchaseRows rows={uninvoiced} />
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <h2>Leads used by firm</h2>
      <p className="muted small">Each firm gets a summary of its leads on the 1st of the following month at 09:00 UTC.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Firm</th>
              <th className="num">Leads</th>
              <th className="num">Open disputes</th>
              <th className="num">Refunded</th>
              <th className="num">Credits left</th>
              <th>Monthly summary</th>
            </tr>
          </thead>
          <tbody>
            {summary.length === 0 ? <tr><td colSpan={6} className="muted">No deliveries in this month.</td></tr> : null}
            {summary.map((s) => (
              <tr key={s.firm.id}>
                <td><b>{s.firm.company}</b><div className="small muted">{s.firm.email}</div></td>
                <td className="num">{s.billable}</td>
                <td className="num">{s.disputed}</td>
                <td className="num">{s.credited}</td>
                <td className="num">{s.firm.credits}</td>
                <td>
                  {s.statement?.emailed_at ? (
                    <span className="pill ok">Sent {new Date(s.statement.emailed_at).toISOString().slice(0, 10)}</span>
                  ) : (
                    <span className="pill muted">Not sent</span>
                  )}
                  <form action={sendStatementNow} style={{ marginTop: 6 }}>
                    <input type="hidden" name="firm_id" value={s.firm.id} />
                    <input type="hidden" name="month" value={month} />
                    <button className="ghost small" type="submit" disabled={s.billable === 0}>
                      {s.statement?.emailed_at ? "Send again" : "Send now"}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Open disputes</h2>
      <p className="muted small">Refund the credit only when the contact details are fake. A lead that doesn't answer still counts.</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Reported</th><th>Firm</th><th>Lead</th><th>Reason</th><th>Decision</th></tr>
          </thead>
          <tbody>
            {disputes.length === 0 ? <tr><td colSpan={5} className="muted">No open disputes.</td></tr> : null}
            {disputes.map((d) => (
              <tr key={d.id}>
                <td className="small">{new Date(d.disputed_at).toISOString().slice(0, 10)}</td>
                <td>{d.company}</td>
                <td><b>{d.lead_name}</b><div className="small muted">{d.lead_email} · {d.lead_phone}</div></td>
                <td className="small">{d.dispute_reason}</td>
                <td>
                  <div className="row">
                    <form action={resolveDispute}>
                      <input type="hidden" name="delivery_id" value={d.id} />
                      <input type="hidden" name="decision" value="credit" />
                      <button className="small" type="submit">Refund credit</button>
                    </form>
                    <form action={resolveDispute}>
                      <input type="hidden" name="delivery_id" value={d.id} />
                      <input type="hidden" name="decision" value="reject" />
                      <button className="ghost small" type="submit">Reject</button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
