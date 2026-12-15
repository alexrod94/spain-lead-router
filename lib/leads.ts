import { randomBytes } from "crypto";
import { appUrl, BACKLOG_DAYS, es, MAX_FIRMS_PER_LEAD, NOT_INTERESTED_DAYS } from "./config";
import { applyCredit } from "./credits";
import { db, type Firm, type Lead } from "./db";
import { leadEmail, notifyAdmin, outOfCreditsEmail, sendMail } from "./email";
import { dedupeKey, matchesFilters, monthRange, monthKey, normalizeLead, pickFirms, sellableCheck } from "./routing";

export type IntakeResult =
  | { status: "duplicate"; leadId: string }
  | { status: "stored"; leadId: string; sellable: boolean; reason: string; deliveredTo: string[] };

export async function intakeLead(body: Record<string, unknown>): Promise<IntakeResult> {
  const sql = await db();
  const lead = normalizeLead(body);
  const { sellable, reason } = sellableCheck(lead);
  const key = dedupeKey(lead);

  const inserted = await sql<{ id: string }[]>`
    insert into leads (dedupe_key, name, email, phone, citizenship, income_source, monthly_income,
                       household, timeline, city, route, consent, sellable, reason, source, raw)
    values (${key}, ${lead.name}, ${lead.email}, ${lead.phone}, ${lead.citizenship}, ${lead.income_source},
            ${lead.monthly_income}, ${lead.household}, ${lead.timeline}, ${lead.city}, ${lead.route}, ${lead.consent},
            ${sellable}, ${reason}, ${lead.source}, ${sql.json(body as never)})
    on conflict (dedupe_key) do nothing
    returning id`;
  if (inserted.length === 0) {
    const [existing] = await sql<{ id: string }[]>`select id from leads where dedupe_key = ${key}`;
    return { status: "duplicate", leadId: existing.id };
  }
  const leadId = inserted[0].id;

  if (!sellable) return { status: "stored", leadId, sellable, reason, deliveredTo: [] };
  const deliveredTo = await routeLead(leadId);
  return { status: "stored", leadId, sellable, reason, deliveredTo };
}

// Picks up to 3 firms in rotation, among those whose lead filters this lead matches,
// records the deliveries, then emails each firm.
// gift: the lead costs the firms no credit (and firms with no credits can get it too);
// quiet: don't email the admin when no firm can take it (bulk sends report once instead).
export async function routeLead(leadId: string, opts: { gift?: boolean; quiet?: boolean } = {}): Promise<string[]> {
  const gift = !!opts.gift;
  const sql = await db();
  const { start, end } = monthRange(monthKey());

  const assigned = await sql.begin(async (tx) => {
    const [lead] = await tx<Lead[]>`select * from leads where id = ${leadId} for update`; // one writer per lead at a time
    if (!lead) return [] as { firm_id: string; delivery_id: string; token: string; price: number; credits_left: number }[];
    const already = await tx<{ firm_id: string }[]>`select firm_id from deliveries where lead_id = ${leadId}`;
    const exclude = new Set(already.map((r) => r.firm_id));
    const slots = MAX_FIRMS_PER_LEAD - already.length;
    if (slots <= 0) return [] as { firm_id: string; delivery_id: string; token: string; price: number; credits_left: number }[];

    // Lock active firms with credits so two leads arriving together don't both pick the
    // same "next" firm or spend the same last credit.
    const firms = await tx<(Firm & { month_count: number })[]>`
      select f.*, (
        select count(*)::int from deliveries d
        where d.firm_id = f.id and d.status in ('queued','sent','disputed','failed')
          and d.created_at >= ${start} and d.created_at < ${end}
      ) as month_count
      from firms f where f.status = 'active' and (f.credits > 0 or ${gift})
      order by f.id
      for update`;

    const chosen = pickFirms(
      firms
        .filter((f) => !exclude.has(f.id) && matchesFilters(f.lead_filters, lead))
        .map((f) => ({
          id: f.id,
          createdAt: new Date(f.created_at),
          lastAssignedAt: f.last_assigned_at ? new Date(f.last_assigned_at) : null,
          monthCount: f.month_count,
          monthlyCap: f.monthly_cap,
          credits: gift ? 1 : f.credits, // a gift doesn't need a credit
        })),
      slots,
    );

    // Stamp the chosen firms one millisecond apart, in pick order and always later than any
    // earlier stamp, so the next lead continues the rotation instead of tying.
    const latest = firms.reduce((m, f) => Math.max(m, f.last_assigned_at ? new Date(f.last_assigned_at).getTime() : 0), 0);
    let stamp = Math.max(Date.now(), latest + 1);

    const out: { firm_id: string; delivery_id: string; token: string; price: number; credits_left: number }[] = [];
    for (const firmId of chosen) {
      const firm = firms.find((f) => f.id === firmId)!;
      const token = randomBytes(18).toString("base64url");
      const [d] = await tx<{ id: string }[]>`
        insert into deliveries (lead_id, firm_id, price_cents, status, dispute_token, gift)
        values (${leadId}, ${firmId}, ${gift ? 0 : firm.price_cents}, 'queued', ${token}, ${gift})
        returning id`;
      // A gift still gets a ledger row (0 credits) so the firm's history shows it.
      await applyCredit(tx, { firmId, delta: gift ? 0 : -1, kind: "lead", deliveryId: d.id, note: gift ? "Lead de regalo" : "" });
      await tx`update firms set last_assigned_at = ${new Date(stamp++)} where id = ${firmId}`;
      out.push({ firm_id: firmId, delivery_id: d.id, token, price: firm.price_cents, credits_left: gift ? firm.credits : firm.credits - 1 });
    }
    return out;
  });

  if (assigned.length === 0) {
    if (opts.quiet) return [];
    const [lead] = await sql<Lead[]>`select * from leads where id = ${leadId}`;
    if (lead) {
      await notifyAdmin(
        "Sellable lead with no firm to send it to",
        [
          `${lead.name || lead.email} (${es(lead.route)}, ${es(lead.timeline)}, ${es(lead.city)}) consented and qualifies, but no active firm had credits, room and filters that match it.`,
          "Approve a firm, add credits, raise a cap or widen a firm's filters, then press Deliver on the lead.",
        ],
        { label: "Open leads", href: `${appUrl()}/admin/leads` },
      );
    }
    return [];
  }

  await sendQueued(assigned.map((a) => a.delivery_id));
  if (!gift) await warnOutOfCredits(assigned.filter((a) => a.credits_left === 0).map((a) => a.firm_id));
  return assigned.map((a) => a.firm_id);
}

