# Stripe Connect + Stripe Billing: implementation plan

Status: **plan only, nothing built yet.** Everything below runs in Stripe **test mode / a Stripe Sandbox** first. Live keys only after every test in §9 passes.

## 1. What exists today (reviewed)

| Area | Today | What Stripe changes |
|---|---|---|
| Hosting | Next.js 14 on Vercel; server code lives in **Supabase Edge Functions** (Deno): `ai-write`, `email-send`, `sms-send`, `queue-send`, `sms-webhook` | Add 3 Edge Functions (§4). No Vercel API routes needed, which keeps one pattern. |
| Auth / isolation | Supabase Auth; RLS everywhere through `my_company_id()` / `my_role()` (owner, manager, rep, crew) | New tables use the same RLS. Stripe data is written **only by the service role** inside functions. |
| Plans | `companies.plan` (starter / pro / business), `dev_mode`; `protect_company_plan` trigger stops users changing their own plan; seat limits in `join_company`; tool gating in `lib/plans.js` (`accessFor`) | Billing webhooks set `companies.plan` (the service role passes the trigger). `accessFor` also reads the subscription status (§6). |
| Invoices | `invoices` (items, totals, `amount_paid`, status, `token`), `payments` (amount > 0, method, note) with the **`sync_invoice_payments` trigger** that recalculates `amount_paid` and status | Card payments are inserted into `payments` by the webhook, and the existing trigger updates balances and status. Refunds need a small change to that trigger (§5). |
| Client invoice page | `/i/<token>` (035): "How would you like to pay?" with card (pasted Stripe link), e-Transfer, cheque, cash; "I've sent my payment" | Card becomes **real Stripe Checkout on the business's own account** once they connect. The pasted link stays as a fallback for businesses that haven't connected. |
| Quotes | deposits and payment schedules (029) | The invoice page offers **deposit / next instalment / full balance / custom amount** (§3). |
| Secrets | Supabase Edge Function secrets (`ANTHROPIC_API_KEY`, `RESEND_API_KEY`) | Same place: `STRIPE_SECRET_KEY`, two webhook secrets. Never in the browser or the repo. |

Naming: the app is **Crewly** in code and on screen. If it's being renamed to **Totus**, that's a separate small PR (title, emails, Stripe product names).

## 2. Stripe set-up decisions (from Stripe's current docs)

- **Accounts v2** for connected accounts. Stripe recommends it for new Connect integrations ("We recommend the Accounts v2 API integration path when building new Connect integrations"). Some Accounts v2 + Billing combinations require a **Sandbox** instead of classic test mode, so we test in a Sandbox. Fallback if a v2 feature we need is missing: Accounts v1 with controller properties. The flow is the same, only the API calls differ.
- **SaaS-platform configuration**: `dashboard: full`, Stripe collects fees from the business, Stripe owns negative-balance losses, **direct charges** (the business is the merchant of record, owns its customers, and handles its own refunds and chargebacks). This is Stripe's recommended pattern for "SaaS platform with payments".
- **Onboarding**: Stripe-hosted (Account Links, `account_onboarding`). Stripe collects and verifies identity, bank and tax details. We never see or store them.
- **Payments**: Stripe-hosted **Checkout Sessions** created **on the connected account**, with `payment_intent_data.application_fee_amount`. No card data ever touches our servers (Checkout is PCI-hosted).
- **Platform fee**: `application_fee_amount = round(amount_cents × fee_bps / 10000)`, with `fee_bps = 50` (0.5%) as a **platform setting** (env `PLATFORM_FEE_BPS`, overridable per company in `companies.stripe_fee_bps` for special deals). Always calculated in the function, never sent from the browser.
- **Currency**: CAD. Payment methods: cards + Apple Pay / Google Pay (Checkout shows them automatically). Canadian pre-authorized debit can be switched on later.

## 3. Stripe Connect: user flows

**Business connects (owner only)**: Settings → Getting paid → **Connect with Stripe** → `stripe-connect` function creates (or reuses) the connected account → returns a Stripe-hosted onboarding link → the owner finishes on Stripe → comes back to `/settings?s=paid&stripe=return`. The status updates from the webhook: *Not connected → Verification in progress → Ready to accept payments → Action needed (Stripe needs more info)*. Each status comes with a button: **Finish setup** / **Open Stripe dashboard**.

