import { test } from "node:test";
import assert from "node:assert/strict";
import { discountPercent, nextDiscount, quote } from "../lib/pricing";

test("volume discount tiers: full price to 4, 10% from 5 to 10, 20% from 11", () => {
  assert.deepEqual([1, 4, 5, 10, 11, 500].map(discountPercent), [0, 0, 10, 10, 20, 20]);
});

test("quote applies the discount before VAT and rounds to the cent", () => {
  assert.deepEqual(quote(3000, 4, 0), { gross: 12000, percent: 0, discount: 0, net: 12000, vat: 0, total: 12000 });
  assert.deepEqual(quote(3000, 10, 0), { gross: 30000, percent: 10, discount: 3000, net: 27000, vat: 0, total: 27000 });
  assert.deepEqual(quote(3000, 11, 21), { gross: 33000, percent: 20, discount: 6600, net: 26400, vat: 5544, total: 31944 });
  assert.equal(quote(2999, 7, 0).net, 18894); // 20993 × 0.9 = 18893.7
});

test("next tier nudge", () => {
  assert.deepEqual(nextDiscount(3), { min: 5, percent: 10 });
  assert.deepEqual(nextDiscount(8), { min: 11, percent: 20 });
  assert.equal(nextDiscount(11), null);
});
