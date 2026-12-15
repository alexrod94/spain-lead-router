import postgres from "postgres";
import { env } from "./config";
import type { LeadFilters } from "./routing";

type Sql = ReturnType<typeof postgres>;

const globalForSql = globalThis as unknown as { __sql?: Sql; __schema?: Promise<void> };

export function sql(): Sql {
  if (!globalForSql.__sql) {
    const url = env("DATABASE_URL");
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    // prepare: false because Supabase's transaction pooler (port 6543), the connection string
    // Vercel must use, doesn't support prepared statements. It costs nothing noticeable here.
    globalForSql.__sql = postgres(url, { ssl: local ? false : "require", max: local ? 1 : 5, idle_timeout: 20, prepare: false });
  }
  return globalForSql.__sql;
}

// Creates the tables on first use, so there is no separate migration step.
export function ensureSchema(): Promise<void> {
  if (!globalForSql.__schema) {
    const db = sql();
    globalForSql.__schema = (async () => {
      await db.unsafe(`
        create table if not exists firms (
          id uuid primary key default gen_random_uuid(),
          company text not null,
          contact_name text not null default '',
          email text not null unique,
          phone text not null default '',
          website text not null default '',
          notes text not null default '',
          status text not null default 'pending' check (status in ('pending','active','paused','rejected')),
          price_cents integer not null default 3000,
          monthly_cap integer,
          last_assigned_at timestamptz,
          approved_at timestamptz,
          created_at timestamptz not null default now()
        );
        create table if not exists leads (
          id uuid primary key default gen_random_uuid(),
          dedupe_key text not null unique,
          name text not null default '',
          email text not null default '',
          phone text not null default '',
          citizenship text not null default '',
          income_source text not null default '',
          monthly_income text not null default '',
          household text not null default '',
          timeline text not null default '',
          route text not null default '',
          consent boolean not null default false,
          sellable boolean not null default false,
          reason text not null default '',
          source text not null default '',
          raw jsonb,
          created_at timestamptz not null default now()
        );
        create table if not exists deliveries (
          id uuid primary key default gen_random_uuid(),
          lead_id uuid not null references leads(id) on delete cascade,
          firm_id uuid not null references firms(id) on delete cascade,
          price_cents integer not null,
          status text not null default 'sent' check (status in ('queued','sent','failed','disputed','credited')),
          dispute_token text not null unique,
          dispute_reason text not null default '',
          disputed_at timestamptz,
          resolved_at timestamptz,
          email_id text not null default '',
          error text not null default '',
          created_at timestamptz not null default now(),
          unique (lead_id, firm_id)
        );
        create table if not exists statements (
          id uuid primary key default gen_random_uuid(),
          firm_id uuid not null references firms(id) on delete cascade,
          month text not null,
          lead_count integer not null default 0,
          amount_cents integer not null default 0,
          emailed_at timestamptz,
          invoiced_at timestamptz,
          paid_at timestamptz,
          unique (firm_id, month)
        );
        create index if not exists deliveries_firm_created on deliveries (firm_id, created_at);
        create index if not exists leads_created on leads (created_at desc);

        -- Prepaid credits. firms.credits is the live balance; credit_ledger records every change.
        alter table firms add column if not exists credits integer not null default 0 check (credits >= 0);
        create table if not exists purchases (
          id uuid primary key default gen_random_uuid(),
          firm_id uuid not null references firms(id) on delete cascade,
          credits integer not null check (credits > 0),
          unit_price_cents integer not null,
          net_cents integer not null,
          vat_cents integer not null default 0,
          total_cents integer not null,
          status text not null default 'pending' check (status in ('pending','paid','failed','expired')),
          stripe_session_id text unique,
          stripe_payment_intent text not null default '',
          paid_at timestamptz,
          invoiced_at timestamptz,
          created_at timestamptz not null default now()
        );
        create index if not exists purchases_firm_created on purchases (firm_id, created_at desc);
        create table if not exists credit_ledger (
          id uuid primary key default gen_random_uuid(),
          firm_id uuid not null references firms(id) on delete cascade,
          delta integer not null,
          kind text not null check (kind in ('signup_bonus','purchase','lead','refund','adjustment')),
          delivery_id uuid references deliveries(id) on delete set null,
          purchase_id uuid references purchases(id) on delete set null,
          note text not null default '',
          created_at timestamptz not null default now()
        );
        -- These make every credit change safe to retry: the same event can never count twice.
        create unique index if not exists ledger_one_bonus on credit_ledger (firm_id) where kind = 'signup_bonus';
        create unique index if not exists ledger_one_lead on credit_ledger (delivery_id) where kind = 'lead';
        create unique index if not exists ledger_one_refund on credit_ledger (delivery_id) where kind = 'refund';
        create unique index if not exists ledger_one_purchase on credit_ledger (purchase_id) where kind = 'purchase';
        create index if not exists ledger_firm_created on credit_ledger (firm_id, created_at desc);

        -- One-time sign-in links for the firm dashboard. Only a hash of the token is stored.
        create table if not exists firm_login_tokens (
          token_hash text primary key,
          firm_id uuid not null references firms(id) on delete cascade,
          expires_at timestamptz not null,
          used_at timestamptz,
          created_at timestamptz not null default now()
        );

        -- Supabase publishes every table in "public" through its REST API. Row level security with
        -- no policies closes that door; this app connects as the tables' owner, which isn't affected.
        alter table firms enable row level security;
        alter table leads enable row level security;
        alter table deliveries enable row level security;
        alter table statements enable row level security;
        alter table purchases enable row level security;
        alter table credit_ledger enable row level security;
        alter table firm_login_tokens enable row level security;

        -- Daily summary of leads a firm missed (usually for lack of credits).
        alter table firms add column if not exists daily_digest boolean not null default true;
        create table if not exists firm_digests (
          firm_id uuid not null references firms(id) on delete cascade,
          day date not null,
          lead_count integer not null,
          sent_at timestamptz not null default now(),
          primary key (firm_id, day)
        );
        alter table firm_digests enable row level security;

        -- Follow-up emails after a firm's trial (its first 5 leads): one row per email sent.
        create table if not exists firm_followups (
          firm_id uuid not null references firms(id) on delete cascade,
          step integer not null,
          sent_at timestamptz not null default now(),
          primary key (firm_id, step)
        );
        alter table firm_followups enable row level security;

        -- A gift delivery is a lead sent without using a credit (e.g. older leads sent as a bonus).
        alter table deliveries add column if not exists gift boolean not null default false;

        -- Volume discount applied to a purchase (unit_price_cents stays the list price).
        alter table purchases add column if not exists discount_percent integer not null default 0;

        -- "No interesado": the firm removes a lead from its panel and gets its credit back.
        alter table deliveries add column if not exists dismissed_at timestamptz;
        do $$ begin
          if not exists (select 1 from pg_constraint where conname = 'deliveries_status_check'
                         and pg_get_constraintdef(oid) like '%dismissed%') then
            alter table deliveries drop constraint if exists deliveries_status_check;
            alter table deliveries add constraint deliveries_status_check
              check (status in ('queued','sent','failed','disputed','credited','dismissed'));
          end if;
          if not exists (select 1 from pg_constraint where conname = 'credit_ledger_kind_check'
                         and pg_get_constraintdef(oid) like '%not_interested%') then
            alter table credit_ledger drop constraint if exists credit_ledger_kind_check;
            alter table credit_ledger add constraint credit_ledger_kind_check
              check (kind in ('signup_bonus','purchase','lead','refund','adjustment','not_interested'));
          end if;
        end $$;
        create unique index if not exists ledger_one_not_interested on credit_ledger (delivery_id) where kind = 'not_interested';

        -- Where in Spain the person wants to live (quiz question added December 2026).
        alter table leads add column if not exists city text not null default '';
        -- Which leads a firm wants, e.g. {"city": ["Valencia"]}. Empty = every sellable lead.
        alter table firms add column if not exists lead_filters jsonb not null default '{}';
      `);
    })().catch((e) => {
      globalForSql.__schema = undefined;
      throw e;
    });
  }
  return globalForSql.__schema;
}

