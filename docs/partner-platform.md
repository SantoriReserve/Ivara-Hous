# Ivara Hous Partner Platform

Private partner distribution layer for promoting eligible digital products, travel introductions, and hospitality opportunities. Built inside the existing Next.js / Supabase / Stripe site.

**Status:** Operational partner workflows can run in private and isolated preview. Real charges, live commission accrual, and payouts stay off until written provider acceptance and the final live-financial launch requirements are met. Legal review is deferred to that launch stage. See [partner-payout-provider-decision.md](./partner-payout-provider-decision.md), [partner-provider-comparison.md](./partner-provider-comparison.md), [partner-payout-acceptance-inquiries.md](./partner-payout-acceptance-inquiries.md), and [partner-customer-payment-acceptance.md](./partner-customer-payment-acceptance.md).

## What works end to end (private)

1. Invitation-gated registration and sign-in at `/partners`.
2. Resumable interactive onboarding (profile → offers → scenarios → knowledge check → agreements → dashboard).
3. Partner dashboard sections: home, offers, links, customers, opportunities, network, earnings, payouts, resources, support, settings.
4. Referral redirect `/r/[code]` with server-side click recording and httpOnly attribution cookie.
5. Travel and hospitality intake forms attributed to a partner link.
6. Digital-product commission accruals on verified Stripe `checkout.session.completed` (ledger + allocations).
7. Refund/dispute adjustments via `charge.refunded` / `charge.dispute.created`.
8. Admin Partner Platform under `/admin/partners/*` (invitations, commissions, payouts draft, travel ops, opportunities, exceptions, audit).
9. Cron-style jobs for commission approval and dormancy classification.

## Routes and roles

### Partner (authenticated)

| Route | Purpose |
|-------|---------|
| `/partners` | Private landing (invite-only messaging) |
| `/partners/login` | Sign-in |
| `/partners/register` | Invitation-required registration |
| `/partners/onboarding` | Multi-step onboarding |
| `/partners/dashboard/*` | Partner console |
| `/partners/intro/travel` | Traveler intake (public form; attributed) |
| `/partners/intro/opportunity` | Prospect intake (public form; attributed) |
| `/r/[code]` | Referral redirect |

Partners only see their own records. Network views are aggregate counts only (no recruit PII, no customer identities of downline).

### Staff (existing admin gate + partner role emails)

| Role | Source | Capabilities |
|------|--------|--------------|
| Founder / operations | Admin allowlist + `PARTNER_FOUNDER_EMAILS` / `PARTNER_OPERATIONS_EMAILS` | Partners, invitations, travel, exceptions |
| Finance | `PARTNER_FINANCE_EMAILS` (+ founder) | Commissions, payouts, finance metrics |
| Content | `PARTNER_CONTENT_EMAILS` | Campaign opportunities |
| PIN owner | Admin PIN session | Treated as founder + operations |

Admin allowlist emails already receive founder + operations for partner admin.

Existing customer dashboard (`/dashboard`) and purchases are unchanged.

## Feature flags (keep private)

Defaults in `.env.example`:

| Flag | Default | Effect |
|------|---------|--------|
| `PARTNER_PUBLIC_ENROLLMENT_ENABLED` | `false` | No self-service public enrollment |
| `PARTNER_INVITATION_REQUIRED` | `true` | Invitation code required |
| `PARTNER_PAYOUTS_ENABLED` | `false` | No live bank payouts |
| `PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED` | `false` | Blocks partner-attributed Stripe Checkout on `sk_live_` |
| `PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED` | `true` | Allows attributed Checkout only with `sk_test_` |
| `PARTNER_SPONSOR_COMMISSIONS_ENABLED` | `true` | Server gate for L1/L2 accruals (independent of payouts) |
| `PARTNER_TRAVEL_COMMISSIONS_ENABLED` | `false` | Travel commissions off |
| `PARTNER_CAMPAIGN_COMMISSIONS_ENABLED` | `false` | Campaign commissions off |
| `PARTNER_MARKETING_CAMPAIGNS_ENABLED` | `false` | Outgoing partner marketing off |
| `PARTNER_DIGITAL_COMMISSIONS_ENABLED` | `true` | Ledger accruals for attributed CDS sales |

**Payment-processing eligibility ≠ payout eligibility.** Attributed live checkout, digital ledger accruals, sponsor accruals, and bank payouts are four separate controls. Existing non-attributed Creator Development checkout is unchanged.

An admin UI toggle is **not** proof of external legal or payment-provider acceptance. `PARTNER_PAYOUTS_ENABLED` alone does not constitute provider approval.

See also: [partner-migration-013.md](./partner-migration-013.md), [partner-jobs.md](./partner-jobs.md).

Private pages send `X-Robots-Tag: noindex, nofollow` and set metadata robots. noindex is not access control; authz is enforced in middleware and server actions.

## Data model

Migration: `supabase/migrations/013_partner_platform.sql`

Core tables: `partners`, `partner_invitations`, `partner_offers`, `partner_compensation_plans`, `partner_links`, `partner_referral_events`, `partner_attributions`, `partner_ledger_*`, `partner_commission_allocations`, `partner_payout_*`, `partner_travel_introductions`, `partner_opportunities`, resources/community/support/exceptions/agreements, `partner_audit_events`.

