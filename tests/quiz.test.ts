import { test } from "node:test";
import assert from "node:assert/strict";
import { computeRoute, isValidAnswers, QUESTIONS, ROUTES } from "../lib/quiz";
import { normalizeLead } from "../lib/routing";
import { ES, SELLABLE_ROUTES, SELLABLE_TIMELINES } from "../lib/config";

const base = { citizenship: "United Kingdom", income_source: "A remote job for a company outside Spain", monthly_income: "€2,850 to €4,500" };

test("routes match the Pinball form's logic", () => {
  assert.equal(computeRoute(base), "Digital Nomad Visa");
  assert.equal(computeRoute({ ...base, income_source: "Freelance work or my own business, with clients outside Spain", monthly_income: "Over €4,500" }), "Digital Nomad Visa");
  assert.equal(computeRoute({ ...base, monthly_income: "€2,400 to €2,850" }), "Needs a closer look"); // below DNV threshold
  assert.equal(computeRoute({ ...base, income_source: "Pension, savings, investments or rental income", monthly_income: "€2,400 to €2,850" }), "Non-Lucrative Visa");
  assert.equal(computeRoute({ ...base, income_source: "Pension, savings, investments or rental income", monthly_income: "Under €2,400" }), "Needs a closer look");
  assert.equal(computeRoute({ ...base, income_source: "A job offer from a company in Spain", monthly_income: "Under €2,400" }), "Work permit");
  assert.equal(computeRoute({ ...base, income_source: "Not sure yet" }), "Needs a closer look");
});

test("EU passport wins over everything else", () => {
  assert.equal(computeRoute({ ...base, citizenship: "An EU or EEA country, or Switzerland" }), "EU citizen (no visa)");
  assert.equal(computeRoute({ ...base, citizenship: "An EU or EEA country, or Switzerland", income_source: "A job offer from a company in Spain" }), "EU citizen (no visa)");
});

test("every answer and route has a Spanish label for the firm emails, and sellable values exist in the quiz", () => {
  for (const q of QUESTIONS) for (const o of q.options) assert.ok(ES[o], `missing ES label: ${o}`);
  for (const r of ROUTES) assert.ok(ES[r], `missing ES label: ${r}`);
  for (const r of SELLABLE_ROUTES) assert.ok((ROUTES as readonly string[]).includes(r), `sellable route not in quiz: ${r}`);
  const timelines = QUESTIONS.find((q) => q.key === "timeline")!.options;
  for (const t of SELLABLE_TIMELINES) assert.ok(timelines.includes(t), `sellable timeline not in quiz: ${t}`);
});

test("answers outside the options are rejected", () => {
  const ok = { ...base, household: "Just me", timeline: "Within 3 months" };
  assert.equal(isValidAnswers(ok), true);
  assert.equal(isValidAnswers({ ...ok, timeline: "Tomorrow" }), false);
  assert.equal(isValidAnswers({ ...ok, household: "" }), false);
});

test("the route is worked out from the answers when the sender leaves it out or sends an unknown one", () => {
  const answers = { email: "a@b.com", citizenship: "Canada", income_source: "Pension, savings, investments or rental income", monthly_income: "Over €4,500" };
  assert.equal(normalizeLead(answers).route, "Non-Lucrative Visa");
  assert.equal(normalizeLead({ ...answers, outcome: "Something else" }).route, "Non-Lucrative Visa");
  assert.equal(normalizeLead({ ...answers, outcome: "Work permit" }).route, "Work permit"); // a known route sent by the source wins
  assert.equal(normalizeLead({ ...answers, route: "Digital Nomad Visa" }).route, "Digital Nomad Visa");
});
