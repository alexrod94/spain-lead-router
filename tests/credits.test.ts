import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "crypto";
import { pickFirms } from "../lib/routing";
import { signFirmSession, verifyFirmSession, verifyStripeSignature } from "../lib/signing";

const d = (s: string) => new Date(s);

test("firms with no credits are skipped, even if it is their turn", () => {
  const picked = pickFirms([
    { id: "broke", createdAt: d("2026-01-01"), lastAssignedAt: null, monthCount: 0, monthlyCap: null, credits: 0 },
    { id: "paid", createdAt: d("2026-01-02"), lastAssignedAt: d("2026-11-01"), monthCount: 0, monthlyCap: null, credits: 1 },
  ]);
  assert.deepEqual(picked, ["paid"]);
});

test("a firm's last credit still gets a lead", () => {
  const picked = pickFirms([{ id: "one", createdAt: d("2026-01-01"), lastAssignedAt: null, monthCount: 0, monthlyCap: null, credits: 1 }]);
  assert.deepEqual(picked, ["one"]);
});

test("firm session cookie round-trips and rejects tampering, other secrets and expiry", () => {
  const now = Date.UTC(2026, 10, 12);
  const v = signFirmSession("firm-123", "s3cret", now, 30);
  assert.equal(verifyFirmSession(v, "s3cret", now), "firm-123");
  assert.equal(verifyFirmSession(v, "other", now), null);
  assert.equal(verifyFirmSession(v.replace("firm-123", "firm-999"), "s3cret", now), null);
  assert.equal(verifyFirmSession(v, "s3cret", now + 31 * 24 * 60 * 60 * 1000), null);
  assert.equal(verifyFirmSession(undefined, "s3cret", now), null);
  assert.equal(verifyFirmSession("garbage", "s3cret", now), null);
});

test("Stripe webhook signature: valid, wrong secret, edited body, too old", () => {
  const secret = "whsec_test";
  const body = '{"type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  const header = `t=${t},v1=${sig},v0=ignored`;
  assert.equal(verifyStripeSignature(body, header, secret, t * 1000), true);
  assert.equal(verifyStripeSignature(body, header, "whsec_other", t * 1000), false);
  assert.equal(verifyStripeSignature(body + " ", header, secret, t * 1000), false);
  assert.equal(verifyStripeSignature(body, header, secret, (t + 301) * 1000), false);
  assert.equal(verifyStripeSignature(body, null, secret, t * 1000), false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=deadbeef,v1=${sig}`, secret, t * 1000), true);
});

test("daily summary unsubscribe link only works for the firm it was made for", async () => {
  const { signDigestOptOut, verifyDigestOptOut } = await import("../lib/signing");
  const sig = signDigestOptOut("firm-a", "s3cret");
  assert.equal(verifyDigestOptOut("firm-a", sig, "s3cret"), true);
  assert.equal(verifyDigestOptOut("firm-b", sig, "s3cret"), false);
  assert.equal(verifyDigestOptOut("firm-a", sig, "other-secret"), false);
  assert.equal(verifyDigestOptOut("firm-a", undefined, "s3cret"), false);
});
