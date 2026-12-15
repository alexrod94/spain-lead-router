import { appUrl, BRAND, COMPANY, DISPUTE_DAYS, env, es, money, SIGNUP_BONUS_CREDITS } from "./config";
import type { Firm, Lead, Purchase } from "./db";

type Mail = { to: string | string[]; subject: string; html: string; text?: string; replyTo?: string | string[]; fromName?: string };

// "Name <address>" from EMAIL_FROM, with the name swapped when a personal sender is wanted.
export function fromWithName(emailFrom: string, name?: string): string {
  if (!name) return emailFrom;
  const addr = emailFrom.match(/<([^>]+)>/)?.[1] ?? emailFrom.trim();
  return `${name.replace(/[<>"]/g, "")} <${addr}>`;
}

export async function sendMail({ to, subject, html, text, replyTo, fromName }: Mail): Promise<{ id: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromWithName(env("EMAIL_FROM"), fromName),
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      ...(text ? { text } : {}),
      reply_to: replyTo ?? process.env.ADMIN_EMAIL,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !data.id) throw new Error(`Resend ${res.status}: ${data.message ?? "unknown error"}`);
  return { id: data.id };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function shell(title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f6f3ee;font-family:Inter,-apple-system,'Segoe UI',Arial,Helvetica,sans-serif;color:#17201f">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
<div style="background:#ffffff;border-radius:12px;padding:28px 24px;border:1px solid #e5dfd4">
<table role="presentation" style="border-collapse:collapse;margin:0 0 18px"><tr><td style="background:#0f5f5c;border-radius:8px;width:30px;height:30px;text-align:center;vertical-align:middle;color:#ffffff;font-weight:bold;font-size:13px">LR</td><td style="padding-left:10px;font-size:14px;line-height:1.2"><b style="color:#17201f">${esc(BRAND)}</b><br><span style="color:#5d6967;font-size:12px">by ${esc(COMPANY)}</span></td></tr></table>
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.25">${esc(title)}</h1>
${body}
</div>
<p style="font-size:12px;color:#5d6967;margin:16px 4px">${esc(COMPANY)} · ${esc(process.env.ADMIN_EMAIL ?? "")}</p>
</div></body></html>`;
}

function row(label: string, value: string, link?: string): string {
  const v = link ? `<a href="${esc(link)}" style="color:#0f5f5c">${esc(value)}</a>` : esc(value || "—");
  return `<tr><td style="padding:8px 10px;border-bottom:1px solid #eee;color:#5d6967;font-size:14px;width:42%">${esc(label)}</td><td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:15px;font-weight:bold">${v}</td></tr>`;
}

function button(label: string, href: string): string {
  return `<p style="margin:18px 0"><a href="${esc(href)}" style="display:inline-block;background:#0f5f5c;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:8px">${esc(label)}</a></p>`;
}

const p = (html: string) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${html}</p>`;
const credits = (n: number) => `${n} crédito${n === 1 ? "" : "s"}`;

export function leadEmail(firm: Firm, lead: Lead, disputeToken: string, test = false, gift = false) {
  const subject = `${test ? "[PRUEBA] " : ""}${gift ? "Lead de regalo" : "Nuevo lead"}: ${es(lead.route)}, mudanza ${es(lead.timeline)}`;
  const phoneLink = lead.phone ? `tel:${lead.phone.replace(/[^+\d]/g, "")}` : undefined;
  const html = shell(
    `Nuevo lead para ${firm.company}`,
    `<p style="font-size:15px;line-height:1.5;margin:0 0 16px">Hola ${esc(firm.contact_name || firm.company)}, tienes un nuevo lead de alguien que quiere mudarse a España. Ha marcado expresamente que quiere que le contacten hasta tres empresas de reubicación para una valoración gratuita de su caso.</p>
