# Spain Lead Router

Sends every sellable Spain Visa Eligibility Check lead to up to 3 relocation firms, in rotation, by email. Firms pay up front with credits (1 credit = 1 lead) bought by card in their own dashboard.

## What it does

1. **Leads in.** The Spain Visa Eligibility Check quiz and its landing pages live in Sales Funnel Bot (lead-generation campaigns), not in this app. Each finished quiz is posted to `/api/leads` (see *Sending leads to the app* below). If the sender doesn't say which visa route the person got, the app works it out from the answers (`lib/quiz.ts`).
2. **Filter.** A lead is sold only if the person agreed to be contacted by firms, got the Digital Nomad, Non-Lucrative, Work permit or "Needs a closer look" result, and plans to move within 12 months. Everything else is stored for your stats but not sent.
3. **Rotation.** Up to 3 active firms with credits get each lead, and each uses 1 credit. The firm that has waited longest goes first; firms with no credits or at their monthly cap are skipped.
4. **Email to firms**, in Spanish, with the lead's details and a "report fake details" link valid for 7 days. A firm that uses its last credit gets a "top up" email.
5. **Firm sign-up** at `/unete`. New firms are approved automatically, start with 5 free credits and get the welcome email with their dashboard link. You (and `SIGNUP_ALERT_EMAIL`) get an alert; **Pause** any firm that isn't a genuine relocation firm.
6. **Firm dashboard** at `/panel` (Spanish). Firms sign in with a one-time link sent to their email, see all their leads, report fake ones, buy credits (from 1) through Stripe Checkout and see their purchases and credit history.
7. **Payments.** Stripe tells the app when a payment goes through (`/api/stripe/webhook`); the credits are added and you get an email to send the invoice. You invoice yourself and press **Mark invoiced** in Billing.
8. **Admin dashboard** at `/admin`: this month's numbers, leads, firms (approve, pause, price, monthly cap, add or remove credits), billing (credit purchases to invoice, leads used per firm, disputes), CSV export.
9. **Daily summary of missed leads.** Every day at 20:00 UTC, each active firm that missed sellable leads in the last 24 hours that still have room (usually for lack of credits) gets an email with each lead's profile (route, timeline, passport, household, income) but never who they are, and a button to buy credits. When a firm buys credits, it is sent at once the leads from the last 7 days it missed that still have room. Firms can unsubscribe from the email (`/resumen/baja`).
10. **Monthly summary.** At 09:00 UTC on the 1st, each firm gets a summary of last month's leads and credits left, and you get the month's credit sales and what's still to invoice.

Business rules (price, free credits, VAT at checkout, max firms, dispute window, which routes and timelines are sold) live in `lib/config.ts`. An accepted dispute gives the firm its credit back.

## Set it up (about 20 minutes)

### 1. Put the code on GitHub
Create a private repository and push this folder to it.

### 2. Vercel
1. Go to vercel.com → Add New → Project → import the repository. Don't deploy yet if it asks for settings; you can add them after.
2. Database (Supabase): create a project at supabase.com (free plan, region **Central EU (Frankfurt)** or another EU region). Use a database password of letters and numbers only, so it doesn't need escaping in the URL. Then **Connect** (top of the project) → **Connection string** → **Transaction pooler** (port `6543`) and copy it, replacing `[YOUR-PASSWORD]`. That is `DATABASE_URL`. Don't use the *Direct connection*: on the free plan it's IPv6-only, which Vercel can't reach. The tables are created automatically on the first request, with row level security switched on so Supabase's public REST API can't read them.

### 3. Resend (sends the emails)
1. Sign up at resend.com → **Domains → Add domain** → `send.areiaconsulting.com` (the sending domain).
2. Add the DNS records it shows at your domain provider and wait until it says Verified.
3. **API Keys → Create** and copy the key.

