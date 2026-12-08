// Pure signing helpers (no cookies, database or network) so they can be unit tested.
import { createHmac, timingSafeEqual } from "crypto";

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

// Firm dashboard session cookie: "<firmId>.<expiresMs>.<signature>".
export function signFirmSession(firmId: string, secret: string, now = Date.now(), days = 30): string {
  const exp = now + days * 24 * 60 * 60 * 1000;
  return `${firmId}.${exp}.${hmac(secret, `firm:${firmId}.${exp}`)}`;
}

export function verifyFirmSession(value: string | undefined, secret: string, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [firmId, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!firmId || !Number.isFinite(exp) || exp < now) return null;
  return same(sig, hmac(secret, `firm:${firmId}.${exp}`)) ? firmId : null;
}

// Stripe webhook signature: header "t=<unix>,v1=<hex>[,v1=...]", signed payload "<t>.<raw body>".
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  now = Date.now(),
  toleranceSec = 300,
): boolean {
  if (!header || !secret) return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s.trim());
    if (k === "t") t = v;
    if (k === "v1" && v) sigs.push(v);
  }
  const ts = Number(t);
  if (!t || !Number.isFinite(ts) || sigs.length === 0) return false;
  if (Math.abs(now / 1000 - ts) > toleranceSec) return false;
  const expected = hmac(secret, `${t}.${payload}`);
  return sigs.some((s) => same(s, expected));
}

// Unsubscribe link for the daily summary: proves the link was made for this firm.
export function signDigestOptOut(firmId: string, secret: string): string {
  return hmac(secret, `digest-off:${firmId}`).slice(0, 32);
}

export function verifyDigestOptOut(firmId: string, sig: string | undefined, secret: string): boolean {
  return !!firmId && !!sig && same(sig, signDigestOptOut(firmId, secret));
}
