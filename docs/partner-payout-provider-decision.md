# Partner provider underwriting packet

Ivara Partners is not live for earning or payouts. Stripe test-mode checkout success is not provider acceptance.

## Business identity

| Item | Value |
|------|--------|
| Trading name | Ivara Hous |
| Website | https://www.ivarahous.com |
| Contact | info@ivarahous.com |
| Legal entity name | Unknown — not documented in the current operating records |
| Registered address | Unknown — not documented in the current operating records |
| Owner legal identity | Unknown — not documented in the current operating records |
| Business type | Luxury travel agency and creator-development business |

## Product and enrollment

| Item | Value |
|------|--------|
| Product | 40-Day Creator Development Plan |
| Customer price | $150 USD, one-time digital product |
| Delivery | Digital dashboard and plan after purchase |
| Partner enrollment | Free |
| Enrollment payment | None. Partners do not pay to join, and joining does not create a commission |
| Recruiting payment | None. Sponsorship can apply only after a qualifying customer sale |

## Proposed digital commission structure

On one fully eligible $150 digital sale, when a selling partner and both sponsors exist:

- Selling partner: 30% = $45.00
- Direct sponsor: 5% = $7.50
- Next sponsor: 2% = $3.00
- Maximum allocated: 37%
- Unpaid sponsor shares stay with Ivara Hous
- Base: collected product amount after discounts, excluding tax

Travel and campaign commissions are not part of this underwriting request. Those activities stay separately controlled until commercial terms exist.

## Expected volumes

| Item | Value |
|------|--------|
| Current live partner count | Unknown |
| Expected monthly attributed sales | Unknown |
| Expected monthly payout volume | Unknown |
| Average payout size | Unknown |
| Payout countries requested | Unknown — no country list is approved yet |

## Refund and payout policies

- Digital commissions stay pending for a configured hold, currently 30 days, so a refund can be applied.
- A refund or cancellation reverses unpaid connected commissions.
- A dispute holds unpaid commissions until resolved.
- A refund after payout initiation or payment opens a clawback exception. There is no automatic bank debit.
- Configured payout policy date: the 15th of each month.
- Configured minimum payout threshold: $50 USD.
- Those dates and thresholds are policy settings, not guaranteed payments, while payouts are unavailable.
- A submitted payout is not paid until the provider confirms settlement.
- Failed payouts return to payable for recovery.

## Decision required

1. Ask the customer-payment provider, currently Stripe, for written acceptance of live partner-attributed charges for this model. Unsent draft: [partner-customer-payment-acceptance.md](./partner-customer-payment-acceptance.md).
2. Ask a payout provider for written acceptance of independent-partner payouts, including sponsor allocations. Stripe Connect is not assumed to accept this model. Unsent drafts for Tipalti, Trolley, Payoneer, and Wise: [partner-payout-acceptance-inquiries.md](./partner-payout-acceptance-inquiries.md).

## Remaining integration work after provider selection

- Record written acceptance references and the approved country list
- Implement the selected provider’s partner onboarding and identity verification
- Store payout-account status from provider webhooks
- Send scheduled payouts from the ledger with idempotency keys
- Reconcile provider results automatically
- Handle fees, reserves, currency conversion, failed payments, and retries
- Keep “Paid” unavailable until provider confirmation
- Run a controlled real-money verification only after written provider acceptance. Legal review belongs to the final live-financial launch, not ordinary development.

## Records to store after written acceptance

- `PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF`
- `PARTNER_PAYOUT_PROVIDER`
- `PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF`
- `PARTNER_PAYOUT_COUNTRY_CODES`
- `PARTNER_DIGITAL_SERVICE_APPROVED=true` only after the service itself is approved

Live financial features stay off until those records exist. Legal review is deferred to the final live-financial launch.
