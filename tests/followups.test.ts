import { test } from "node:test";
import assert from "node:assert/strict";
import { dueFollowup, fillFollowup, FOLLOWUPS, followupEmail } from "../lib/followups";
import { fromWithName } from "../lib/email";

const day = 24 * 60 * 60 * 1000;
const t5 = new Date("2026-12-01T10:00:00Z"); // 5th lead arrived
const at = (days: number) => new Date(t5.getTime() + days * day);
const base = { trialEndedAt: t5, sentSteps: [] as number[], credits: 0, hasPurchased: false };

test("emails go out 2, 5 and 9 days after the 5th lead, one at a time", () => {
  assert.equal(dueFollowup({ ...base, now: at(1.9) }), null);
  assert.equal(dueFollowup({ ...base, now: at(2) })?.step, 1);
  assert.equal(dueFollowup({ ...base, sentSteps: [1], now: at(4) }), null);
  assert.equal(dueFollowup({ ...base, sentSteps: [1], now: at(5) })?.step, 2);
  assert.equal(dueFollowup({ ...base, sentSteps: [1, 2], now: at(9) })?.step, 3);
  assert.equal(dueFollowup({ ...base, sentSteps: [1, 2, 3], now: at(30) }), null);
  // a late run sends the next one only, never two at once
  assert.equal(dueFollowup({ ...base, now: at(20) })?.step, 1);
});

test("no sequence before the 5th lead, and it stops for good after a purchase", () => {
  assert.equal(dueFollowup({ ...base, trialEndedAt: null, now: at(10) }), null);
  assert.equal(dueFollowup({ ...base, hasPurchased: true, now: at(10) }), null);
});

test("emails 2 and 3 wait while the agency still has credits; email 1 doesn't", () => {
  assert.equal(dueFollowup({ ...base, credits: 2, now: at(2) })?.step, 1);
  assert.equal(dueFollowup({ ...base, credits: 2, sentSteps: [1], now: at(6) }), null);
  assert.equal(dueFollowup({ ...base, credits: 0, sentSteps: [1], now: at(6) })?.step, 2);
});

test("name and company are filled in, with a clean greeting when there's no name", () => {
  const e2 = fillFollowup(FOLLOWUPS[1], { contact_name: "Nuria Soler", company: "Alter ego" });
  assert.equal(e2.subject, "Los siguientes leads de Alter ego");
  assert.ok(e2.body.startsWith("Hola, Nuria:"));
  assert.ok(!e2.body.includes("{{"));
  const e1 = fillFollowup(FOLLOWUPS[0], { contact_name: "", company: "Reglapp" });
  assert.ok(e1.body.startsWith("Hola:"));
  assert.ok(e1.body.includes("buscáis en Reglapp"));
});

test("the email has clickable links, a text version and the opt-out line", () => {
  const m = followupEmail(FOLLOWUPS[0], { contact_name: "Olga", company: "Reglapp" }, "https://x.test/resumen/baja?f=1&s=2");
  assert.ok(m.html.includes('<a href="https://tidycal.com/alexrod94/reunion-30-minutos">'));
  assert.ok(m.html.includes("darte de baja"));
  assert.ok(m.text.includes("Hola, Olga:") && m.text.includes("https://x.test/resumen/baja"));
});

test("the sender name can be swapped while keeping the verified address", () => {
  assert.equal(fromWithName("Lead Router by Areia Consulting <leads@send.areiaconsulting.com>", "Alex Puerta"), "Alex Puerta <leads@send.areiaconsulting.com>");
  assert.equal(fromWithName("Lead Router <leads@x.test>"), "Lead Router <leads@x.test>");
});