<table style="width:100%;border-collapse:collapse;margin:0 0 18px">
${row("Nombre", lead.name)}
${row("Email", lead.email, `mailto:${lead.email}`)}
${row("Teléfono", lead.phone, phoneLink)}
${row("Ruta probable", es(lead.route))}
${row("Pasaporte", es(lead.citizenship))}
${row("Fuente de ingresos", es(lead.income_source))}
${row("Ingresos mensuales (bruto)", es(lead.monthly_income))}
${row("Quién se muda", es(lead.household))}
${row("Cuándo quiere mudarse", es(lead.timeline))}
${lead.city ? row("Dónde quiere vivir", es(lead.city)) : ""}
</table>
<p style="font-size:14px;line-height:1.5;margin:0 0 10px"><b>Consejo:</b> los leads que reciben respuesta en las primeras horas convierten mucho mejor. Este lead se ha enviado como máximo a 3 empresas.</p>
<p style="font-size:14px;line-height:1.5;margin:0 0 10px">${gift ? "<b>Este lead es un regalo: no ha usado ningún crédito.</b> Es de hace unas semanas, así que conviene contactar cuanto antes." : "Este lead ha usado 1 crédito."} Tienes todos tus leads y tu saldo en <a href="${appUrl()}/panel" style="color:#0f5f5c">tu panel</a>.</p>
<p style="font-size:14px;line-height:1.5;margin:0">¿Los datos de contacto son falsos? Avísanos en los próximos ${DISPUTE_DAYS} días y te devolvemos el crédito: <a href="${appUrl()}/disputa/${disputeToken}" style="color:#0f5f5c">reportar datos falsos</a>.</p>`,
  );
  return { subject, html };
}

export function firmReceivedEmail(firm: Pick<Firm, "company" | "contact_name">) {
  return {
    subject: `Hemos recibido tu solicitud · ${BRAND}`,
    html: shell(
      "Solicitud recibida",
      p(`Hola ${esc(firm.contact_name || firm.company)}, gracias por apuntarte. Revisamos cada empresa a mano y te escribiremos en cuanto tu cuenta esté activa.`) +
        p(`Empiezas con <b>${credits(SIGNUP_BONUS_CREDITS)} gratis</b>: tus primeros ${SIGNUP_BONUS_CREDITS} leads no te cuestan nada.`),
    ),
  };
}

export function firmApprovedEmail(firm: Firm) {
  return {
    subject: `Tu cuenta está activa · ${BRAND}`,
    html: shell(
      "Ya estás dentro",
      p(`Hola ${esc(firm.contact_name || firm.company)}, tu cuenta está activa. A partir de ahora recibirás en <b>${esc(firm.email)}</b> cada lead que te toque, con su nombre, email, teléfono y situación.`) +
        `<ul style="font-size:15px;line-height:1.6;padding-left:18px">
<li>Tienes <b>${credits(firm.credits)}</b> en tu cuenta. 1 crédito = 1 lead.</li>
<li>Cuando se acaben, compras más desde tu panel, desde 1 crédito, a <b>${money(firm.price_cents)}</b> cada uno. Sin cuota ni permanencia.</li>
<li>Cada lead se comparte con un máximo de 3 empresas, por turnos.</li>
<li>Si los datos de contacto de un lead son falsos, puedes reportarlo en ${DISPUTE_DAYS} días y te devolvemos el crédito.</li>
</ul>` +
        p("En tu panel ves todos tus leads, tu saldo y tus compras. Para entrar solo necesitas tu email: te enviamos un enlace de acceso.") +
        button("Ir a mi panel", `${appUrl()}/panel`),
    ),
  };
}

export function loginLinkEmail(firm: Firm, link: string, minutes: number) {
  return {
    subject: `Tu enlace de acceso · ${BRAND}`,
    html: shell(
      "Entra en tu panel",
      p(`Hola ${esc(firm.contact_name || firm.company)}, pulsa el botón para entrar en tu panel. El enlace sirve una sola vez y caduca en ${minutes} minutos.`) +
        button("Entrar en mi panel", link) +
        `<p style="font-size:13px;line-height:1.5;color:#5d6967;margin:0">Si no has pedido este enlace, ignora este email.</p>`,
    ),
  };
}

export function outOfCreditsEmail(firm: Firm) {
  return {
    subject: `Te has quedado sin créditos · ${BRAND}`,
    html: shell(
      "Te has quedado sin créditos",
      p(`Hola ${esc(firm.contact_name || firm.company)}, acabas de recibir un lead con tu último crédito. Hasta que compres más, los nuevos leads irán a otras empresas.`) +
        p(`Puedes comprar desde 1 crédito, a ${money(firm.price_cents)} cada uno.`) +
        button("Comprar créditos", `${appUrl()}/panel`),
    ),
  };
}

export function purchaseConfirmedEmail(firm: Firm, purchase: Purchase, backlog = 0) {
  return {
    subject: `Pago recibido: ${credits(purchase.credits)} · ${BRAND}`,
    html: shell(
      "Pago recibido",
      p(`Hola ${esc(firm.contact_name || firm.company)}, hemos recibido tu pago de <b>${money(purchase.total_cents)}</b> y hemos añadido <b>${credits(purchase.credits)}</b> a tu cuenta.`) +
        (backlog
          ? p(`Ya te hemos enviado <b>${backlog} lead${backlog === 1 ? "" : "s"} reciente${backlog === 1 ? "" : "s"}</b> que aún tenía${backlog === 1 ? "" : "n"} plaza: los tienes en tu email y en tu panel.`)
          : "") +
        p(`Saldo actual: <b>${credits(firm.credits)}</b>. Te enviaremos la factura en los próximos días.`) +
        button("Ver mi panel", `${appUrl()}/panel`),
    ),
  };
}

// Daily summary of leads a firm missed. Shows each lead's profile, never who they are.
export type DigestLead = { route: string; timeline: string; citizenship: string; household: string; monthly_income: string; income_source: string; city: string; created_at: Date };

export function digestEmail(firm: Firm, leads: DigestLead[], optOutUrl: string, backlogDays: number) {
  const n = leads.length;
  const ago = (d: Date) => {
    const h = Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 3600000));
    return h < 24 ? `hace ${h} h` : "ayer";
  };
  const cards = leads
    .map(
      (l) => `<div style="border:1px solid #e5dfd4;border-radius:10px;padding:14px 16px;margin:0 0 10px">
