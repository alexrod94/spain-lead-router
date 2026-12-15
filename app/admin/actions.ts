"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { login, logout, requireAdmin } from "@/lib/auth";
import { applyCredit, grantSignupBonus } from "@/lib/credits";
import { db, type Firm, type Lead } from "@/lib/db";
import { firmApprovedEmail, leadEmail, sendMail } from "@/lib/email";
import { deliverAllPending, deliverBacklogToFirm, routeLead, sendQueued } from "@/lib/leads";
import { sendMonthlyStatements } from "@/lib/statements";
import { filtersFromForm } from "../lead-filters";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function loginAction(formData: FormData) {
  if (!(await login(s(formData, "password")))) redirect("/admin/login?error=1");
  redirect("/admin");
}

export async function logoutAction() {
  await logout();
  redirect("/admin/login");
}

export async function setFirmStatus(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "id");
  const status = s(formData, "status");
  if (!["active", "paused", "rejected", "pending"].includes(status)) return;
  const sql = await db();
  const [before] = await sql<Firm[]>`select * from firms where id = ${id}`;
  if (!before) return;
  const [firm] = await sql<Firm[]>`
    update firms set status = ${status},
      approved_at = case when ${status} = 'active' and approved_at is null then now() else approved_at end
    where id = ${id} returning *`;
  if (status === "active" && !before.approved_at) {
    try {
      await sendMail({ to: firm.email, ...firmApprovedEmail(firm) });
    } catch (e) {
      console.error("approval email failed", e);
    }
  }
  revalidatePath("/admin/firms");
  revalidatePath("/admin");
}

export async function updateFirm(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "id");
  const priceEur = Number(s(formData, "price_eur").replace(",", "."));
  const capRaw = s(formData, "monthly_cap");
  const cap = capRaw === "" ? null : Math.max(0, Math.floor(Number(capRaw)));
  if (!Number.isFinite(priceEur) || priceEur < 0) return;
  const sql = await db();
  await sql`
    update firms set price_cents = ${Math.round(priceEur * 100)}, monthly_cap = ${cap},
      email = ${s(formData, "email").toLowerCase()}, contact_name = ${s(formData, "contact_name")},
      notes = ${s(formData, "notes")}
    where id = ${id}`;
  revalidatePath("/admin/firms");
}

export async function updateFirmFilters(formData: FormData) {
  await requireAdmin();
  const sql = await db();
  await sql`update firms set lead_filters = ${sql.json(filtersFromForm(formData))} where id = ${s(formData, "id")}`;
  revalidatePath("/admin/firms");
}

export async function addFirmManually(formData: FormData) {
  await requireAdmin();
  const company = s(formData, "company");
  const email = s(formData, "email").toLowerCase();
  if (!company || !email.includes("@")) return;
  const sql = await db();
  await sql.begin(async (tx) => {
    const [firm] = await tx<{ id: string }[]>`
      insert into firms (company, contact_name, email, status, approved_at)
      values (${company}, ${s(formData, "contact_name")}, ${email}, 'active', now())
      on conflict (email) do nothing
      returning id`;
    if (firm) await grantSignupBonus(tx, firm.id);
  });
  revalidatePath("/admin/firms");
}

// Adds or removes credits by hand (goodwill, a bank transfer, a correction).
export async function adjustCredits(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "id");
  const delta = Math.trunc(Number(s(formData, "delta")));
  if (!Number.isFinite(delta) || delta === 0) return;
  const sql = await db();
  await sql.begin(async (tx) => {
    const [firm] = await tx<Firm[]>`select * from firms where id = ${id} for update`;
    if (!firm) return;
    const safe = Math.max(delta, -firm.credits); // never below zero
    if (safe === 0) return;
    await applyCredit(tx, { firmId: id, delta: safe, kind: "adjustment", note: s(formData, "note") || "Ajuste manual" });
  });
  // New credits pick up the recent leads this firm missed that still have room.
  if (delta > 0) await deliverBacklogToFirm(id);
  revalidatePath("/admin/firms");
}