// Tells a firm it just used its last credit, so it can top up before missing leads.
async function warnOutOfCredits(firmIds: string[]): Promise<void> {
  if (firmIds.length === 0) return;
  const sql = await db();
  const firms = await sql<Firm[]>`select * from firms where id in ${sql(firmIds)} and credits = 0`;
  await Promise.all(
    firms.map(async (f) => {
      try {
        await sendMail({ to: f.email, ...outOfCreditsEmail(f) });
      } catch (e) {
        console.error("out-of-credits email failed", e);
      }
    }),
  );
}

export async function sendQueued(deliveryIds: string[]): Promise<void> {
  if (deliveryIds.length === 0) return;
  const sql = await db();
  const rows = await sql<{ delivery_id: string; token: string; price_cents: number; gift: boolean; firm: Firm; lead: Lead }[]>`
    select d.id as delivery_id, d.dispute_token as token, d.price_cents, d.gift,
           to_jsonb(f.*) as firm, to_jsonb(l.*) as lead
    from deliveries d join firms f on f.id = d.firm_id join leads l on l.id = d.lead_id
    where d.id in ${sql(deliveryIds)}`;

  await Promise.all(
    rows.map(async (r) => {
      try {
        const { subject, html } = leadEmail(r.firm, r.lead, r.token, false, r.gift);
        const { id } = await sendMail({ to: r.firm.email, subject, html, replyTo: process.env.ADMIN_EMAIL });
        await sql`update deliveries set status = 'sent', email_id = ${id}, error = '' where id = ${r.delivery_id}`;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await sql`update deliveries set status = 'failed', error = ${msg} where id = ${r.delivery_id}`;
        await notifyAdmin("A lead email failed to send", [
          `Lead ${r.lead.name || r.lead.email} → ${r.firm.company}: ${msg}`,
          "It is marked failed. The firm can still see the lead in its dashboard (the credit is used). Use Resend on the lead to try the email again.",
        ]);
      }
    }),
  );
}

