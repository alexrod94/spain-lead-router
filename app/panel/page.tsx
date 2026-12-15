import { BACKLOG_DAYS, BRAND, DISPUTE_DAYS, NOT_INTERESTED_DAYS, es, MAX_CREDITS_PER_PURCHASE, MIN_CREDITS_PER_PURCHASE, money, VAT_PERCENT } from "@/lib/config";
import { missedLeadsFor } from "@/lib/digest";
import { db, type Purchase } from "@/lib/db";
import { requireFirm } from "@/lib/firm-auth";
import { VOLUME_DISCOUNTS } from "@/lib/pricing";
import { monthKey, monthRange } from "@/lib/routing";
import { buyCredits, notInterested, saveLeadFilters, signOut } from "./actions";
import { BuyCredits } from "./buy-credits";
import { NotInterested } from "./not-interested";
import { filtersSummary, LeadFiltersForm } from "../lead-filters";
import { BrandBar } from "../brand";

export const dynamic = "force-dynamic";
export const metadata = { title: `Mi panel · ${BRAND}` };

type LeadRow = {
  delivery_id: string;
  status: "queued" | "sent" | "failed" | "disputed" | "credited";
  created_at: Date;
  dispute_token: string;
  name: string;
  email: string;
  phone: string;
  route: string;
  timeline: string;
  citizenship: string;
  income_source: string;
  monthly_income: string;
  household: string;
  city: string;
  gift: boolean;
};

const leadStatus: Record<LeadRow["status"], { label: string; cls: string }> = {
  queued: { label: "Enviando", cls: "warn" },
  sent: { label: "Entregado", cls: "ok" },
  failed: { label: "Entregado", cls: "ok" }, // the email failed, but the lead is here
  disputed: { label: "Reportado", cls: "warn" },
  credited: { label: "Crédito devuelto", cls: "muted" },
};

const purchaseStatus: Record<Purchase["status"], { label: string; cls: string }> = {
  pending: { label: "Pendiente de pago", cls: "warn" },
  paid: { label: "Pagado", cls: "ok" },
  failed: { label: "Pago fallido", cls: "bad" },
  expired: { label: "No completado", cls: "muted" },
};

const ledgerLabel: Record<string, string> = {
  signup_bonus: "Créditos de bienvenida",
  purchase: "Compra",
  lead: "Lead recibido",
  refund: "Devolución (datos falsos)",
  adjustment: "Ajuste",
  not_interested: "Lead no interesado (crédito devuelto)",
};

const FLAGS: Record<string, string> = {
  "United Kingdom": "🇬🇧",
  "United States": "🇺🇸",
  Canada: "🇨🇦",
  "Australia or New Zealand": "🇦🇺",
  "An EU or EEA country, or Switzerland": "🇪🇺",
};
const ROUTE_CLASS: Record<string, string> = {
  "Digital Nomad Visa": "dnv",
  "Non-Lucrative Visa": "nlv",
  "Work permit": "work",
  "Needs a closer look": "review",
  "EU citizen (no visa)": "eu",
};
const URGENT = ["Within 3 months"];
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
const hoursAgo = (d: Date) => (Date.now() - new Date(d).getTime()) / 3600000;
const received = (d: Date) => {
  const h = hoursAgo(d);
  if (h < 1) return "hace un momento";
  if (h < 24) return `hace ${Math.floor(h)} h`;
  if (h < 48) return "ayer";
  return day(d);
};

function Icon({ name }: { name: "mail" | "phone" | "whatsapp" }) {
  const paths = {
    mail: "M4 6h16v12H4z M4 7l8 6 8-6",
    phone: "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z",
    whatsapp: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z M8.5 8.5c.3 2.6 2.4 5 5 6l1.4-1.2 2 1-.3 1.6c-.3.6-1 .9-1.6.8-4-.6-7.3-3.9-7.9-7.9-.1-.6.2-1.3.8-1.6l1.6-.3 1 2z",
  };
  return (
    <svg className="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const day = (d: Date) => new Date(d).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Madrid" });
const withinDays = (d: Date, days: number) => Date.now() - new Date(d).getTime() <= days * 24 * 60 * 60 * 1000;
const withinWindow = (d: Date) => withinDays(d, DISPUTE_DAYS);

