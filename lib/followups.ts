// Follow-up emails to agencies after their trial: the first 5 leads, paid with the free
// sign-up credits. They invite the agency to a call and to buy credits. The wording is Alex's;
// edit it here. {{FIRST_NAME}} and {{COMPANY}} are filled per agency.
import { appUrl, env, SIGNUP_BONUS_CREDITS } from "./config";
import { db, type Firm } from "./db";
import { esc, sendMail } from "./email";
import { signDigestOptOut } from "./signing";

export const FOLLOWUP_SENDER = "Alex Puerta";
export const BOOKING_URL = "https://tidycal.com/alexrod94/reunion-30-minutos";
// Replies to follow-ups go to both inboxes.
export const FOLLOWUP_EXTRA_REPLY_TO = "info@nomtaxconsulting.com";

export type Followup = {
  step: number;
  days: number; // after the agency's 5th lead
  needsNoCredits: boolean; // only send while the agency has no credits left
  subject: string;
  body: string;
};

export const FOLLOWUPS: Followup[] = [
  {
    step: 1,
    days: 2,
    needsNoCredits: false,
    subject: "¿Qué tal los 5 leads?",
    body: `Hola, {{FIRST_NAME}}:

Ya os han llegado los 5 leads de prueba y quería saber cómo os ha ido con ellos.

¿Habéis podido hablar con alguno? Me interesa sobre todo saber si encajaban con el tipo de cliente que buscáis en {{COMPANY}}, porque con eso puedo afinar los siguientes.

Si te va mejor contármelo por teléfono, aquí tienes mi agenda: ${BOOKING_URL}

Un saludo,
Alex Puerta
NomTax`,
  },
  {
    step: 2,
    days: 5,
    needsNoCredits: true,
    subject: "Los siguientes leads de {{COMPANY}}",
    body: `Hola, {{FIRST_NAME}}:

Siguen entrando personas que quieren mudarse a España y piden que les contacte una empresa. Ahora mismo no os las estoy pasando porque la prueba terminó.

Para seguir recibiéndolas, las condiciones son las que os conté: 30 € por lead, sin cuota mensual ni permanencia, y cada lead va como máximo a tres empresas. Si un lead tiene datos falsos, no se cobra.

Si antes quieres comentar algo de los 5 primeros (calidad, tipo de visado, lo que sea), lo vemos en una llamada de 15 minutos y lo ajusto: ${BOOKING_URL}

¿Os los reactivo?

Alex`,
  },
  {
    step: 3,
    days: 9,
    needsNoCredits: true,
    subject: "¿Cierro vuestra plaza?",
    body: `Hola, {{FIRST_NAME}}:

No he sabido de vosotros, así que supongo que ahora no es el momento o que los leads no os encajaron.

Trabajo con pocas empresas a la vez para no repartir cada lead entre demasiadas, así que voy a ofrecer vuestra plaza a otra firma. Si preferís mantenerla, respóndeme a este correo o reserva aquí: ${BOOKING_URL}

Y si no os interesó, te agradecería que me dijeras por qué en una línea. Me ayuda a mejorar lo que envío.

Un saludo,
Alex`,
  },
];

// Which follow-up is due now, or null. Pure, so it can be unit tested.
// At most one per run, the earliest one not yet sent; the sequence stops for good once the
// agency has bought credits.
export function dueFollowup(s: {
  trialEndedAt: Date | null; // when its 5th lead arrived
  sentSteps: number[];
  credits: number;
  hasPurchased: boolean;
  now: Date;
}): Followup | null {
  if (!s.trialEndedAt || s.hasPurchased) return null;
  const next = FOLLOWUPS.find((f) => !s.sentSteps.includes(f.step));
  if (!next) return null;
  const dueAt = s.trialEndedAt.getTime() + next.days * 24 * 60 * 60 * 1000;
  if (s.now.getTime() < dueAt) return null;
  if (next.needsNoCredits && s.credits > 0) return null; // wait until its credits run out
  return next;
}

export function fillFollowup(f: Followup, firm: Pick<Firm, "contact_name" | "company">) {
  const first = (firm.contact_name || "").trim().split(/\s+/)[0] || "";
  const fill = (t: string) =>
    t
      .replaceAll("Hola, {{FIRST_NAME}}:", first ? `Hola, ${first}:` : "Hola:")
      .replaceAll("{{FIRST_NAME}}", first)
      .replaceAll("{{COMPANY}}", firm.company);
  return { subject: fill(f.subject), body: fill(f.body) };
}

// Plain, personal-looking email: no template, links clickable, plus the required opt-out line.
export function followupEmail(f: Followup, firm: Pick<Firm, "contact_name" | "company">, optOutUrl: string) {
  const { subject, body } = fillFollowup(f, firm);
  const optOut = "Si no quieres recibir más correos como este, puedes darte de baja aquí";
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">` +
    body
      .split(/\n{2,}/)
      .map((para) => `<p style="margin:0 0 14px">${esc(para).replace(/\n/g, "<br>").replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`)
      .join("") +
    `<p style="margin:24px 0 0;font-size:12px;color:#888">${optOut}: <a href="${esc(optOutUrl)}" style="color:#888">${esc(optOutUrl)}</a></p></div>`;
  const text = `${body}\n\n--\n${optOut}: ${optOutUrl}`;
  return { subject, html, text };
}

// Sends each agency the follow-up that is due. Agencies that opted out of our emails, are paused
// or rejected, or can't take leads (monthly cap 0, like the demo account) are skipped.
export async function sendFollowups(now = new Date()) {
  const sql = await db();
  const firms = await sql<
    (Firm & { trial_ended_at: Date | null; sent_steps: number[]; has_purchased: boolean })[]
  >`
    select f.*,
      (select d.created_at from deliveries d
        where d.firm_id = f.id and not d.gift and d.status not in ('credited','dismissed')
        order by d.created_at offset ${SIGNUP_BONUS_CREDITS - 1} limit 1) as trial_ended_at,
      coalesce((select array_agg(step) from firm_followups x where x.firm_id = f.id), '{}') as sent_steps,
      exists (select 1 from purchases p where p.firm_id = f.id and p.status = 'paid') as has_purchased
    from firms f
    where f.status = 'active' and f.daily_digest and (f.monthly_cap is null or f.monthly_cap > 0)`;

  const sent: string[] = [];
  const failed: string[] = [];
  for (const f of firms) {
    const due = dueFollowup({
      trialEndedAt: f.trial_ended_at ? new Date(f.trial_ended_at) : null,
      sentSteps: f.sent_steps.map(Number),
      credits: f.credits,
      hasPurchased: f.has_purchased,
      now,
    });
    if (!due) continue;
    // Claim the step first, so a second run at the same time can't send it twice.
    const [claimed] = await sql`insert into firm_followups (firm_id, step) values (${f.id}, ${due.step})
                                on conflict do nothing returning step`;
    if (!claimed) continue;
    const optOut = `${appUrl()}/resumen/baja?f=${f.id}&s=${signDigestOptOut(f.id, env("AUTH_SECRET"))}`;
    try {
      const replyTo = [process.env.ADMIN_EMAIL, FOLLOWUP_EXTRA_REPLY_TO].filter((a): a is string => !!a);
      await sendMail({ to: f.email, fromName: FOLLOWUP_SENDER, replyTo, ...followupEmail(due, f, optOut) });
      sent.push(`${f.company}: email ${due.step}`);
    } catch (e) {
      await sql`delete from firm_followups where firm_id = ${f.id} and step = ${due.step}`; // retry tomorrow
      failed.push(`${f.company}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { sent, failed };
}
