# Payout provider comparison

Acceptance is unconfirmed for every provider below. Official documentation was reviewed on December 23, 2026. None of these notes is an integration, and none authorizes live payouts.

The disclosed model is free partner enrollment, no enrollment payments, and 30/5/2 commissions on qualifying $150 digital-product sales, including two sponsor levels.

## Provider-specific work that cannot be built yet

- Partner identity and tax-document collection
- Bank or wallet account collection
- Payee or recipient creation
- Batch submission to the provider
- Provider webhooks for paid, failed, and returned payments
- Provider reconciliation and fee or reserve reporting

Those steps connect only after a provider is selected and accepts the model in writing.

## Comparison

| Provider | Official interface | Fit for 30/5/2 | Acceptance |
|----------|--------------------|----------------|------------|
| Stripe Connect | Connect accounts, transfers, and payouts. Stripe’s restricted-businesses list prohibits “multilevel marketing services offering commission or recruitment-based sales.” Treasury docs also list multi-level marketing as prohibited or restricted. | Poor until Stripe gives written acceptance. Test checkout success is not acceptance. | Unconfirmed, and current public policy is adverse. |
| Tipalti | Payee API and payment-batch API. Payees complete Tipalti-hosted onboarding. | Built for supplier and affiliate payouts, but the acceptable-use policy prohibits certain multi-level marketing programs. | Unconfirmed. Ask Tipalti to review this exact model. |
| Trolley | Recipients, recipient accounts, batches, and a hosted widget. Processing starts only after `start-processing`. | Built for global recipient payouts. Public terms prohibit many high-risk categories; a partner integration guide also lists MLM and direct selling as unsupported. Official terms do not themselves establish acceptance. | Unconfirmed. |
| Payoneer | Payee registration links and mass-payout API, up to 500 payments per call, funded from a deposited balance. | Mass payouts fit scheduled batches. No public written acceptance of this 30/5/2 model was found. | Unconfirmed. |
| Wise Platform | Batch groups of up to 1,000 transfers, then a separate funding step. `COMPLETED` on a batch group means the group is closed, not that recipients were paid. | Useful for scheduled international transfers. No public written acceptance of this model was found. | Unconfirmed. |

## Single practical difference

Stripe’s published policy currently names multilevel commission or recruitment sales as prohibited. The other providers still require a written underwriting decision, but their public docs describe payee onboarding and batch payouts without an equivalent published prohibition in the pages reviewed.
