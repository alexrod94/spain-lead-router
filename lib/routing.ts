// Pure rules: no database or network here, so they can be unit tested.
import { MAX_FIRMS_PER_LEAD, SELLABLE_ROUTES, SELLABLE_TIMELINES } from "./config";
import { CITY_QUESTION, computeRoute, QUESTIONS, ROUTES } from "./quiz";

export type LeadInput = {
  name: string;
  email: string;
  phone: string;
  citizenship: string;
  income_source: string;
  monthly_income: string;
  household: string;
  timeline: string;
  city: string;
  route: string;
  consent: boolean;
  source: string;
};

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

// Accepts checkbox values ("Yes", "true", "on") and choice labels that start with yes
// ("Yes, I'd like a free assessment"). "No thanks…" and anything else is false.
export function isTruthy(v: unknown): boolean {
  if (v === true) return true;
  return /^(yes|true|1|on|s[ií]|checked|ticked)(?![\p{L}\p{N}])/iu.test(str(v));
}

// The lead source may send the route it showed ("outcome" or "route"). If it doesn't, or sends
// something unknown, the route is worked out from the answers with the quiz's own logic.
function resolveRoute(body: Record<string, unknown>): string {
  const sent = str(body.outcome ?? body.route);
  if ((ROUTES as readonly string[]).includes(sent)) return sent;
  return computeRoute({
    citizenship: str(body.citizenship),
    income_source: str(body.income_source),
    monthly_income: str(body.monthly_income),
  });
}

// Accepts the JSON the lead source posts to /api/leads. Keys are documented in the README.
export function normalizeLead(body: Record<string, unknown>): LeadInput {
  return {
    name: str(body.name),
    email: str(body.email).toLowerCase(),
    phone: str(body.phone),
    citizenship: str(body.citizenship),
    income_source: str(body.income_source),
    monthly_income: str(body.monthly_income),
    household: str(body.household),
    timeline: str(body.timeline),
    city: str(body.city ?? body.spain_city),
    route: resolveRoute(body),
    // The quiz asks consent in one of three wordings (generic, NLV, DNV); only the one shown is filled.
    consent: [body.consent, body.consent_nlv, body.consent_dnv].some(isTruthy),
    source: str(body.utm_content ?? body.source),
  };
}

export type SellableResult = { sellable: boolean; reason: string };

export function sellableCheck(lead: Pick<LeadInput, "consent" | "route" | "timeline" | "email">): SellableResult {
  if (!lead.email || !lead.email.includes("@")) return { sellable: false, reason: "no_email" };
  if (!lead.consent) return { sellable: false, reason: "no_consent" };
  if (!SELLABLE_ROUTES.includes(lead.route)) return { sellable: false, reason: "route_not_sold" };
  if (!SELLABLE_TIMELINES.includes(lead.timeline)) return { sellable: false, reason: "timeline_too_far" };
  return { sellable: true, reason: "ok" };
}

// Which leads a firm wants. Each key is one answer; a firm with values for a key only gets leads
// whose answer is one of them. A key that is missing or empty means "any". All keys must match.
export const FILTER_KEYS = ["route", "city", "citizenship", "timeline", "household"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type LeadFilters = Partial<Record<FilterKey, string[]>>;

const options = (key: string) => QUESTIONS.find((q) => q.key === key)!.options;
// Only answers a sellable lead can have: EU citizens and far-off moves are never sold.
export const FILTER_OPTIONS: Record<FilterKey, { label: string; options: string[] }> = {
  route: { label: "Tipo de visado", options: SELLABLE_ROUTES },
  city: { label: "Dónde quiere vivir", options: CITY_QUESTION.options },
  citizenship: { label: "Pasaporte", options: options("citizenship").filter((o) => o !== "An EU or EEA country, or Switzerland") },
  timeline: { label: "Cuándo se muda", options: SELLABLE_TIMELINES },
  household: { label: "Quién se muda", options: options("household") },
};

// Keeps known keys and options only. Ticking every option of a key is the same as ticking none.
export function cleanFilters(raw: unknown): LeadFilters {
  const out: LeadFilters = {};
  if (!raw || typeof raw !== "object") return out;
  for (const key of FILTER_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (!Array.isArray(v)) continue;
    const all = FILTER_OPTIONS[key].options;
    const picked = all.filter((o) => v.includes(o));
    if (picked.length > 0 && picked.length < all.length) out[key] = picked;
  }
  return out;
}

export function matchesFilters(filters: LeadFilters | null | undefined, lead: Partial<Record<FilterKey, string>>): boolean {
  if (!filters) return true;
  return FILTER_KEYS.every((key) => {
    const wanted = filters[key];
    return !wanted || wanted.length === 0 || wanted.includes(lead[key] ?? "");
  });
}

export type FirmCandidate = {
  id: string;
  createdAt: Date;
  lastAssignedAt: Date | null;
  monthCount: number; // leads delivered to this firm in the current month
  monthlyCap: number | null;
  credits: number; // prepaid leads left
};

// Fair rotation: firms that have waited longest go first; a firm that has
// never received a lead goes before everyone; firms with no credits or at their
// monthly cap are skipped.
export function pickFirms(candidates: FirmCandidate[], max = MAX_FIRMS_PER_LEAD): string[] {
  return candidates
    .filter((f) => f.credits > 0)
    .filter((f) => f.monthlyCap === null || f.monthCount < f.monthlyCap)
    .sort((a, b) => {
      const at = a.lastAssignedAt ? a.lastAssignedAt.getTime() : -Infinity;
      const bt = b.lastAssignedAt ? b.lastAssignedAt.getTime() : -Infinity;
      if (at !== bt) return at - bt;
      return a.createdAt.getTime() - b.createdAt.getTime();
    })
    .slice(0, Math.max(0, max))
    .map((f) => f.id);
}

// Same person, same answers, same day = one lead (protects firms from double billing).
export function dedupeKey(lead: Pick<LeadInput, "email" | "route" | "timeline">, when = new Date()): string {
  return [lead.email.toLowerCase(), lead.route, lead.timeline, when.toISOString().slice(0, 10)].join("|");
}

export function monthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

export function previousMonthKey(d = new Date()): string {
  const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return monthKey(p);
}

export function monthRange(key: string): { start: Date; end: Date } {
  const [y, m] = key.split("-").map(Number);
  return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 1)) };
}