// Sends every sellable lead that still has room; leads older than BACKLOG_DAYS go as gifts.
export async function deliverPendingAction() {
  await requireAdmin();
  const r = await deliverAllPending();
  revalidatePath("/admin");
  revalidatePath("/admin/leads");
  revalidatePath("/admin/firms");
  const msg = `Sent ${r.paid + r.gifts} lead email${r.paid + r.gifts === 1 ? "" : "s"} for ${r.leads} lead${r.leads === 1 ? "" : "s"}: ${r.paid} using credits, ${r.gifts} as gifts.${r.stuck ? ` ${r.stuck} found no firm with credits and room.` : ""}`;
  redirect(`/admin?sent=${encodeURIComponent(msg)}`);
}

export async function deliverLead(formData: FormData) {
  await requireAdmin();
  await routeLead(s(formData, "lead_id"));
  revalidatePath("/admin/leads");
  revalidatePath("/admin");
}

export async function resendDelivery(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "delivery_id");
  const sql = await db();
  await sql`update deliveries set status = 'queued', error = '' where id = ${id} and status = 'failed'`;
  await sendQueued([id]);
  revalidatePath("/admin/leads");
}

export async function markSellable(formData: FormData) {
  await requireAdmin();
  const sql = await db();
  await sql`update leads set sellable = true, reason = 'manual' where id = ${s(formData, "lead_id")} and consent = true`;
  revalidatePath("/admin/leads");
}

export async function resolveDispute(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "delivery_id");
  const decision = s(formData, "decision");
  const sql = await db();
  if (decision === "credit") {
    // Accepting the dispute gives the firm its credit back.
    await sql.begin(async (tx) => {
      const [d] = await tx<{ firm_id: string }[]>`
        update deliveries set status = 'credited', resolved_at = now()
        where id = ${id} and status = 'disputed' returning firm_id`;
      if (d) await applyCredit(tx, { firmId: d.firm_id, delta: 1, kind: "refund", deliveryId: id, note: "Datos falsos" });
    });
  } else if (decision === "reject") {
    await sql`update deliveries set status = 'sent', resolved_at = now() where id = ${id} and status = 'disputed'`;
  }
  revalidatePath("/admin/billing");
  revalidatePath("/admin/firms");
  revalidatePath("/admin");
}

export async function setPurchaseInvoiced(formData: FormData) {
  await requireAdmin();
  const id = s(formData, "purchase_id");
  const undo = s(formData, "undo") === "1";
  const sql = await db();
  if (undo) await sql`update purchases set invoiced_at = null where id = ${id}`;
  else await sql`update purchases set invoiced_at = coalesce(invoiced_at, now()) where id = ${id} and status = 'paid'`;
  revalidatePath("/admin/billing");
  revalidatePath("/admin");
}

export async function sendStatementNow(formData: FormData) {
  await requireAdmin();
  await sendMonthlyStatements(s(formData, "month"), { firmId: s(formData, "firm_id"), force: true });
  revalidatePath("/admin/billing");
}

// Sends you a sample lead email exactly as a firm would see it. Nothing is stored or billed.
export async function sendTestEmail() {
  await requireAdmin();
  const to = process.env.ADMIN_EMAIL;
  if (!to) return;
  const firm = {
    id: "test", company: "Tu empresa de prueba", contact_name: "Alex", email: to, phone: "", website: "", notes: "",
    status: "active", price_cents: 3000, monthly_cap: null, credits: 4, last_assigned_at: null, approved_at: null, created_at: new Date(),
  } as Firm;
  const lead = {
    id: "test", name: "Jane Example", email: "jane@example.com", phone: "+44 7700 900123",
    citizenship: "United Kingdom", income_source: "A remote job for a company outside Spain",
    monthly_income: "€2,850 to €4,500", household: "Me and my partner", timeline: "In 3 to 6 months", city: "Valencia",
    route: "Digital Nomad Visa", consent: true, sellable: true, reason: "ok", source: "", created_at: new Date(),
  } as Lead;
  const { subject, html } = leadEmail(firm, lead, "ejemplo", true);
  await sendMail({ to, subject, html });
  redirect("/admin?test=sent");
}
