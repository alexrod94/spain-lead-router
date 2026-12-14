// Credit pricing. No database or server code here: the buy form in the browser uses it too,
// so the price a firm sees is exactly the price Stripe charges.

// Volume discounts on one purchase, highest tier first: from `min` credits, `percent` off.
// 1–4 credits: full price · 5–10: 10% off · 11 or more: 20% off.
export const VOLUME_DISCOUNTS = [
  { min: 11, percent: 20 },
  { min: 5, percent: 10 },
] as const;

export function discountPercent(credits: number): number {
  return VOLUME_DISCOUNTS.find((t) => credits >= t.min)?.percent ?? 0;
}

// The next tier up from this quantity, if there is one (to nudge "buy N and save X%").
export function nextDiscount(credits: number): { min: number; percent: number } | null {
  const current = discountPercent(credits);
  const better = VOLUME_DISCOUNTS.filter((t) => t.percent > current && t.min > credits);
  return better.length ? better[better.length - 1] : null;
}

export function quote(unitPriceCents: number, credits: number, vatPercent: number) {
  const gross = unitPriceCents * credits;
  const percent = discountPercent(credits);
  const net = Math.round((gross * (100 - percent)) / 100);
  const vat = Math.round((net * vatPercent) / 100);
  return { gross, percent, discount: gross - net, net, vat, total: net + vat };
}
