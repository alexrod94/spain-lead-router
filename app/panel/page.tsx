import { BRAND, DISPUTE_DAYS, es, MAX_CREDITS_PER_PURCHASE, MIN_CREDITS_PER_PURCHASE, money, VAT_PERCENT } from "@/lib/config";
import { db, type Purchase } from "@/lib/db";
import { requireFirm } from "@/lib/firm-auth";
import { monthKey, monthRange } from "@/lib/routing";
import { buyCredits, signOut } from "./actions";
import { BuyCredits } from "./buy-credits";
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
};

const day = (d: Date) => new Date(d).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Madrid" });
const withinWindow = (d: Date) => Date.now() - new Date(d).getTime() <= DISPUTE_DAYS * 24 * 60 * 60 * 1000;

export default async function FirmPanel(props: { searchParams: Promise<{ pago?: string }> }) {
  const { pago } = await props.searchParams;
  const firm = await requireFirm();
  const sql = await db();
  const { start, end } = monthRange(monthKey());

  const [leads, purchases, ledger, [counts]] = await Promise.all([
    sql<LeadRow[]>`
      select d.id as delivery_id, d.status, d.created_at, d.dispute_token,
             l.name, l.email, l.phone, l.route, l.timeline, l.citizenship, l.income_source, l.monthly_income, l.household
      from deliveries d join leads l on l.id = d.lead_id
      where d.firm_id = ${firm.id}
      order by d.created_at desc limit 200`,
    sql<Purchase[]>`
      select * from purchases
      where firm_id = ${firm.id} and (status in ('paid','pending') or created_at > now() - interval '7 days')
      order by created_at desc limit 50`,
    sql<{ delta: number; kind: string; note: string; created_at: Date }[]>`
      select delta, kind, note, created_at from credit_ledger
      where firm_id = ${firm.id} order by created_at desc limit 30`,
    sql<{ month: number; total: number }[]>`
      select count(*) filter (where created_at >= ${start} and created_at < ${end} and status <> 'credited')::int as month,
             count(*) filter (where status <> 'credited')::int as total
      from deliveries where firm_id = ${firm.id}`,
  ]);

  return (
    <main className="wrap">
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
      {firm.status === "active" && firm.credits === 0 ? (
        <p className="notice">
          <b>No te quedan créditos.</b> Los nuevos leads van a otras empresas hasta que compres más.
        </p>
      ) : null}

      <div className="balance">
        <div className="stat hero">
          <div>
            <b>{firm.credits}</b>
            <span>{firm.credits === 1 ? "Crédito disponible" : "Créditos disponibles"}</span>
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
          <span>Precio por lead</span>
        </div>
      </div>

      <h2 id="leads">Tus leads</h2>
      <p className="muted small">
        Llámales cuanto antes: los leads que reciben respuesta en las primeras horas convierten mucho mejor. Si los datos de contacto son falsos, repórtalo
        en {DISPUTE_DAYS} días y te devolvemos el crédito.
      </p>
      <div className="table-wrap">
        <table className="stacked">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Contacto</th>
              <th>Caso</th>
              <th>Situación</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">Aún no has recibido leads. Te avisaremos por email en cuanto llegue el primero.</td>
              </tr>
            ) : null}
            {leads.map((l) => (
              <tr key={l.delivery_id}>
                <td className="small muted first" style={{ whiteSpace: "nowrap" }}>{day(l.created_at)}</td>
                <td className="contact">
                  <span className="lead-name">{l.name || "Sin nombre"}</span>
                  <div className="small">
                    <a href={`mailto:${l.email}`}>{l.email}</a>
                  </div>
                  {l.phone ? (
                    <div className="small">
                      <a href={`tel:${l.phone.replace(/[^+\d]/g, "")}`}>{l.phone}</a>
                    </div>
                  ) : null}
                </td>
                <td className="small" data-label="Caso">
                  <b>{es(l.route)}</b>
                  <div>Mudanza {es(l.timeline)}</div>
                  <div className="muted">{es(l.citizenship)}</div>
                </td>
                <td className="small" data-label="Situación">
                  <div>{es(l.income_source)}</div>
                  <div className="muted">
                    {es(l.monthly_income)} · {es(l.household)}
                  </div>
                </td>
                <td data-label="Estado">
                  <span className={`pill ${leadStatus[l.status].cls}`}>{leadStatus[l.status].label}</span>
                  {(l.status === "sent" || l.status === "failed") && withinWindow(l.created_at) ? (
                    <div className="small" style={{ marginTop: 6 }}>
                      <a href={`/disputa/${l.dispute_token}`}>Datos falsos</a>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 id="creditos">Comprar créditos</h2>
      <div className="card">
        <p>
          1 crédito = 1 lead. Compras los que quieras, desde {MIN_CREDITS_PER_PURCHASE}, a {money(firm.price_cents)} cada uno
          {VAT_PERCENT ? ` + IVA` : ""}. Los créditos no caducan.
        </p>
        {firm.status === "rejected" ? null : (
          <BuyCredits
            action={buyCredits}
            priceCents={firm.price_cents}
            vatPercent={VAT_PERCENT}
            min={MIN_CREDITS_PER_PURCHASE}
            max={MAX_CREDITS_PER_PURCHASE}
          />
        )}
      </div>

      <h2 id="compras">Tus compras</h2>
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
            {purchases.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">Todavía no has comprado créditos.</td>
              </tr>
            ) : null}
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

      <h2>Movimientos de créditos</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Concepto</th>
              <th className="num">Créditos</th>
            </tr>
          </thead>
          <tbody>
            {ledger.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">Sin movimientos.</td>
              </tr>
            ) : null}
            {ledger.map((m, i) => (
              <tr key={i}>
                <td className="small">{day(m.created_at)}</td>
                <td className="small">{(m.kind === "adjustment" || m.kind === "lead") && m.note ? m.note : ledgerLabel[m.kind] ?? m.kind}</td>
                <td className="num">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
