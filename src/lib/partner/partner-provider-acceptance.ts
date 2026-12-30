/**
 * Written provider acceptance for this multilayer partner model.
 * Stripe test-mode success is not acceptance. A payout flag alone is not acceptance.
 */

export type ProviderAcceptanceRecord = {
  customerPaymentsAccepted: boolean;
  payoutsAccepted: boolean;
  customerPaymentsReason: string;
  payoutsReason: string;
  payoutProvider: string | null;
  payoutAcceptanceRef: string | null;
  customerPaymentsAcceptanceRef: string | null;
};

function envText(name: string): string {
  return process.env[name]?.trim() ?? "";
}

export function getPartnerProviderAcceptance(): ProviderAcceptanceRecord {
  const payoutProvider = envText("PARTNER_PAYOUT_PROVIDER").toLowerCase() || null;
  const payoutAcceptanceRef = envText("PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF") || null;
  const customerPaymentsAcceptanceRef =
    envText("PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF") || null;

  const payoutsAccepted = Boolean(
    payoutProvider && payoutProvider !== "test" && payoutAcceptanceRef
  );
  const customerPaymentsAccepted = Boolean(customerPaymentsAcceptanceRef);

  return {
    customerPaymentsAccepted,
    payoutsAccepted,
    payoutProvider,
    payoutAcceptanceRef,
    customerPaymentsAcceptanceRef,
    customerPaymentsReason: customerPaymentsAccepted
      ? "Written acceptance is recorded for partner-attributed customer payments."
      : "No written provider acceptance is recorded for partner-attributed customer payments on this multilayer model.",
    payoutsReason: payoutsAccepted
      ? "Written acceptance is recorded for the named payout provider."
      : "No written payout-provider acceptance is recorded for this multilayer partner model.",
  };
}

export function isAcceptedRealPayoutProvider(): boolean {
  return getPartnerProviderAcceptance().payoutsAccepted;
}