**Client pays an invoice** (`/i/<token>` → "Credit card"):
1. The client picks **Full balance**, **Deposit / next instalment** (from the quote's payment schedule, when there is one), or **Other amount** (min $1, max = balance).
2. The page calls `stripe-connect` with `{ action: "checkout", token, choice }`. **No amounts are sent.** The function loads the invoice by token, works out the amount from the server-side balance and schedule, works out the platform fee, and creates the Checkout Session on the connected account. Idempotency key = `inv:<id>:<amount>:<balance_version>`, so a double-tap can't make two sessions.
3. Stripe Checkout (the business's branding) → back to `/i/<token>?paid=1` → "Payment received, thank you." (The page shows that only once the webhook confirms; until then it says "Processing…".)

**Webhook updates the invoice**: `checkout.session.completed` / `payment_intent.succeeded` (connected-account event) → insert into `payments` (method `card`, Stripe ids, fee) → the existing trigger updates `amount_paid` and status (`partially_paid` / `paid`) → owners and managers get an app alert: "Mary paid $500.00 by card".

**Refunds** (owner/manager, invoice → payment → **Refund**, full or partial) → `stripe-connect { action: "refund" }` → refund created **on the connected account** with `refund_application_fee: true` (the platform gives back its fee proportionally) → `charge.refunded` webhook → `payment_refunds` row → the trigger lowers `amount_paid` and status.

**Transaction history & payouts**: Invoice → Payments shows card payments with **Stripe fee, platform fee, net**, and refund history. Settings → Getting paid → **Payouts** lists `payout.created/paid/failed` events stored from the webhook (amount, arrival date, status), with a link to the business's Stripe dashboard for full detail.

## 4. Server pieces (Supabase Edge Functions)

| Function | Auth | Does |
|---|---|---|
| `stripe-connect` | signed-in owner/manager, except `checkout`, which is **public by invoice token** | `onboard` (create account + account link), `status`, `dashboard_link`, `checkout` (amount + fee server-side), `refund` |
| `stripe-billing` | signed-in **owner** | `checkout` (subscription), `portal` (Billing customer portal), `status` |
| `stripe-webhook` | **Stripe signature only** (`constructEventAsync` with the two webhook secrets) | Platform events (Billing) and Connect events (`event.account`) → idempotent handlers |

**Webhook safety**:
- Verify the signature on the raw body.
- Store `event.id` in `stripe_events` first. If it's already there, return 200 and do nothing (idempotent).
- Unique indexes on `payments.stripe_payment_intent` and `payment_refunds.stripe_refund_id`, so a replay can't double-count.
- Handlers only trust data fetched back from Stripe, not the browser.
- Always 2xx quickly; failures are logged in `stripe_events.error` for a retry.

**Secrets** (Supabase → Edge Functions → Secrets; you paste them, Claude never does): `STRIPE_SECRET_KEY` (sk_test_… first), `STRIPE_WEBHOOK_SECRET` (platform endpoint), `STRIPE_CONNECT_WEBHOOK_SECRET` (Connect endpoint), `PLATFORM_FEE_BPS=50`, `SITE_URL`.

## 5. Database migrations

**`036_stripe_connect.sql`** (safe to run more than once):
- `companies`: `stripe_account_id text unique`, `stripe_status text` (none / onboarding / ready / restricted), `stripe_charges_enabled bool`, `stripe_payouts_enabled bool`, `stripe_requirements jsonb`, `stripe_fee_bps int` (null = platform default). These are protected like `plan`: users can't write them; only the service role can (extend `protect_company_plan`).
- `payments`: `stripe_payment_intent text unique`, `stripe_charge text`, `stripe_checkout_session text`, `application_fee numeric(12,2)`, `stripe_fee numeric(12,2)`, `net numeric(12,2)`, `source text default 'manual'` (manual / stripe). Add `'card'` to the method check.
- `payment_refunds` (id, company_id, payment_id, invoice_id, amount, stripe_refund_id unique, reason, status, created_at). RLS: owner/manager read; inserts only by the service role.
- Update `sync_invoice_payments()`: `amount_paid = sum(payments) − sum(refunds)`; also fires on refunds.
- `stripe_payouts` (company_id, stripe_payout_id unique, amount, currency, arrival_date, status, created_at). RLS: owner/manager read.
- `stripe_events` (id text pk, type, account, livemode, received_at, processed_at, error). No user access.
- `invoices`: `checkout_pending jsonb` (last session id/amount) to show "Processing…".
- `get_public_invoice` adds `card_ready` (connected and charges enabled) and the **deposit / next instalment amount** worked out on the server.

**`037_stripe_billing.sql`**:
- `subscriptions` (company_id pk, stripe_customer_id unique, stripe_subscription_id unique, plan, interval month|year, status, trial_end, current_period_end, cancel_at_period_end, updated_at). RLS: company members read; writes only by the service role.
- `companies.billing_status` cached for fast gating; `join_company` seat check unchanged (it already reads `companies.plan`).
- A grace rule in SQL (`company_access_plan(company)`): `trialing` / `active` → paid plan; `past_due` → paid plan for 7 days, then starter; `canceled` / `unpaid` → starter. Existing companies with no subscription keep their current plan, so nothing changes for current users.

## 6. Stripe Billing (Crewly subscriptions)

- **Products/prices** made once in Stripe with lookup keys: `starter_monthly`, `starter_yearly`, `pro_monthly`, `pro_yearly`, `business_monthly`, `business_yearly`. **Prices to be confirmed by you** (§10).
- **Free trial**: `subscription_data.trial_period_days` (e.g. 14) on Checkout. Optionally no card needed up front: `payment_method_collection=if_required`, with the trial ending in cancel if no card was added.
- **Upgrade / downgrade / cancel / card update / invoices**: the Stripe **Billing customer portal**, configured to allow switching between the 6 prices (upgrades prorated now, downgrades at period end) and cancelling at period end.
- **Webhooks**: `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `customer.subscription.trial_will_end` (3 days before → app alert + email), `invoice.paid`, `invoice.payment_failed` (→ banner "Update your card").
- **In the app**: Settings → Plan & services gets real **Start free trial / Upgrade / Manage billing** buttons in place of "Upgrades open soon". `accessFor()` reads the plan the webhook set. Developer mode still overrides everything for the team.

## 7. Security checklist
- [ ] Secret key and webhook secrets only in Supabase function secrets; nothing Stripe-secret in Vercel `NEXT_PUBLIC_*` or the repo.
- [ ] Every amount and fee is calculated in the function from database values; the browser only sends a token and a *choice* (`full` / `deposit` / `custom: cents`, re-checked against the balance).
- [ ] Webhook signature verified; `stripe_events` dedupe; unique Stripe ids on payments and refunds; Stripe idempotency keys on every create call.
- [ ] RLS on every new table; Stripe columns on `companies` protected by trigger; refunds owner/manager only; billing owner only.
- [ ] Hosted Checkout and hosted onboarding only; no card numbers or bank details stored anywhere.
- [ ] Test and live keys never mixed: `livemode` stored on every event and payment; functions refuse a live event with a test key and the other way round.

## 8. Build order (one PR each, all behind "connected" checks so nothing changes for anyone until it's used)
1. **036 + `stripe-webhook` skeleton + `stripe-connect` onboarding/status** → Settings → Getting paid: Connect with Stripe.
2. **Invoice card payments**: checkout with deposit/partial/full, webhook → payments, client "Processing… / Paid" page, alerts.
3. **Refunds + transaction details + payouts list.**
4. **037 + Billing**: prices, trial, Checkout, customer portal, webhook → plan, feature gating with grace period.
5. **Live switch**: live keys, live webhook endpoints, a $1 real payment to ourselves, refund it.

## 9. Testing (Stripe test mode / Sandbox)
- Onboarding with Stripe's test identity data → status reaches *ready*; a restricted account shows "Action needed".
- Test cards: `4242…` success, `4000 0000 0000 9995` declined, `4000 0025 0000 3155` 3-D Secure → invoice states correct; fee = 0.5% (e.g. $237.30 → $1.19 to the platform).
- Deposit, then a partial, then the rest → `partially_paid` → `paid`; overpay blocked.
- Replay the same webhook event 3× → one payment row.
- Full and partial refund → balance and status go back; platform fee refunded proportionally.
- Billing: trial start → `trialing`; test clock to the trial end → `active`; upgrade Pro→Business (prorated); downgrade at period end; failed card → `past_due` banner → 7-day grace → starter; cancel → starter at period end.
- RLS: a crew user and another company can't read Stripe tables or call refund/billing.
- Local unit tests for the fee and amount math (same approach as the existing pure-function tests).

## 10. Decisions needed from you before building
1. **Prices** for Starter / Pro / Business, monthly and yearly (CAD).
2. **Trial length** (14 days?) and whether a card is needed to start it.
3. **Name on Stripe and on receipts**: Crewly or Totus?
4. **Minimum part-payment** (e.g. $1 or $50) and whether clients can choose "Other amount" at all.
5. Who can **refund**: owner only, or owner + manager?
6. A Stripe account for the platform: you (or Lukacs) create it, turn on **Connect**, and paste the test secret key and two webhook secrets into Supabase (each function's setup screen in the app shows exactly where).
