"use client";

import { useState } from "react";

const eur = (cents: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(cents / 100);

export function BuyCredits(props: {
  action: (formData: FormData) => void | Promise<void>;
  priceCents: number;
  vatPercent: number;
  min: number;
  max: number;
}) {
  const [n, setN] = useState(10);
  const valid = Number.isInteger(n) && n >= props.min && n <= props.max;
  const net = valid ? n * props.priceCents : 0;
  const vat = Math.round((net * props.vatPercent) / 100);

  return (
    <form action={props.action} className="stack">
      <div className="row">
        {[5, 10, 25].map((q) => (
          <button key={q} type="button" className={`ghost small${n === q ? " selected" : ""}`} onClick={() => setN(q)}>
            {q} créditos
          </button>
        ))}
      </div>
      <label style={{ maxWidth: 220 }}>
        Créditos (mínimo {props.min})
        <input
          id="credits"
          name="credits"
          type="number"
          min={props.min}
          max={props.max}
          step={1}
          required
          value={Number.isNaN(n) ? "" : n}
          onChange={(e) => setN(e.target.valueAsNumber)}
        />
      </label>
      <p style={{ margin: 0 }}>
        {valid ? (
          <>
            Total: <b>{eur(net + vat)}</b>
            <span className="muted small">
              {" "}
              ({n} × {eur(props.priceCents)}
              {vat ? ` + IVA ${eur(vat)}` : ""})
            </span>
          </>
        ) : (
          <span className="muted">Elige entre {props.min} y {props.max} créditos.</span>
        )}
      </p>
      <div>
        <button type="submit" disabled={!valid}>
          Pagar con tarjeta
        </button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        El pago se hace en Stripe. Los créditos se añaden en cuanto se confirma y te enviamos la factura.
      </p>
    </form>
  );
}