<p style="margin:0 0 4px;font-size:15px;font-weight:bold;color:#17201f">${esc(es(l.route))}</p>
<p style="margin:0 0 6px;font-size:14px;color:#17201f">Quiere mudarse ${esc(es(l.timeline))} · ${esc(es(l.household))}${l.city ? ` · Zona: ${esc(es(l.city))}` : ""}</p>
<p style="margin:0;font-size:13px;color:#5d6967">Pasaporte: ${esc(es(l.citizenship))} · Ingresos: ${esc(es(l.monthly_income))} · ${esc(es(l.income_source))}</p>
<p style="margin:6px 0 0;font-size:12px;color:#5d6967">Llegó ${ago(l.created_at)} · contacto completo (nombre, email y teléfono) al recibirlo</p>
</div>`,
    )
    .join("");
  const zero = firm.credits === 0;
  return {
    subject: `${n} lead${n === 1 ? "" : "s"} que te has perdido hoy · ${BRAND}`,
    html: shell(
      n === 1 ? "Hoy te has perdido 1 lead" : `Hoy te has perdido ${n} leads`,
      p(
        `Hola ${esc(firm.contact_name || firm.company)}, hoy ${n === 1 ? "ha llegado este lead" : `han llegado estos ${n} leads`} y no ${
          n === 1 ? "te ha llegado" : "te han llegado"
        } a ti${zero ? ", porque no te quedaban créditos" : ""}. ${n === 1 ? "Aún tiene" : "Aún tienen"} plaza: cada lead se comparte con un máximo de 3 empresas.`,
      ) +
        cards +
        p(
          `<b>Si compras créditos ahora, te los enviamos al momento</b> con todos los datos de contacto, mientras sigan teniendo plaza (válido para leads de los últimos ${backlogDays} días). 1 crédito = 1 lead, a ${money(firm.price_cents)}.`,
        ) +
        button("Comprar créditos", `${appUrl()}/panel#creditos`) +
        `<p style="font-size:12px;line-height:1.5;color:#5d6967;margin:18px 0 0">Recibes este resumen porque tu empresa está registrada en ${esc(BRAND)}. <a href="${esc(optOutUrl)}" style="color:#5d6967">No quiero recibir más resúmenes</a>.</p>`,
    ),
  };
}

export function statementEmail(firm: Firm, monthLabel: string, rows: { date: Date; name: string; route: string }[]) {
  const lines = rows
    .map(
      (r) =>
        `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee;font-size:13px">${r.date.toISOString().slice(0, 10)}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;font-size:13px">${esc(r.name)}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;font-size:13px">${esc(es(r.route))}</td></tr>`,
    )
    .join("");
  return {
    subject: `Resumen de leads · ${monthLabel}`,
    html: shell(
      `Tu resumen de ${monthLabel}`,
      p(`Hola ${esc(firm.contact_name || firm.company)}, estos son los ${rows.length} leads que recibiste en ${monthLabel}. Los leads reportados como falsos y aceptados no aparecen.`) +
        `<table style="width:100%;border-collapse:collapse;margin:8px 0 14px">
<tr><th style="text-align:left;padding:6px 8px;font-size:12px;color:#5d6967">Fecha</th><th style="text-align:left;padding:6px 8px;font-size:12px;color:#5d6967">Lead</th><th style="text-align:left;padding:6px 8px;font-size:12px;color:#5d6967">Ruta</th></tr>
${lines}
</table>` +
        p(`Te quedan <b>${credits(firm.credits)}</b>.`) +
        button("Ver mi panel", `${appUrl()}/panel`),
    ),
  };
}

export function adminEmail(subject: string, lines: string[], link?: { label: string; href: string }) {
  return {
    subject: `[Lead Router] ${subject}`,
    html: shell(
      subject,
      lines.map((l) => `<p style="font-size:15px;line-height:1.5;margin:0 0 10px">${l}</p>`).join("") +
        (link ? `<p><a href="${esc(link.href)}" style="color:#0f5f5c;font-weight:bold">${esc(link.label)}</a></p>` : ""),
    ),
  };
}

// Alerts go to ADMIN_EMAIL; alsoTo adds more people (e.g. SIGNUP_ALERT_EMAIL for new firms).
export async function notifyAdmin(subject: string, lines: string[], link?: { label: string; href: string }, alsoTo?: string) {
  const to = [...new Set([process.env.ADMIN_EMAIL, alsoTo].map((x) => x?.trim()).filter((x): x is string => !!x))];
  if (to.length === 0) return;
  try {
    await sendMail({ to, ...adminEmail(subject, lines, link) });
  } catch (e) {
    console.error("admin notify failed", e);
  }
}

export { esc };
