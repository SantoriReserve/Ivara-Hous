# Partner Platform — local environment setup

Do **not** copy production `sk_live_` keys into local partner testing.  
Do **not** change Vercel Production variables for this private verification.  
Never paste secret values into chat.

## Required variables

| Name | Where it comes from | Server-only? | Partner private testing notes |
|------|---------------------|--------------|-------------------------------|
| `NEXT_PUBLIC_SITE_URL` | Set to `http://localhost:3000` for local | No (public) | Local only |
| `NEXT_PUBLIC_SUPABASE_URL` | Isolated test project URL, not production `plwxhpfanbfoomqswhir` | No (public) | Digital-product workflow writes must stay off the production project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → API → `anon` `public` | No (public) | Browser auth |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API Keys → secret key (`sb_secret_…`). Legacy `service_role` JWTs are retired after every server is updated | **Yes** | Never expose to client, commit, or logs |
| `ADMIN_ACCESS_CODE` | Long random value, local and hosting env only | **Yes** | No built-in default |
| `ADMIN_PIN_SECRET` | Separate long random value. Required | **Yes** | Do not reuse the service-role key |
| `STRIPE_SECRET_KEY` | Stripe Dashboard → **Test mode** → Developers → API keys → Secret | **Yes** | Must be `sk_test_…` for partner attributed tests |
| `STRIPE_PRICE_ID` | Stripe **Test mode** → Product catalog → CDS price id | **Yes** (used server-side) | Test-mode price, not live |
| `STRIPE_WEBHOOK_SECRET` | Stripe CLI `stripe listen` or test webhook signing secret | **Yes** | Needed for refund/checkout webhook E2E |
| `OPENAI_API_KEY` | OpenAI dashboard (only if testing assessment) | **Yes** | Optional for partner-only flows |
| `PARTNER_PUBLIC_ENROLLMENT_ENABLED` | Set locally | Server | Keep `false` |
| `PARTNER_PUBLIC_PAGE_ENABLED` | Set locally | Server | Keep `false`. Separate from enrollment. Direct `/partners/program` still loads for review |
| `PARTNER_COMPENSATION_SCHEDULE_PUBLIC` | Set locally | Server | Keep `false`. Private preview labels 30/5/2 as proposed, not active |
| `PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED` | Set locally | Server | Keep `false` |
| `PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED` | Set locally | Server | `true` for private test checkout |
| `PARTNER_DIGITAL_COMMISSIONS_ENABLED` | Set locally | Server | `true` for ledger tests in **test** Stripe |
| `PARTNER_SPONSOR_COMMISSIONS_ENABLED` | Set locally | Server | `true` OK in test; **cannot** accrue on live Stripe without live-attributed approval |
| `PARTNER_PAYOUTS_ENABLED` | Set locally | Server | Keep `false` |
| `PARTNER_TRAVEL_COMMISSIONS_ENABLED` | Set locally | Server | Keep `false` |
| `PARTNER_CAMPAIGN_COMMISSIONS_ENABLED` | Set locally | Server | Keep `false` |
| `CRON_SECRET` | Generate a long random string | **Yes** | Optional until job cron testing |

Optional staff allowlists (server-only): `PARTNER_FOUNDER_EMAILS`, `PARTNER_OPERATIONS_EMAILS`, `PARTNER_FINANCE_EMAILS`, `PARTNER_CONTENT_EMAILS`. Admin allowlist emails already count as founder + operations.

## What to put in `.env.local` (local only)

1. Create `/tmp/Ivara-Hous-partner-8659/.env.test.local` (gitignored). Do not overwrite the production-pointing `.env.local`.
2. Put isolated test values from the table above into `.env.test.local`. Partner write scripts load that file only and refuse production project `plwxhpfanbfoomqswhir`.
3. Confirm `STRIPE_SECRET_KEY` starts with `sk_test_` (not `sk_live_`).
4. Confirm these stay disabled:

```bash
PARTNER_PUBLIC_ENROLLMENT_ENABLED=false
PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED=false
PARTNER_PAYOUTS_ENABLED=false
```

5. Do **not** run `vercel env pull` into Production settings, and do **not** overwrite Vercel Production values for this step.

## After `.env.local` is filled

```bash
# 1) Apply migration 013 in Supabase SQL Editor (see partner-migration-013.md)
# 2) Verify schema:
npx tsx scripts/verify-partner-migration-013.mts

# 3) Unit tests:
npm run test:partner

# 4) Synthetic signed-in E2E (creates partner-test-* users only):
npx tsx scripts/partner-e2e-private.mts
```

Then open **http://localhost:3000/partners/login** with the printed synthetic seller credentials.