### 4. Environment variables
In Vercel → Project → Settings → Environment Variables, add:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Supabase *Transaction pooler* connection string from step 2 |
| `RESEND_API_KEY` | the key from Resend |
| `EMAIL_FROM` | `Lead Router by Areia Consulting <leads@send.areiaconsulting.com>` |
| `ADMIN_EMAIL` | `info@areiaconsulting.com` (your alerts, and where firms' replies go) |
| `SIGNUP_ALERT_EMAIL` | optional: another address told about every new firm sign-up |
| `ADMIN_PASSWORD` | a password you choose for /admin |
| `AUTH_SECRET` | (given to you separately) |
| `LEAD_WEBHOOK_SECRET` | (given to you separately); Sales Funnel Bot sends it with every lead |
| `CRON_SECRET` | (given to you separately) |
| `APP_URL` | `https://leadrouter.areiaconsulting.com` (no slash at the end) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys → Secret key (`sk_live_…`, or `sk_test_…` to try it first) |
| `STRIPE_WEBHOOK_SECRET` | the signing secret from step 4b (`whsec_…`) |

Then **Deployments → Redeploy** so the app picks them up. The database tables are created automatically on the first request.

### 4b. Stripe webhook
In Stripe → Developers → Webhooks → **Add endpoint**:
- URL: `APP_URL/api/stripe/webhook`
- Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`

Copy its **Signing secret** into `STRIPE_WEBHOOK_SECRET`. Test keys and live keys have separate webhooks and secrets. With test keys, pay with card `4242 4242 4242 4242`, any future date and any CVC.

### 5. Check it
1. Open `APP_URL/admin`, sign in, press **Send me a sample lead email**. It should arrive at `ADMIN_EMAIL`.
2. Open `APP_URL/unete` and sign up a test firm with your own email. Approve it in **Firms**. It should show 5 credits.
3. Open `APP_URL/panel`, ask for a sign-in link, open it from your email and press **Entrar**. Buy 1 credit; after paying you should be back in the panel with 6 credits, and get the "Pago recibido" email and the admin "bought 1 credits" email.

### 6. Send a test lead
Before Sales Funnel Bot is connected, post one yourself (replace the secret and URL):

```
curl -X POST APP_URL/api/leads \
  -H "Authorization: Bearer LEAD_WEBHOOK_SECRET" -H "Content-Type: application/json" \
  -d '{"name":"Test Lead","email":"you+lead@example.com","phone":"+44 7700 900123","consent":"yes","citizenship":"United Kingdom","income_source":"A remote job for a company outside Spain","monthly_income":"€2,850 to €4,500","household":"Just me","timeline":"Within 3 months"}'
```

It should answer `"status":"stored"` with your test firm in `deliveredTo`, the lead shows in **Leads**, and the firm gets the email and loses 1 credit.

## Sending leads to the app

What the Sales Funnel Bot lead-generation campaign must send, once per finished quiz:

- `POST APP_URL/api/leads`
- Header `Authorization: Bearer <LEAD_WEBHOOK_SECRET>`
- Body: JSON (`Content-Type: application/json`) or a normal form post, with these fields:

| Field | Required | Value |
|---|---|---|
| `name` | yes | full name |
| `email` | yes | email address |
| `phone` | if consent | with country code |
| `consent` | yes | `yes` / `true` / `1` if they ticked the firm-contact box, anything else = no |
| `citizenship` | yes | one of the options below, exactly |
| `income_source` | yes | one of the options below, exactly |
| `monthly_income` | yes | one of the options below, exactly |
| `household` | yes | one of the options below, exactly |
| `timeline` | yes | one of the options below, exactly |
| `city` | no | where in Spain they want to live: one of the `CITY_QUESTION` options in `lib/quiz.ts`, exactly. Firms can filter on it; a lead without it only goes to firms that don't filter by city. |
| `outcome` | no | the route shown to the person: `Digital Nomad Visa`, `Non-Lucrative Visa`, `Work permit`, `EU citizen (no visa)` or `Needs a closer look`. Left out or unknown → worked out from the answers. |
| `utm_source`, `utm_campaign`, `utm_content` | no | from the ad link; `utm_content` is stored as the lead's source |

The answer options are the `options` in `lib/quiz.ts` (the original Pinball wording, in English). The quiz's consent box must say, as before: *"Yes, I'd like up to three Spain relocation firms to contact me by email or phone with a free assessment of my case."* Firms are only sent leads that ticked it.

Responses: `401` wrong or missing secret; `200 {"status":"stored", "sellable":…, "deliveredTo":[…]}`; `200 {"status":"duplicate"}` when the same person sends the same answers on the same day (so retries are safe); `500` on a server error, which the sender should retry.

## Day to day
- New firm signs up → it's live straight away and you get an email → check it's a real relocation firm, otherwise press **Pause** in Firms.
- A firm buys credits → you get an email → send the invoice → press **Mark invoiced** in Billing.
- A lead qualifies but no firm has credits and room → you get an email → approve a firm, add credits or raise a cap, then press **Deliver** on the lead.
- A firm reports fake details → you get an email → **Refund credit** or **Reject** in Billing.
- A firm only wants some leads (one city, one visa…) → it sets that in its panel under **Qué leads quieres recibir**, or you do it under **Leads wanted** in Firms. Leads that don't match go to other firms and use none of its credits.
- A firm pays you another way (bank transfer) or deserves a goodwill credit → **Adjust** its credits in Firms.
- 1st of the month → firms get their lead summary, you get the month's sales and anything still to invoice.

## Development
```
cp .env.example .env.local   # fill in values
npm install
npm test                     # routing rules
npm run dev
```
