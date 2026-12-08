import { redirect } from "next/navigation";
import { appUrl, DISPUTE_DAYS, LEAD_SOURCE, LEAD_PRICE_CENTS, MAX_FIRMS_PER_LEAD, money, SIGNUP_BONUS_CREDITS } from "@/lib/config";
import { grantSignupBonus } from "@/lib/credits";
import { deliverBacklogToFirm } from "@/lib/leads";
import { db, type Firm } from "@/lib/db";
import { firmApprovedEmail, firmReceivedEmail, notifyAdmin, sendMail } from "@/lib/email";
import { BrandBar } from "../brand";

export const dynamic = "force-dynamic";

async function signUp(formData: FormData) {
  "use server";
  if (String(formData.get("website_confirm") ?? "") !== "") redirect("/unete/gracias"); // honeypot
  const company = String(formData.get("company") ?? "").trim();
  const contact_name = String(formData.get("contact_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim();
  const website = String(formData.get("website") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();
  const terms = formData.get("terms") === "on";
  if (!company || !email.includes("@") || !terms) redirect("/unete?error=1");

  // New firms are approved automatically and can receive leads straight away. Signing up again
  // with the same email only updates the details: it never re-activates a paused or rejected firm.
  const sql = await db();
  const firm = await sql.begin(async (tx) => {
    const [f] = await tx<{ id: string }[]>`
      insert into firms (company, contact_name, email, phone, website, notes, status, approved_at)
      values (${company}, ${contact_name}, ${email}, ${phone}, ${website}, ${notes}, 'active', now())
      on conflict (email) do update set
        company = excluded.company, contact_name = excluded.contact_name,
        phone = excluded.phone, website = excluded.website, notes = excluded.notes
      returning id`;
    await grantSignupBonus(tx, f.id); // once per firm, even if they sign up twice
    const [full] = await tx<Firm[]>`select * from firms where id = ${f.id}`;
    return full;
  });
  const active = firm.status === "active";

  try {
    await sendMail({ to: email, ...(active ? firmApprovedEmail(firm) : firmReceivedEmail({ company, contact_name })) });
  } catch (e) {
    console.error("firm welcome email failed", e);
  }
  await notifyAdmin(
    active ? `New firm signed up: ${company}` : `Firm signed up again (status: ${firm.status}): ${company}`,
    [
      `${contact_name} · ${email} · ${phone}`,
      website ? `Web: ${website}` : "",
      notes ? `Notes: ${notes}` : "",
      active
        ? `It was approved automatically, has ${firm.credits} credits and starts receiving leads now. If it isn't a genuine relocation firm, press <b>Pause</b> in Firms.`
        : "Its status didn't change.",
    ].filter(Boolean),
    { label: "Open firms", href: `${appUrl()}/admin/firms` },
    process.env.SIGNUP_ALERT_EMAIL,
  );
  // A new firm's free credits go straight to the recent leads it can still get.
  if (active) {
    try {
      await deliverBacklogToFirm(firm.id);
    } catch (e) {
      console.error("backlog after sign-up failed", e);
    }
  }
  redirect(active ? "/unete/gracias" : "/unete/gracias?revision=1");
}

export default async function JoinPage(props: { searchParams: Promise<{ error?: string }> }) {
  const searchParams = await props.searchParams;
  return (
    <main className="wrap narrow">
      <BrandBar right={<a className="small" href="/panel/login">Entrar en mi panel</a>} />
      <p className="kicker">Para empresas de reubicación en España</p>
      <h1>Recibe leads de personas que quieren mudarse a España</h1>
      <p className="lede">
        Ciudadanos de Reino Unido, Estados Unidos, Canadá y Australia hacen {LEAD_SOURCE} para saber qué visado encaja con su caso. Quienes lo
        piden expresamente reciben una valoración gratuita de hasta {MAX_FIRMS_PER_LEAD} empresas de reubicación. La tuya puede ser una de ellas.
      </p>

      <div className="perks">
        <div className="perk">
          <b>{SIGNUP_BONUS_CREDITS} leads gratis</b>
          <span>para empezar, sin tarjeta</span>
        </div>
        <div className="perk">
          <b>{money(LEAD_PRICE_CENTS)}</b>
          <span>por lead después, sin cuota ni permanencia</span>
        </div>
        <div className="perk">
          <b>Máx. {MAX_FIRMS_PER_LEAD} empresas</b>
          <span>por lead, por turnos</span>
        </div>
      </div>

      <h2>Cómo funciona</h2>
      <ol className="steps">
        <li>
          <span>
            <b>Te apuntas aquí</b> y tu cuenta queda activa al momento, con {SIGNUP_BONUS_CREDITS} créditos gratis: 1 crédito = 1 lead.
          </span>
        </li>
        <li>
          <span>
            <b>Cada lead llega a tu email al momento</b>, con nombre, email, teléfono, ruta de visado, ingresos y plazo. También los tienes todos en tu
            panel.
          </span>
        </li>
        <li>
          <span>
            <b>Solo leads que encajan:</b> han pedido expresamente que les contacte una empresa de reubicación y quieren mudarse en menos de 12 meses.
            Cada lead llega con su ruta probable de visado (nómada digital, no lucrativa, permiso de trabajo o «pendiente de valorar»).
          </span>
        </li>
        <li>
          <span>
            <b>Compras créditos cuando quieras</b> desde tu panel, desde 1 crédito, con tarjeta. Si los datos de contacto de un lead son falsos, lo
            reportas en {DISPUTE_DAYS} días y te devolvemos el crédito.
          </span>
        </li>
      </ol>

      <h2>Apúntate</h2>
      {searchParams.error ? <p className="notice">Revisa los campos: empresa, email y aceptar las condiciones son obligatorios.</p> : null}

      <form action={signUp} className="stack card">
        <div className="form-grid">
          <label>
            Empresa
            <input id="company" name="company" type="text" required autoComplete="organization" />
          </label>
          <label>
            Persona de contacto
            <input id="contact_name" name="contact_name" type="text" autoComplete="name" />
          </label>
          <label className="full">
            Email donde quieres recibir los leads
            <input id="email" name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Teléfono
            <input id="phone" name="phone" type="tel" autoComplete="tel" />
          </label>
          <label>
            Web
            <input id="website" name="website" type="url" placeholder="https://" />
          </label>
          <label className="full">
            ¿Algo que debamos saber? <span className="muted small">Visados que gestionáis, idiomas, ciudades</span>
            <textarea id="notes" name="notes" rows={3} />
          </label>
        </div>
        <div className="hp" aria-hidden="true">
          <label>
            No rellenar
            <input id="website_confirm" name="website_confirm" type="text" tabIndex={-1} autoComplete="off" />
          </label>
        </div>
        <label className="check">
          <input id="terms" name="terms" type="checkbox" required />
          <span>
            Acepto recibir leads compartidos con hasta {MAX_FIRMS_PER_LEAD} empresas, pagados por adelantado con créditos ({money(LEAD_PRICE_CENTS)} por
            lead) tras los {SIGNUP_BONUS_CREDITS} gratis. Usaré los datos solo para ofrecer mis servicios a esa persona.
          </span>
        </label>
        <div>
          <button className="big" type="submit">Quiero recibir leads</button>
        </div>
      </form>
      <p className="small muted" style={{ marginTop: 16 }}>
        ¿Ya tienes cuenta? <a href="/panel/login">Entra en tu panel</a>.
      </p>
    </main>
  );
}
