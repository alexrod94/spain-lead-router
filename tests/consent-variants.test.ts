import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeLead } from "../lib/routing";

test("consent is read from whichever wording the quiz showed", () => {
  assert.equal(normalizeLead({ consent: null, consent_nlv: "Yes, check it for free", consent_dnv: null }).consent, true);
  assert.equal(normalizeLead({ consent: "", consent_nlv: "", consent_dnv: "Yes, check it for free" }).consent, true);
  assert.equal(normalizeLead({ consent: "Yes, check it for free" }).consent, true);
  assert.equal(normalizeLead({ consent: null, consent_nlv: "No, thanks", consent_dnv: null }).consent, false);
  assert.equal(normalizeLead({}).consent, false);
});