// Sends a firm the recent sellable leads it missed that still have room (each lead goes to at
// most MAX_FIRMS_PER_LEAD firms) and match its filters, newest first, using its credits and
// respecting its monthly cap.
// Runs right after the firm buys credits, so the leads its daily summary showed are really
// there to buy. Returns how many it sent.
export async function deliverBacklogToFirm(firmId: string): Promise<number> {
  const sql = await db();
  const { start, end } = monthRange(monthKey());
  const since = new Date(Date.now() - BACKLOG_DAYS * 24 * 60 * 60 * 1000);

  const deliveryIds = await sql.begin(async (tx) => {
    const [firm] = await tx<(Firm & { month_count: number })[]>`
      select f.*, (
        select count(*)::int from deliveries d
        where d.firm_id = f.id and d.status in ('queued','sent','disputed','failed')
          and d.created_at >= ${start} and d.created_at < ${end}
      ) as month_count
      from firms f where f.id = ${firmId} and f.status = 'active'
      for update`;
    if (!firm) return [] as string[];
    let budget = firm.credits;
    if (firm.monthly_cap !== null) budget = Math.min(budget, firm.monthly_cap - firm.month_count);
    if (budget <= 0) return [] as string[];

    // skip locked: a lead being routed right now is left alone rather than waited for.
    // Filters are applied here, not in SQL, so the rule lives in one place (matchesFilters).
    const candidates = await tx<Lead[]>`
      select l.* from leads l
      where l.sellable and l.created_at >= ${since}
        and not exists (select 1 from deliveries d where d.lead_id = l.id and d.firm_id = ${firmId})
        and (select count(*) from deliveries d where d.lead_id = l.id) < ${MAX_FIRMS_PER_LEAD}
      order by l.created_at desc
      for update of l skip locked`;
    const leads = candidates.filter((l) => matchesFilters(firm.lead_filters, l)).slice(0, budget);

    const ids: string[] = [];
    for (const l of leads) {
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from deliveries where lead_id = ${l.id}`;
      if (n >= MAX_FIRMS_PER_LEAD) continue;
      const token = randomBytes(18).toString("base64url");
      const [d] = await tx<{ id: string }[]>`
        insert into deliveries (lead_id, firm_id, price_cents, status, dispute_token)
        values (${l.id}, ${firmId}, ${firm.price_cents}, 'queued', ${token})
        on conflict (lead_id, firm_id) do nothing
        returning id`;
      if (!d) continue;
      await applyCredit(tx, { firmId, delta: -1, kind: "lead", deliveryId: d.id });
      ids.push(d.id);
    }
    return ids;
  });

  await sendQueued(deliveryIds);
  return deliveryIds.length;
}

// Sends every sellable lead that still has room to firms, in rotation. Leads older than
// BACKLOG_DAYS go as gifts (no credits used); newer ones use credits as usual. Oldest first.
export async function deliverAllPending(): Promise<{ leads: number; paid: number; gifts: number; stuck: number }> {
  const sql = await db();
  const giftBefore = new Date(Date.now() - BACKLOG_DAYS * 24 * 60 * 60 * 1000);
  const pending = await sql<{ id: string; created_at: Date }[]>`
    select l.id, l.created_at from leads l
    where l.sellable and (select count(*) from deliveries d where d.lead_id = l.id) < ${MAX_FIRMS_PER_LEAD}
    order by l.created_at`;
  let paid = 0, gifts = 0, stuck = 0;
  for (const l of pending) {
    const gift = new Date(l.created_at) < giftBefore;
    const sent = await routeLead(l.id, { gift, quiet: true });
    if (sent.length === 0) stuck++;
    if (gift) gifts += sent.length;
    else paid += sent.length;
  }
  return { leads: pending.length, paid, gifts, stuck };
}

export type ConsentUpdateResult =
  | { status: "no_match" }
  | { status: "already"; leadId: string }
  | { status: "updated"; leadId: string; sellable: boolean; reason: string; deliveredTo: string[] };

// Someone said "no" in the quiz, then asked for the free case check from their result page.
// Their lead is already stored: turn consent on, add the phone if given, and route it if it now qualifies.
// Only recent leads qualify, so an old email address can't be signed up by someone else much later.
export const LATE_CONSENT_DAYS = 14;

export async function grantConsentLater(body: { email?: unknown; phone?: unknown }): Promise<ConsentUpdateResult> {
  const sql = await db();
  const email = String(body.email ?? "").trim().toLowerCase();
  const phone = String(body.phone ?? "").trim().slice(0, 30);
  if (!email.includes("@")) return { status: "no_match" };

  const [lead] = await sql<Lead[]>`
    select * from leads where lower(email) = ${email}
      and created_at > now() - ${`${LATE_CONSENT_DAYS} days`}::interval
    order by created_at desc limit 1`;
  if (!lead) return { status: "no_match" };
  if (lead.consent) return { status: "already", leadId: lead.id };

  const { sellable, reason } = sellableCheck({ ...lead, consent: true });
  const [updated] = await sql<{ id: string }[]>`
    update leads set consent = true, sellable = ${sellable}, reason = ${reason},
                     phone = coalesce(nullif(${phone}, ''), phone)
    where id = ${lead.id} and not consent
    returning id`;
  if (!updated) return { status: "already", leadId: lead.id };

  const deliveredTo = sellable ? await routeLead(lead.id) : [];
  return { status: "updated", leadId: lead.id, sellable, reason, deliveredTo };
}

// "No interesado": within NOT_INTERESTED_DAYS of delivery, the firm takes a lead off its panel
// and gets its credit back.
// The lead still counts towards its MAX_FIRMS_PER_LEAD (its details were already shared), and
// a gift lead gives no credit back, since it never used one. Safe to call twice: the second
// call finds nothing to change. Returns null when this firm can't dismiss that delivery.
export async function markNotInterested(firmId: string, deliveryId: string): Promise<{ credited: boolean } | null> {
  const sql = await db();
  return sql.begin(async (tx) => {
    const [d] = await tx<{ id: string; gift: boolean }[]>`
      update deliveries set status = 'dismissed', dismissed_at = now()
      where id = ${deliveryId} and firm_id = ${firmId} and status in ('sent','failed')
        and created_at > now() - ${`${NOT_INTERESTED_DAYS} days`}::interval
      returning id, gift`;
    if (!d) return null;
    if (d.gift) return { credited: false };
    await applyCredit(tx, { firmId, delta: 1, kind: "not_interested", deliveryId: d.id });
    return { credited: true };
  });
}
