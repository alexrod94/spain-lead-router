import { appUrl, CURRENCY, env, MAX_CREDITS_PER_PURCHASE, MIN_CREDITS_PER_PURCHASE, money, VAT_PERCENT } from "./config";
import { applyCredit } from "./credits";
import { db, type Firm, type Purchase } from "./db";
import { notifyAdmin, purchaseConfirmedEmail, sendMail } from "./email";
import { deliverBacklogToFirm } from "./leads";
import { quote } from "./pricing";

export function validCreditCount(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < MIN_CREDITS_PER_PURCHASE || n > MAX_CREDITS_PER_PURCHASE) return null;
  return n;
}

async function stripe<T>(path: string, params: URLSearchParams): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${data.error?.message ?? "unknown error"}`);
  return data;
}

// Records a pending purchase and returns the Stripe Checkout URL to send the firm to.
// Credits are only added when Stripe confirms the payment (see fulfillPurchase).
export async function startCheckout(firm: Firm, credits: number): Promise<string> {
  const { net, vat, total, percent } = quote(firm.price_cents, credits, VAT_PERCENT);
  if (total < 50) throw new Error("Amount below Stripe's minimum charge");
  const sql = await db();
  const [p] = await sql<{ id: string }[]>`
    insert into purchases (firm_id, credits, unit_price_cents, discount_percent, net_cents, vat_cents, total_cents)
    values (${firm.id}, ${credits}, ${firm.price_cents}, ${percent}, ${net}, ${vat}, ${total})
    returning id`;

  const cur = CURRENCY.toLowerCase();
  const params = new URLSearchParams({
    mode: "payment",
    locale: "es",
    customer_email: firm.email,
    client_reference_id: firm.id,
    "metadata[purchase_id]": p.id,
    "metadata[firm_id]": firm.id,
    "payment_intent_data[metadata][purchase_id]": p.id,
    "payment_intent_data[description]": `${credits} créditos de leads · ${firm.company}`,
    "line_items[0][price_data][currency]": cur,
    success_url: `${appUrl()}/panel?pago=ok`,
    cancel_url: `${appUrl()}/panel?pago=cancelado`,
  });
  if (percent > 0) {
    // The discounted price per credit isn't always a whole cent, so the pack is one line at its exact total.
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][unit_amount]", String(net));
    params.set("line_items[0][price_data][product_data][name]", `${credits} créditos de lead (−${percent}% por volumen)`);
  } else {
    params.set("line_items[0][quantity]", String(credits));
    params.set("line_items[0][price_data][unit_amount]", String(firm.price_cents));
    params.set("line_items[0][price_data][product_data][name]", "Crédito de lead (1 crédito = 1 lead)");
  }
  if (vat > 0) {
    params.set("line_items[1][quantity]", "1");
    params.set("line_items[1][price_data][currency]", cur);
    params.set("line_items[1][price_data][unit_amount]", String(vat));
    params.set("line_items[1][price_data][product_data][name]", `IVA (${VAT_PERCENT}%)`);
  }

  const session = await stripe<{ id: string; url: string }>("checkout/sessions", params);
  await sql`update purchases set stripe_session_id = ${session.id} where id = ${p.id}`;
  return session.url;
}

// Called by the Stripe webhook once the money is in. Safe to call more than once.
export async function fulfillPurchase(purchaseId: string, sessionId: string, paymentIntent: string): Promise<void> {
  const sql = await db();
  const result = await sql.begin(async (tx) => {
    const [p] = await tx<Purchase[]>`
      update purchases set status = 'paid', paid_at = now(), stripe_payment_intent = ${paymentIntent}
      where id = ${purchaseId} and stripe_session_id = ${sessionId} and status <> 'paid'
      returning *`;
    if (!p) return null;
    await applyCredit(tx, { firmId: p.firm_id, delta: p.credits, kind: "purchase", purchaseId: p.id });
    const [firm] = await tx<Firm[]>`select * from firms where id = ${p.firm_id}`;
    return { p, firm };
  });
  if (!result) return;

  const { p } = result;
  // Leads it missed recently and that still have room go out now, with the new credits.
  let backlog = 0;
  try {
    backlog = await deliverBacklogToFirm(p.firm_id);
  } catch (e) {
    console.error("backlog delivery failed", e);
  }
  const [firm] = await sql<Firm[]>`select * from firms where id = ${p.firm_id}`;
  try {
    await sendMail({ to: firm.email, ...purchaseConfirmedEmail(firm, p, backlog) });
  } catch (e) {
    console.error("purchase email failed", e);
  }
  await notifyAdmin(
    `${firm.company} bought ${p.credits} credits (${money(p.total_cents)})`,
    [
      `${firm.company} · ${firm.email}`,
      `${p.credits} credits × ${money(p.unit_price_cents)}${p.discount_percent ? ` − ${p.discount_percent}% volume discount` : ""} = ${money(p.net_cents)}${p.vat_cents ? ` + VAT ${money(p.vat_cents)}` : ""}. Paid: <b>${money(p.total_cents)}</b>.`,
      backlog ? `${backlog} recent lead${backlog === 1 ? " it had missed was" : "s it had missed were"} sent to it straight away.` : "",
      `They now have ${firm.credits} credits. Send them the invoice, then press Mark invoiced.`,
    ].filter(Boolean),
    { label: "Open billing", href: `${appUrl()}/admin/billing` },
  );
}

export async function closePurchase(purchaseId: string, sessionId: string, status: "failed" | "expired"): Promise<void> {
  const sql = await db();
  await sql`update purchases set status = ${status}
            where id = ${purchaseId} and stripe_session_id = ${sessionId} and status = 'pending'`;
}
