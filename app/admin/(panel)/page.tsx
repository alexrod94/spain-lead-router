import Link from "next/link";
import { appUrl, BACKLOG_DAYS, MAX_FIRMS_PER_LEAD, money } from "@/lib/config";
import { purchaseTotals } from "@/lib/billing";
import { db } from "@/lib/db";
import { monthKey, monthRange } from "@/lib/routing";
import { deliverPendingAction, sendTestEmail } from "../actions";

export const dynamic = "force-dynamic";

export default async function Overview(props: { searchParams: Promise<{ test?: string; sent?: string }> }) {
  const searchParams = await props.searchParams;
  const sql = await db();
  const month = monthKey();
  const { start, end } = monthRange(month);
  const [pend] = await sql<{ total: number; old: number }[]>`
    select count(*)::int as total,
      count(*) filter (where created_at < now() - make_interval(days => ${BACKLOG_DAYS}))::int as old
    from leads l
    where l.sellable and (select count(*) from deliveries d where d.lead_id = l.id) < ${MAX_FIRMS_PER_LEAD}`;
  const [l] = await sql<{ total: number; consented: number; sellable: number; undelivered: number }[]>`
    select count(*)::int as total,
      count(*) filter (where consent)::int as consented,
      count(*) filter (where sellable)::int as sellable,
      count(*) filter (where sellable and not exists (select 1 from deliveries d where d.lead_id = leads.id))::int as undelivered
    from leads where created_at >= ${start} and created_at < ${end}`;
  const [d] = await sql<{ sent: number; disputed: number; failed: number }[]>`
    select count(*) filter (where status in ('sent','failed'))::int as sent,
      count(*) filter (where status = 'disputed')::int as disputed,
      count(*) filter (where status = 'failed')::int as failed
    from deliveries where created_at >= ${start} and created_at < ${end}`;
  const [f] = await sql<{ active: number; pending: number; out_of_credits: number; credits_outstanding: number }[]>`
    select count(*) filter (where status = 'active')::int as active, count(*) filter (where status = 'pending')::int as pending,
      count(*) filter (where status = 'active' and credits = 0)::int as out_of_credits,
      coalesce(sum(credits) filter (where status <> 'rejected'), 0)::int as credits_outstanding
    from firms`;
  const t = await purchaseTotals(month);
  const sellRate = l.total ? Math.round((l.sellable / l.total) * 100) : 0;
  const perLead = l.total ? Math.round(t.net_cents / l.total) : 0;

  return (
    <>
      <h1>This month</h1>
      {searchParams.test ? <p className="notice">Sample lead email sent to {process.env.ADMIN_EMAIL}.</p> : null}
      {f.pending > 0 ? (
        <p className="notice">
          {f.pending} firm{f.pending > 1 ? "s are" : " is"} waiting for approval. <Link href="/admin/firms">Review firms</Link>
        </p>
      ) : null}
      {searchParams.sent ? <p className="notice good">{searchParams.sent}</p> : null}
      {pend.total > 0 ? (
        <div className="notice">
          <p style={{ margin: "0 0 8px" }}>
            {pend.total} sellable lead{pend.total > 1 ? "s" : ""} can still go to more firms (each lead goes to up to {MAX_FIRMS_PER_LEAD}).
            {pend.old > 0 ? ` ${pend.old} ${pend.old > 1 ? "are" : "is"} older than ${BACKLOG_DAYS} days and will go as a gift, using no credits.` : ""}{" "}
            <Link href="/admin/leads">Open leads</Link>
          </p>
          <form action={deliverPendingAction}>
            <button className="small" type="submit">Send them to firms now</button>
          </form>
        </div>
      ) : null}
      {t.uninvoiced > 0 ? (
        <p className="notice">
          {t.uninvoiced} paid credit purchase{t.uninvoiced > 1 ? "s need" : " needs"} an invoice. <Link href="/admin/billing">Open billing</Link>
        </p>
      ) : null}
      {f.out_of_credits > 0 ? (
        <p className="notice">
          {f.out_of_credits} active firm{f.out_of_credits > 1 ? "s have" : " has"} no credits left and {f.out_of_credits > 1 ? "aren't" : "isn't"} receiving leads.{" "}
          <Link href="/admin/firms">See firms</Link>
        </p>
      ) : null}
      {d.disputed > 0 ? (
        <p className="notice">
          {d.disputed} open dispute{d.disputed > 1 ? "s" : ""}. <Link href="/admin/billing">Resolve</Link>
        </p>
      ) : null}

      <div className="grid">
        <div className="stat"><b>{l.total}</b><span>Quiz leads</span></div>
        <div className="stat"><b>{l.consented}</b><span>Ticked consent</span></div>
        <div className="stat"><b>{l.sellable}</b><span>Sellable ({sellRate}%)</span></div>
        <div className="stat"><b>{d.sent}</b><span>Leads delivered</span></div>
        <div className="stat"><b>{money(t.net_cents)}</b><span>Credit sales (ex. VAT)</span></div>
        <div className="stat"><b>{money(perLead)}</b><span>Sales per raw lead</span></div>
        <div className="stat"><b>{f.active}</b><span>Active firms</span></div>
        <div className="stat"><b>{f.credits_outstanding}</b><span>Unused credits (all firms)</span></div>
        <div className="stat"><b>{d.failed}</b><span>Failed emails</span></div>
      </div>

      <h2>Your links</h2>
      <div className="card">
        <p>
          Firm sign-up page (send this in your cold emails): <a href={`${appUrl()}/unete`}>{appUrl()}/unete</a>
        </p>
        <p>
          Firm dashboard (firms sign in with their email): <a href={`${appUrl()}/panel`}>{appUrl()}/panel</a>
        </p>
        <p className="small muted">
          Sales per raw lead is a rough break-even cost per lead on Meta. It counts money when firms buy credits, not when leads are used, so read it
          over a few months. Compare it with the cost per lead in Ads Manager.
        </p>
        <form action={sendTestEmail}>
          <button className="ghost" type="submit">Send me a sample lead email</button>
        </form>
      </div>
    </>
  );
}
