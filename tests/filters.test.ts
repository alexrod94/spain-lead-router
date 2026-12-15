import { test } from "node:test";
import assert from "node:assert/strict";
import { ES } from "../lib/config";
import { CITY_QUESTION } from "../lib/quiz";
import { cleanFilters, FILTER_KEYS, FILTER_OPTIONS, matchesFilters, normalizeLead } from "../lib/routing";

const lead = { route: "Digital Nomad Visa", city: "Valencia", citizenship: "United Kingdom", timeline: "Within 3 months", household: "Just me" };

test("no filters: every lead matches", () => {
  assert.equal(matchesFilters({}, lead), true);
  assert.equal(matchesFilters(null, lead), true);
  assert.equal(matchesFilters({ city: [] }, lead), true);
});

test("a Valencia-only firm gets Valencia leads only", () => {
  assert.equal(matchesFilters({ city: ["Valencia"] }, lead), true);
  assert.equal(matchesFilters({ city: ["Valencia"] }, { ...lead, city: "Madrid" }), false);
  assert.equal(matchesFilters({ city: ["Valencia"] }, { ...lead, city: "Not sure yet" }), false);
  assert.equal(matchesFilters({ city: ["Valencia"] }, { ...lead, city: "" }), false); // leads from before the question
});

test("a Digital Nomad Visa firm gets that route only", () => {
  assert.equal(matchesFilters({ route: ["Digital Nomad Visa"] }, lead), true);
  assert.equal(matchesFilters({ route: ["Digital Nomad Visa"] }, { ...lead, route: "Non-Lucrative Visa" }), false);
});

test("several filters must all match; several values in one are alternatives", () => {
  const f = { route: ["Digital Nomad Visa"], city: ["Valencia", "Madrid"] };
  assert.equal(matchesFilters(f, lead), true);
  assert.equal(matchesFilters(f, { ...lead, city: "Madrid" }), true);
  assert.equal(matchesFilters(f, { ...lead, route: "Work permit" }), false);
});

test("cleanFilters drops unknown keys and values, empty groups, and groups with everything ticked", () => {
  assert.deepEqual(cleanFilters({ city: ["Valencia", "Atlantis"], colour: ["red"], route: [] }), { city: ["Valencia"] });
  assert.deepEqual(cleanFilters({ city: CITY_QUESTION.options }), {});
  assert.deepEqual(cleanFilters("nonsense"), {});
  assert.deepEqual(cleanFilters(null), {});
});

test("every filter option has a Spanish label", () => {
  for (const k of FILTER_KEYS) for (const o of FILTER_OPTIONS[k].options) assert.ok(ES[o], `missing ES label: ${o}`);
});

test("the city is read from the lead source", () => {
  assert.equal(normalizeLead({ city: " Valencia " }).city, "Valencia");
  assert.equal(normalizeLead({ spain_city: "Madrid" }).city, "Madrid");
  assert.equal(normalizeLead({}).city, "");
});