export async function db(): Promise<Sql> {
  await ensureSchema();
  return sql();
}

export type Firm = {
  id: string;
  company: string;
  contact_name: string;
  email: string;
  phone: string;
  website: string;
  notes: string;
  status: "pending" | "active" | "paused" | "rejected";
  price_cents: number;
  monthly_cap: number | null;
  lead_filters: LeadFilters;
  daily_digest: boolean;
  credits: number;
  last_assigned_at: Date | null;
  approved_at: Date | null;
  created_at: Date;
};

export type Lead = {
  id: string;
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
  sellable: boolean;
  reason: string;
  source: string;
  created_at: Date;
};

export type Purchase = {
  id: string;
  firm_id: string;
  credits: number;
  unit_price_cents: number;
  discount_percent: number;
  net_cents: number;
  vat_cents: number;
  total_cents: number;
  status: "pending" | "paid" | "failed" | "expired";
  stripe_session_id: string | null;
  stripe_payment_intent: string;
  paid_at: Date | null;
  invoiced_at: Date | null;
  created_at: Date;
};

export type Delivery = {
  id: string;
  lead_id: string;
  firm_id: string;
  price_cents: number;
  status: "queued" | "sent" | "failed" | "disputed" | "credited" | "dismissed";
  dispute_token: string;
  dispute_reason: string;
  disputed_at: Date | null;
  resolved_at: Date | null;
  email_id: string;
  error: string;
  created_at: Date;
};
