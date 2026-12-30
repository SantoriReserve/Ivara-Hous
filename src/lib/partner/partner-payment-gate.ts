import {
  canProcessPartnerAttributedCheckout,
  getPartnerAttributedPaymentsStatusLabel,
} from "@/lib/partner/partner-config";

export type PartnerAttributionPresence = {
  hasAttribution: boolean;
  partnerReferralCode: string | null;
  attributionVisitorKey: string | null;
};

/**
 * Gate for partner-attributed Stripe Checkout.
 * Non-attributed requests always pass (existing customer checkout intact).
 */
export function evaluatePartnerAttributedCheckoutGate(
  attribution: PartnerAttributionPresence
): {
  blocked: boolean;
  httpStatus: number;
  clientMessage: string | null;
  reason: string | null;
  stripeMode: ReturnType<typeof canProcessPartnerAttributedCheckout>["stripeMode"];
} {
  if (!attribution.hasAttribution) {
    return {
      blocked: false,
      httpStatus: 200,
      clientMessage: null,
      reason: null,
      stripeMode: canProcessPartnerAttributedCheckout().stripeMode,
    };
  }

  const decision = canProcessPartnerAttributedCheckout();
  if (decision.allowed) {
    return {
      blocked: false,
      httpStatus: 200,
      clientMessage: null,
      reason: null,
      stripeMode: decision.stripeMode,
    };
  }

  const clientMessage =
    decision.reason === "partner_attributed_live_payments_disabled"
      ? "Partner-referred checkout is not enabled for live payments yet. You can complete a normal purchase without partner attribution, or use the private test environment."
      : decision.reason === "partner_attributed_test_payments_disabled"
        ? "Partner-referred test checkout is currently disabled."
        : "Checkout is not available right now. Please try again later.";

  return {
    blocked: true,
    httpStatus: 403,
    clientMessage,
    reason: decision.reason,
    stripeMode: decision.stripeMode,
  };
}

export function partnerAttributedPaymentsBanner(): string {
  return getPartnerAttributedPaymentsStatusLabel();
}