Purchases gain `partner_attribution_id` and `attributed_partner_id`.

Account status, `sales_eligible`, and `payout_eligible` are separate fields.

## Attribution and sponsorship

- **Customer attribution** is separate from **partner sponsorship**.
- Last eligible partner referral within configurable window (plan `referral_window_days`, default 30).
- Snapshot on order creation; normal site return does not invent a new referral.
- Cross-device attribution is limited to authenticated email matching when available; perfect cross-device tracking is not claimed.
- Sponsor assigned at enrollment from a valid invitation (optional). Self-sponsorship and circular chains are rejected. Staff corrections require reason + audit.

## Digital commission rules (proposed)

Active plan seed: `digital-cds-v1` — 30% direct / 5% L1 / 2% L2 (max 37%). Base = collected product amount after discounts, excluding tax. Floor rounding; unpaid sponsor shares stay with Ivara (no compression). Self-purchases excluded by default. Refunds reverse proportionally. Prior transactions keep their plan version.

Worked example for $150: direct $45, L1 $7.50, L2 $3, Ivara $94.50 before expenses.

These are proposed rules pending founder legal approval—not legal certification.

## Financial integrity

- Integer minor units + explicit currency.
- Balanced ledger entries with idempotency keys.
- Commission lifecycle: pending → approved → payable → payout_initiated → paid (+ held / reversed / disputed).
- Real payouts blocked by `DisabledPayoutAdapter` until flags + approved provider.
- Refund after payout opens exception / clawback workflow; no automatic bank debit.

## Travel and hospitality

- Partners introduce; they do not book via shared credentials.
- Staff manually record booking references and received commission. Travel payout automation stays off until founder confirms arrangement.
- Campaign commissions require approved agency-fee base and schedule; creator obligations follow existing contracts and are separate from partner commission rules.
- No Fora API or scraping is assumed or implemented.

## Payment providers

Checkout for the Creator Development Plan remains on the existing Stripe integration (customer payments).

Partner **payouts** use a provider-neutral adapter (`src/lib/partner/payout-adapter.ts`). Stripe Connect is **not** assumed to accept this multilevel commission model. Until an approved provider is configured:

- Live payouts stay disabled.
- UI states payout integration status explicitly.
- No fake “paid to bank” states.

## Automation jobs

| Endpoint | Purpose |
|----------|---------|
| `POST /api/partner/jobs/approve-commissions` | Move eligible pending → approved |
| `POST /api/partner/jobs/dormancy` | Mark dormant after inactivity (does not erase commissions) |

Auth: `Authorization: Bearer $CRON_SECRET` or signed-in admin POST with role checks.

## Apply migration

```bash
# Using your existing Supabase workflow, apply:
supabase/migrations/013_partner_platform.sql
```

Rollback: reverse is non-trivial (new tables + purchase columns). Prefer forward fixes; do not drop ledger tables with posted entries without a finance-approved archive plan.

## Tests

```bash
npm run test:partner
```

Covers 30/5/2 math, missing sponsors, max allocation, default flags (enrollment/payouts off), disabled payout adapter.

## Backup and recovery

Use existing Supabase backup policy. Partner ledger and commission tables must be included in PITR / logical dumps before enabling live payouts. Test restore of `partner_ledger_entries` and `partner_commission_allocations` before first live payout batch.

## External decisions still required

1. Accepted payout provider (and country support) — do not invent Stripe Connect acceptance.
2. Legal review at the final live-financial launch stage, after ordinary development.
3. Travel commission arrangement confirmation before enabling travel payouts.
4. Campaign project budgets / schedules before campaign commissions.
5. Apply migration 013 to the target Supabase project.
6. Subscribe Stripe webhook to `charge.refunded` and `charge.dispute.created`.
7. Set `CRON_SECRET` and schedule job routes if desired.
8. Intentionally flip `PARTNER_PUBLIC_ENROLLMENT_ENABLED` only when ready for public enrollment (and only after building the public marketing page separately).

## Automatic vs staff

| Automatic | Staff |
|-----------|--------|
| Link generation, click attribution cookie | Invitation issuance |
| Digital commission create on verified payment | Travel booking/commission reconciliation |
| Refund/dispute commission adjustments | Opportunity pipeline / proposal / contracts |
| Onboarding progress persistence | Creator confirmation and delivery |
| Dormancy classification (job) | Sponsor corrections, attribution disputes |
| Commission approval after hold window (job) | Payout batch send (blocked until provider) |
| Exception creation for clawbacks | Exception resolution |

## Launch controls keeping the program private

1. `PARTNER_PUBLIC_ENROLLMENT_ENABLED=false`
2. Invitation required for registration
3. No Partner Platform links in public `NAV_LINKS` / `FOOTER_LINKS`
4. No public “Become an Ivara Partner” marketing page
5. `PARTNER_PAYOUTS_ENABLED=false` + disabled payout adapter
6. Travel/campaign commission flags off
7. Partner routes noindex + auth middleware
