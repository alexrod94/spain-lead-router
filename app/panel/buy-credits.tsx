"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

const eur = (cents: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const PACKS = [5, 10, 25];
const POPULAR = 10;

function PayButton({ label, disabled }: { label: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className="big" type="submit" disabled={disabled || pending}>
      {pending ? "Abriendo el pago…" : label}
    </button>
  );
}

export function BuyCredits(props: {
  action: (formData: FormData) => void | Promise<void>;
  priceCents: number;
  vatPercent: number;
  min: number;
  max: number;
}) {
  const [n, setN] = useState(POPULAR);
  const [custom, setCustom] = useState(false);
  const valid = Number.isInteger(n) && n >= props.min && n <= props.max;
  const net = valid ? n * props.priceCents : 0;
  const vat = Math.round((net * props.vatPercent) / 100);
  const vatNote = props.vatPercent ? " + IVA" : "";

  return (
    <form action={props.action} className="buy card">
      <div className="packs">
        {PACKS.map((q) => (
          <button
            key={q}
            type="button"
            className={`pack${!custom && n === q ? " selected" : ""}`}
            aria-pressed={!custom && n === q}
            onClick={() => {
              setCustom(false);
              setN(q);
            }}
          >
            {q === POPULAR ? <span className="pack-tag">Más elegido</span> : null}
            <span className="pack-n">{q}</span>
            <span className="pack-label">créditos</span>
            <span className="pack-price">
              {eur(q * props.priceCents)}
              {vatNote}
            </span>
          </button>
        ))}
        <button
          type="button"
          className={`pack${custom ? " selected" : ""}`}
          aria-pressed={custom}
          onClick={() => {
            setCustom(true);
            setN(1);
          }}
        >
          <span className="pack-n">…</span>
          <span className="pack-label">otra cantidad</span>
          <span className="pack-price">desde {props.min}</span>
        </button>
      </div>

      {custom ? (
        <label className="custom-n">
          ¿Cuántos créditos?
          <input
            id="credits-custom"
            type="number"
            min={props.min}
            max={props.max}
            step={1}
            value={Number.isNaN(n) ? "" : n}
            onChange={(e) => setN(e.target.valueAsNumber)}
          />
        </label>
      ) : null}
      <input type="hidden" name="credits" value={Number.isNaN(n) ? "" : n} />

      <div className="buy-foot">
        <div>
          {valid ? (
            <>
              <span className="buy-total">{eur(net + vat)}</span>
              <span className="muted small">
                {" "}
                {n} × {eur(props.priceCents)}
                {vat ? ` + IVA ${eur(vat)}` : ""}
              </span>
            </>
          ) : (
            <span className="muted">
              Elige entre {props.min} y {props.max} créditos.
            </span>
          )}
          <p className="small muted" style={{ margin: "4px 0 0" }}>
            Pago seguro con Stripe. Los créditos se añaden al momento y te enviamos la factura.
          </p>
        </div>
        <PayButton label={valid ? `Pagar ${eur(net + vat)}` : "Pagar"} disabled={!valid} />
      </div>
    </form>
  );
}
