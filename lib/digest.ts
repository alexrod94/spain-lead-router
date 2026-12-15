import { appUrl, BACKLOG_DAYS, DIGEST_HOURS, env, MAX_FIRMS_PER_LEAD } from "./config";
import { db, type Firm } from "./db";
import { digestEmail, sendMail, type DigestLead } from "./email";
import { matchesFilters, monthKey, monthRange } from "./routing";
import { signDigestOptOut } from "./signing";

// Sellable leads since `since` that this firm didn't get, that still have room and that match
// its filters: a firm that only wants Valencia isn't told about the Madrid leads it missed.
export async function missedLeadsFor(firmId: string, since: Date): Promise<DigestLead[]> {
  const sql = await db();
  const [firm] = await sql<Pick<Firm, "lead_filters">[]>`select lead_filters from firms where id = ${firmId}`;
  if (!firm) return [];
  const rows = await sql<DigestLead[]>`
    select l.route, l.timeline, l.citizenship, l.household, l.monthly_income, l.income_source, l.city, l.created_at
    from leads l
    where l.sellable and l.created_at >= ${since}
      and not exists (select 1 from deliveries d where d.lead_id = l.id and d.firm_id = ${firmId})
      and (select count(*) from deliveries d where d.lead_id = l.id) < ${MAX_FIRMS_PER_LEAD}
    order by l.created_at desc
    limit 200`;
  return rows.filter((l) => matchesFilters(firm.lead_filters, l)).slice(0, 20);
}

function madridDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" }); // YYYY-MM-DD
}

// Emails every active firm the leads it missed in the last DIGEST_HOURS. Firms that missed
// nothing, opted out, or can't take more leads this month (cap reached, or a cap of 0 like
// the demo account) get nothing. Safe to run twice a day: one email per firm per day.
export async function sendDailyDigests(now = new Date()) {
  const sql = await db();
  const since = new Date(now.getTime() - DIGEST_HOURS * 60 * 60 * 1000);
  const day = madridDay(now);
  const { start, end } = monthRange(monthKey(now));
  const firms = await sql<(Firm & { month_count: number; already: boolean })[]>`
    select f.*, (
      select count(*)::int from deliveries d
      where d.firm_id = f.id and d.status in ('queued','sent','disputed','failed')
        and d.created_at >= ${start} and d.created_at < ${end}
    ) as month_count,
    exists (select 1 from firm_digests g where g.firm_id = f.id and g.day = ${day}) as already
    from firms f
    where f.status = 'active' and f.daily_digest`;

  const sent: string[] = [];
  const failed: string[] = [];
  for (const f of firms) {
    if (f.already) continue;
    if (f.monthly_cap !== null && f.month_count >= f.monthly_cap) continue;
    const leads = await missedLeadsFor(f.id, since);
    if (leads.length === 0) continue;
    const optOut = `${appUrl()}/resumen/baja?f=${f.id}&s=${signDigestOptOut(f.id, env("AUTH_SECRET"))}`;
    try {
      await sendMail({ to: f.email, ...digestEmail(f, leads, optOut, BACKLOG_DAYS) });
      await sql`insert into firm_digests (firm_id, day, lead_count) values (${f.id}, ${day}, ${leads.length})
                on conflict (firm_id, day) do nothing`;
      sent.push(`${f.company} (${leads.length})`);
    } catch (e) {
      failed.push(`${f.company}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { day, sent, failed };
}
