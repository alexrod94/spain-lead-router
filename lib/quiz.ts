// The Spain Visa Eligibility Check answers this app accepts, and the route logic.
// The quiz itself lives in the lead source (Sales Funnel Bot); this file is the contract:
// option labels must match exactly. Pure (no database or network) so it can be unit tested.
// Copied from the original Pinball form "Spain Visa Eligibility Check" (version 2).

export type Question = { key: string; label: string; description?: string; options: string[] };

export const QUESTIONS: Question[] = [
  {
    key: "citizenship",
    label: "Which passport do you hold?",
    description: "If you hold more than one, pick the EU one if you have it.",
    options: ["United Kingdom", "United States", "Canada", "Australia or New Zealand", "An EU or EEA country, or Switzerland", "Another non-EU country"],
  },
  {
    key: "income_source",
    label: "How will you support yourself in Spain?",
    description: "Pick the one that covers most of your income.",
    options: [
      "A remote job for a company outside Spain",
      "Freelance work or my own business, with clients outside Spain",
      "Pension, savings, investments or rental income",
      "A job offer from a company in Spain",
      "Not sure yet",
    ],
  },
  {
    key: "monthly_income",
    label: "Roughly how much do you bring in each month, before tax?",
    description: "In euros or the rough equivalent. A range is all we need.",
    options: ["Under €2,400", "€2,400 to €2,850", "€2,850 to €4,500", "Over €4,500"],
  },
  { key: "household", label: "Who is moving?", options: ["Just me", "Me and my partner", "A family with children"] },
  {
    key: "timeline",
    label: "When do you want to be living in Spain?",
    options: ["Within 3 months", "In 3 to 6 months", "In 6 to 12 months", "More than a year from now", "Just exploring for now"],
  },
];

// Asked after the timeline (added December 2026). Not part of the route logic, and optional for
// the app: leads from before the question, or from a sender that leaves it out, have no city.
export const CITY_QUESTION: Question = {
  key: "city",
  label: "Where in Spain would you like to live?",
  description: "Your best guess is fine.",
  options: [
    "Madrid",
    "Barcelona",
    "Valencia",
    "Málaga or the Costa del Sol",
    "Alicante or the Costa Blanca",
    "Seville",
    "The Canary Islands",
    "The Balearic Islands",
    "Somewhere else in Spain",
    "Not sure yet",
  ],
};

export const ROUTES = ["Digital Nomad Visa", "Non-Lucrative Visa", "Work permit", "EU citizen (no visa)", "Needs a closer look"] as const;
export type Route = (typeof ROUTES)[number];

export type Answers = { citizenship: string; income_source: string; monthly_income: string; household: string; timeline: string };

export function isValidAnswers(a: Record<string, string>): a is Answers {
  return QUESTIONS.every((q) => q.options.includes(a[q.key]));
}

// Same order as the Pinball jumps: EU first, then a Spanish job offer, then income-based routes.
export function computeRoute(a: Pick<Answers, "citizenship" | "income_source" | "monthly_income">): Route {
  if (a.citizenship === "An EU or EEA country, or Switzerland") return "EU citizen (no visa)";
  if (a.income_source === "A job offer from a company in Spain") return "Work permit";
  const remote = ["A remote job for a company outside Spain", "Freelance work or my own business, with clients outside Spain"];
  if (remote.includes(a.income_source) && ["€2,850 to €4,500", "Over €4,500"].includes(a.monthly_income)) return "Digital Nomad Visa";
  if (a.income_source === "Pension, savings, investments or rental income" && a.monthly_income !== "Under €2,400") return "Non-Lucrative Visa";
  return "Needs a closer look";
}
