import type postgres from "postgres";
import { SIGNUP_BONUS_CREDITS } from "./config";

type Tx = postgres.TransactionSql;

export type CreditKind = "signup_bonus" | "purchase" | "lead" | "refund" | "adjustment" | "not_interested";

// The only place a firm's balance changes. Call it inside a transaction.
// Writes the ledger row first; the unique indexes on credit_ledger make retries a no-op,
// so a webhook delivered twice or a double-clicked button can't count twice.
// Returns false when this exact change was already recorded.
export async function applyCredit(
  tx: Tx,
  c: { firmId: string; delta: number; kind: CreditKind; deliveryId?: string; purchaseId?: string; note?: string },
): Promise<boolean> {
  const inserted = await tx<{ id: string }[]>`
    insert into credit_ledger (firm_id, delta, kind, delivery_id, purchase_id, note)
    values (${c.firmId}, ${c.delta}, ${c.kind}, ${c.deliveryId ?? null}, ${c.purchaseId ?? null}, ${c.note ?? ""})
    on conflict do nothing
    returning id`;
  if (inserted.length === 0) return false;
  await tx`update firms set credits = credits + ${c.delta} where id = ${c.firmId}`;
  return true;
}

export function grantSignupBonus(tx: Tx, firmId: string): Promise<boolean> {
  if (SIGNUP_BONUS_CREDITS <= 0) return Promise.resolve(false);
  return applyCredit(tx, { firmId, delta: SIGNUP_BONUS_CREDITS, kind: "signup_bonus", note: "Créditos de bienvenida" });
}