export default async function FirmPanel(props: { searchParams: Promise<{ pago?: string; descartado?: string; filtros?: string }> }) {
  const { pago, descartado, filtros } = await props.searchParams;
  const firm = await requireFirm();
  const sql = await db();
  const { start, end } = monthRange(monthKey());
  const noCredits = firm.status === "active" && firm.credits === 0;

  const [leads, purchases, ledger, [counts], missed] = await Promise.all([
    sql<LeadRow[]>`
      select d.id as delivery_id, d.status, d.created_at, d.dispute_token, d.gift,
             l.name, l.email, l.phone, l.route, l.timeline, l.citizenship, l.income_source, l.monthly_income, l.household, l.city
      from deliveries d join leads l on l.id = d.lead_id
      where d.firm_id = ${firm.id} and d.status <> 'dismissed'
      order by d.created_at desc limit 200`,
    sql<Purchase[]>`
      select * from purchases
      where firm_id = ${firm.id} and (status in ('paid','pending') or created_at > now() - interval '7 days')
      order by created_at desc limit 50`,
    sql<{ delta: number; kind: string; note: string; created_at: Date }[]>`
      select delta, kind, note, created_at from credit_ledger
      where firm_id = ${firm.id} order by created_at desc limit 30`,
    sql<{ month: number; total: number; fresh: number }[]>`
      select count(*) filter (where created_at >= ${start} and created_at < ${end})::int as month,
             count(*)::int as total,
             count(*) filter (where created_at > now() - interval '48 hours')::int as fresh
      from deliveries where firm_id = ${firm.id} and status not in ('credited','dismissed')`,
    noCredits ? missedLeadsFor(firm.id, new Date(Date.now() - BACKLOG_DAYS * 24 * 60 * 60 * 1000)) : Promise.resolve([]),
  ]);
  const firstName = (firm.contact_name || "").trim().split(/\s+/)[0];

  return (
    <main className="wrap panel">
      <BrandBar
        href="/panel"
        right={
          <>
            <span className="who">
              <b>{firm.company}</b>
            </span>
            <form action={signOut}>
              <button className="ghost small" type="submit">Salir</button>
            </form>
          </>
        }
      />

      {pago === "ok" ? (
        <p className="notice good">¡Pago recibido! Los créditos se añaden en cuanto Stripe lo confirma, normalmente en segundos. Recarga la página si aún no los ves.</p>
      ) : null}
      {filtros === "ok" ? <p className="notice good">Preferencias guardadas. Los próximos leads ya llegan con estos filtros.</p> : null}
      {descartado === "credito" ? <p className="notice good">Lead quitado de tu panel. Te hemos devuelto 1 crédito.</p> : null}
      {descartado === "regalo" ? <p className="notice good">Lead quitado de tu panel. Era un regalo, así que no usó ningún crédito.</p> : null}
      {pago === "cancelado" ? <p className="notice">Has cancelado el pago. No se te ha cobrado nada.</p> : null}
      {pago === "error" ? <p className="notice">No hemos podido abrir el pago. Inténtalo de nuevo en un momento o responde a cualquiera de nuestros emails.</p> : null}
      {pago === "cantidad" ? (
        <p className="notice">
          Elige entre {MIN_CREDITS_PER_PURCHASE} y {MAX_CREDITS_PER_PURCHASE} créditos.
        </p>
      ) : null}
      {firm.status === "pending" ? (
        <p className="notice">Estamos revisando tu cuenta. En cuanto la aprobemos empezarás a recibir leads con tus créditos.</p>
      ) : null}
      {firm.status === "paused" ? <p className="notice">Tu cuenta está en pausa y no recibe leads. Escríbenos para reactivarla.</p> : null}

      <section className="welcome">
        <h1>Hola{firstName ? `, ${firstName}` : ""}</h1>
        <p className="muted">
          {counts.fresh > 0
            ? `Tienes ${counts.fresh} lead${counts.fresh === 1 ? "" : "s"} de las últimas 48 horas: contáctalos cuanto antes.`
            : counts.total > 0
              ? "Aquí tienes todos tus leads, tu saldo y tus compras."
              : "Aquí verás cada lead en cuanto llegue. También te los enviamos por email al momento."}
        </p>
      </section>

      <div className="balance">
        <div className={`stat hero${noCredits ? " empty" : ""}`}>
          <div>
            <b>{firm.credits}</b>
            <span>{firm.credits === 1 ? "Crédito disponible" : "Créditos disponibles"}</span>
            {noCredits ? <p className="hero-note">Sin créditos, los nuevos leads van a otras empresas.</p> : null}
          </div>
          <a className="btn" href="#creditos">Comprar créditos</a>
        </div>
        <div className="stat">
          <b>{counts.month}</b>
          <span>Leads este mes</span>
        </div>
        <div className="stat">
          <b>{counts.total}</b>
          <span>Leads en total</span>
        </div>
        <div className="stat">
          <b>{money(firm.price_cents)}</b>
          <span>Por lead</span>
        </div>
      </div>

      <details className="card history filters-card" id="filtros" open={filtros === "ok" ? true : undefined}>
        <summary>
          <span>
            <b>Qué leads quieres recibir</b>
            <span className="muted small" style={{ display: "block" }}>
              {filtersSummary(firm.lead_filters)}
            </span>
          </span>
        </summary>
        <p className="small muted" style={{ margin: "14px 0" }}>
          Elige solo los leads que encajan con tu empresa. Cuantos más filtros pongas, menos leads recibirás: los que no encajen van a otras
          empresas y no gastan tus créditos.
        </p>
        <LeadFiltersForm action={saveLeadFilters} filters={firm.lead_filters} submitLabel="Guardar preferencias" idPrefix="mine" />
      </details>

      {missed.length > 0 ? (
        <section className="missed card">
          <div className="missed-head">
            <div>
              <h2>
                Esta semana te has perdido {missed.length} lead{missed.length === 1 ? "" : "s"}
              </h2>
              <p className="muted small">
                Aún tienen plaza. Si compras créditos ahora, te los enviamos al momento con nombre, email y teléfono.
              </p>
            </div>
            <a className="btn" href="#creditos">Recibirlos</a>
          </div>
          <div className="missed-list">
            {missed.slice(0, 6).map((m, i) => (
              <div className="missed-item" key={i}>
                <span className={`route ${ROUTE_CLASS[m.route] ?? "review"}`}>{es(m.route)}</span>
                <span className="small">
                  {FLAGS[m.citizenship] ?? "🌍"} {es(m.citizenship)} · Mudanza {es(m.timeline)} · {es(m.household)}
                </span>
                <span className="redacted" aria-label="Datos ocultos hasta recibir el lead">
                  ████████ · ███████@█████.com
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="section-head" id="leads">
        <h2>Tus leads</h2>
        <p className="muted small">
          Los leads que reciben respuesta en las primeras horas convierten mucho mejor. ¿No le interesa? Pulsa «No interesado» en los primeros{" "}
          {NOT_INTERESTED_DAYS} días y te devolvemos el crédito. ¿Datos de contacto falsos? Repórtalo en {DISPUTE_DAYS} días.
        </p>
      </div>
      {leads.length === 0 ? (
        <div className="card empty-state">
          <p>
            <b>Aún no has recibido leads.</b>
          </p>
          <p className="muted small">Te avisaremos por email en cuanto llegue el primero, y aparecerá aquí.</p>
        </div>
      ) : (
        <div className="lead-list">
          {leads.map((l) => {
            const digits = l.phone.replace(/[^+\d]/g, "");
            const fresh = hoursAgo(l.created_at) < 48;
            return (
              <article className="lead" key={l.delivery_id}>
                <div className="lead-head">
                  <span className="avatar" aria-hidden="true">
                    {initials(l.name)}
                  </span>
                  <div className="lead-who">
                    <div className="lead-name">
                      {l.name || "Sin nombre"}
                      {fresh ? <span className="badge new">Nuevo</span> : null}
                      {l.gift ? <span className="badge gift">Regalo</span> : null}
                    </div>
                    <div className="small muted">Recibido {received(l.created_at)}</div>
                  </div>
                  <span className={`route ${ROUTE_CLASS[l.route] ?? "review"}`}>{es(l.route)}</span>
                </div>

                <div className="chips">
                  <span className={`chip${URGENT.includes(l.timeline) ? " hot" : ""}`}>Mudanza {es(l.timeline)}</span>
                  <span className="chip">
                    {FLAGS[l.citizenship] ?? "🌍"} {es(l.citizenship)}
                  </span>
                  <span className="chip">{es(l.household)}</span>
                  {l.city ? <span className="chip">📍 {es(l.city)}</span> : null}
                  <span className="chip">{es(l.monthly_income)}</span>
                </div>
                <p className="small muted lead-income">Ingresos: {es(l.income_source)}</p>

                <div className="lead-contact small">
                  <span>{l.email}</span>
                  {l.phone ? <span>{l.phone}</span> : <span className="muted">Sin teléfono: prefiere email</span>}
                </div>

                <div className="lead-actions">
                  <a className="btn small" href={`mailto:${l.email}`}>
                    <Icon name="mail" /> Email
                  </a>
                  {l.phone ? (
                    <a className="btn small ghost" href={`tel:${digits}`}>
                      <Icon name="phone" /> Llamar
                    </a>
                  ) : null}
                  {digits.startsWith("+") ? (
                    <a className="btn small ghost" href={`https://wa.me/${digits.slice(1)}`} target="_blank" rel="noreferrer">
                      <Icon name="whatsapp" /> WhatsApp
                    </a>
                  ) : null}
                  <span className="spacer" />
                  <span className={`pill ${leadStatus[l.status].cls}`}>{leadStatus[l.status].label}</span>
                  {(l.status === "sent" || l.status === "failed") && withinWindow(l.created_at) ? (
                    <a className="small muted" href={`/disputa/${l.dispute_token}`}>
                      Datos falsos
                    </a>
                  ) : null}
                  {(l.status === "sent" || l.status === "failed") && withinDays(l.created_at, NOT_INTERESTED_DAYS) ? <NotInterested action={notInterested} deliveryId={l.delivery_id} gift={l.gift} /> : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="section-head" id="creditos">
        <h2>Comprar créditos</h2>
        <p className="muted small">
          1 crédito = 1 lead, a {money(firm.price_cents)}
          {VAT_PERCENT ? " + IVA" : ""}. Desde {MIN_CREDITS_PER_PURCHASE} crédito, sin cuota ni permanencia. Los créditos no caducan.{" "}
          {VOLUME_DISCOUNTS.slice()
            .reverse()
            .map((t) => `${t.percent}% de descuento desde ${t.min} créditos`)
            .join(" · ")}
          .
        </p>
      </div>
      {firm.status === "rejected" ? null : (
        <BuyCredits action={buyCredits} priceCents={firm.price_cents} vatPercent={VAT_PERCENT} min={MIN_CREDITS_PER_PURCHASE} max={MAX_CREDITS_PER_PURCHASE} />
      )}

      <details className="card history" id="compras">
        <summary>
          <b>Historial de compras y créditos</b>
          <span className="muted small">
            {purchases.length} compra{purchases.length === 1 ? "" : "s"} · {ledger.length} movimiento{ledger.length === 1 ? "" : "s"}
          </span>
        </summary>
        <h3>Compras</h3>
        {purchases.length === 0 ? (
          <p className="muted small">Todavía no has comprado créditos.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th className="num">Créditos</th>
                  <th className="num">Importe</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{day(p.paid_at ?? p.created_at)}</td>
                    <td className="num">{p.credits}</td>
                    <td className="num">{money(p.total_cents)}</td>
                    <td>
                      <span className={`pill ${purchaseStatus[p.status].cls}`}>{purchaseStatus[p.status].label}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <h3>Movimientos de créditos</h3>
        <div className="table-wrap">
          <table>
            <tbody>
              {ledger.map((m, i) => (
                <tr key={i}>
                  <td className="small muted">{day(m.created_at)}</td>
                  <td className="small">{(m.kind === "adjustment" || m.kind === "lead") && m.note ? m.note : ledgerLabel[m.kind] ?? m.kind}</td>
                  <td className={`num ${m.delta > 0 ? "plus" : ""}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </main>
  );
}
