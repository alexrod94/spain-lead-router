"use server";

import { redirect } from "next/navigation";
import { requireFirm, sendLoginLink, signInWithToken, signOutFirm } from "@/lib/firm-auth";
import { db } from "@/lib/db";
import { markNotInterested } from "@/lib/leads";
import { filtersFromForm } from "../lead-filters";
import { startCheckout, validCreditCount } from "@/lib/purchases";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function requestLink(formData: FormData) {
  const email = s(formData, "email").toLowerCase();
  if (!email.includes("@")) redirect("/panel/login?error=1");
  await sendLoginLink(email);
  redirect("/panel/login?enviado=1");
}

export async function confirmSignIn(formData: FormData) {
  if (!(await signInWithToken(s(formData, "t")))) redirect("/panel/login?caducado=1");
  redirect("/panel");
}

export async function signOut() {
  await signOutFirm();
  redirect("/panel/login");
}

export async function buyCredits(formData: FormData) {
  const firm = await requireFirm();
  if (firm.status === "rejected") redirect("/panel");
  const credits = validCreditCount(s(formData, "credits"));
  if (credits === null) redirect("/panel?pago=cantidad");
  let url: string;
  try {
    url = await startCheckout(firm, credits);
  } catch (e) {
    console.error("checkout failed", e);
    redirect("/panel?pago=error");
  }
  redirect(url);
}

export async function notInterested(formData: FormData) {
  const firm = await requireFirm();
  const id = s(formData, "delivery");
  const done = /^[0-9a-f-]{36}$/i.test(id) ? await markNotInterested(firm.id, id) : null;
  redirect(done ? `/panel?descartado=${done.credited ? "credito" : "regalo"}#leads` : "/panel#leads");
}

export async function saveLeadFilters(formData: FormData) {
  const firm = await requireFirm();
  const sql = await db();
  await sql`update firms set lead_filters = ${sql.json(filtersFromForm(formData))} where id = ${firm.id}`;
  redirect("/panel?filtros=ok#filtros");
}
