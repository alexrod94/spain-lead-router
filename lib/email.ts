import { appUrl, DISPUTE_DAYS, env, es, money, SIGNUP_BONUS_CREDITS } from "./config";
import type { Firm, Lead, Purchase } from "./db";

type Mail = { to: string; subject: string; html: string; replyTo?: string };

export async function sendMail({ to, subject, html, replyTo }: Mail): Promise<{ id: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env("EMAIL_FROM"),
      to: [to],
      subject,
      html,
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
  return `<!doctype html><html><body style="margin:0;background:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<div style="max-width:600px;margin:0 auto;padding:24px 16px">
<div style="background:#ffffff;border-radius:10px;padding:28px 24px;border:1px solid #e6e0d6">
<p style="margin:0 0 6px;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#b0121b;font-weight:bold">Hispanic Nomad · Leads España</p>
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.25">${esc(title)}</h1>
${body}
</div>
<p style="font-size:12px;color:#6b665e;margin:16px 4px">Hispanic Nomad · ${esc(process.env.ADMIN_EMAIL ?? "")}</p>
</div></body></html>`;
}

function row(label: string, value: string, link?: string): string {
  const v = link ? `<a href="${esc(link)}" style="color:#b0121b">${esc(value)}</a>` : esc(value || "—");
  return `<tr><td style="padding:8px 10px;border-bottom:1px solid #eee;color:#6b665e;font-size:14px;width:42%">${esc(label)}</td><td style="padding:8px 10px;border-bottom:1px solid #eee;font-size:15px;font-weight:bold">${v}</td></tr>`;
}

function button(label: string, href: string): string {
  return `<p style="margin:18px 0"><a href="${esc(href)}" style="display:inline-block;background:#b0121b;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:8px">${esc(label)}</a></p>`;
}

const p = (html: string) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${html}</p>`;
const credits = (n: number) => `${n} crédito${n === 1 ? "" : "s"}`;

export function leadEmail(firm: Firm, lead: Lead, disputeToken: string, test = false) {
  const subject = `${test ? "[PRUEBA] " : ""}Nuevo lead: ${es(lead.route)}, mudanza ${es(lead.timeline)}`;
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
</table>
<p style="font-size:14px;line-height:1.5;margin:0 0 10px"><b>Consejo:</b> los leads que reciben respuesta en las primeras horas convierten mucho mejor. Este lead se ha enviado como máximo a 3 empresas.</p>
<p style="font-size:14px;line-height:1.5;margin:0 0 10px">Este lead ha usado 1 crédito. Tienes todos tus leads y tu saldo en <a href="${appUrl()}/panel" style="color:#b0121b">tu panel</a>.</p>
<p style="font-size:14px;line-height:1.5;margin:0">¿Los datos de contacto son falsos? Avísanos en los próximos ${DISPUTE_DAYS} días y te devolvemos el crédito: <a href="${appUrl()}/disputa/${disputeToken}" style="color:#b0121b">reportar datos falsos</a>.</p>`,
  );
  return { subject, html };
}

export function firmReceivedEmail(firm: Pick<Firm, "company" | "contact_name">) {
  return {
    subject: "Hemos recibido tu solicitud · Leads España",
    html: shell(
      "Solicitud recibida",
      p(`Hola ${esc(firm.contact_name || firm.company)}, gracias por apuntarte. Revisamos cada empresa a mano y te escribiremos en cuanto tu cuenta esté activa.`) +
        p(`Empiezas con <b>${credits(SIGNUP_BONUS_CREDITS)} gratis</b>: tus primeros ${SIGNUP_BONUS_CREDITS} leads no te cuestan nada.`),
    ),
  };
}

export function firmApprovedEmail(firm: Firm) {
  return {
    subject: "Tu cuenta está activa · Leads España",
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
    subject: "Tu enlace de acceso · Leads España",
    html: shell(
      "Entra en tu panel",
      p(`Hola ${esc(firm.contact_name || firm.company)}, pulsa el botón para entrar en tu panel. El enlace sirve una sola vez y caduca en ${minutes} minutos.`) +
        button("Entrar en mi panel", link) +
        `<p style="font-size:13px;line-height:1.5;color:#6b665e;margin:0">Si no has pedido este enlace, ignora este email.</p>`,
    ),
  };
}

export function outOfCreditsEmail(firm: Firm) {
  return {
    subject: "Te has quedado sin créditos · Leads España",
    html: shell(
      "Te has quedado sin créditos",
      p(`Hola ${esc(firm.contact_name || firm.company)}, acabas de recibir un lead con tu último crédito. Hasta que compres más, los nuevos leads irán a otras empresas.`) +
        p(`Puedes comprar desde 1 crédito, a ${money(firm.price_cents)} cada uno.`) +
        button("Comprar créditos", `${appUrl()}/panel`),
    ),
  };
}

export function purchaseConfirmedEmail(firm: Firm, purchase: Purchase) {
  return {
    subject: `Pago recibido: ${credits(purchase.credits)} · Leads España`,
    html: shell(
      "Pago recibido",
      p(`Hola ${esc(firm.contact_name || firm.company)}, hemos recibido tu pago de <b>${money(purchase.total_cents)}</b> y hemos añadido <b>${credits(purchase.credits)}</b> a tu cuenta.`) +
        p(`Saldo actual: <b>${credits(firm.credits)}</b>. Te enviaremos la factura en los próximos días.`) +
        button("Ver mi panel", `${appUrl()}/panel`),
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
<tr><th style="text-align:left;padding:6px 8px;font-size:12px;color:#6b665e">Fecha</th><th style="text-align:left;padding:6px 8px;font-size:12px;color:#6b665e">Lead</th><th style="text-align:left;padding:6px 8px;font-size:12px;color:#6b665e">Ruta</th></tr>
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
        (link ? `<p><a href="${esc(link.href)}" style="color:#b0121b;font-weight:bold">${esc(link.label)}</a></p>` : ""),
    ),
  };
}

export async function notifyAdmin(subject: string, lines: string[], link?: { label: string; href: string }) {
  const to = process.env.ADMIN_EMAIL;
  if (!to) return;
  try {
    await sendMail({ to, ...adminEmail(subject, lines, link) });
  } catch (e) {
    console.error("admin notify failed", e);
  }
}

export { esc };
