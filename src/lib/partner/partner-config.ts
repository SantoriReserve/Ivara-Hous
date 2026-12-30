/**
 * Partner Platform feature flags.
 * Public enrollment and live payouts stay OFF until the founder enables them
 * after payment-provider acceptance. Legal review belongs to the final live-financial launch.
 */

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  return raw === "1" || raw.toLowerCase() === "true" || raw.toLowerCase() === "yes";
}

export const PARTNER_AGREEMENT_VERSIONS = {
  terms: "2026-07-01",
  privacy: "2026-07-01",
  marketingRules: "2026-07-01",
} as const;

export function isPartnerPlatformEnabled(): boolean {
  // Platform available for private testing by default when tables exist.
  return envFlag("PARTNER_PLATFORM_ENABLED", true);
}

/** When false, only founder-issued invitation codes can register. */
export function isPartnerPublicEnrollmentEnabled(): boolean {
  return envFlag("PARTNER_PUBLIC_ENROLLMENT_ENABLED", false);
}

/**
 * Shows the public program page in site navigation and allows indexing.
 * Independent of enrollment, attributed payments, and payouts.
 */
export function isPartnerPublicPageEnabled(): boolean {
  return envFlag("PARTNER_PUBLIC_PAGE_ENABLED", true);
}

/**
 * Allows the proposed commission percentages on a publicly visible page.
 * Default false. A private preview may still label the schedule as not active.
 */
export function isPartnerCompensationSchedulePublic(): boolean {
  return envFlag("PARTNER_COMPENSATION_SCHEDULE_PUBLIC", false);
}

/** When false, invitation is always required. */
export function isPartnerInvitationRequired(): boolean {
  if (isPartnerPublicEnrollmentEnabled()) {
    return envFlag("PARTNER_INVITATION_REQUIRED", false);
  }
  return true;
}

/** Commission calculation may run; bank payouts stay disabled until true. */
export function isPartnerDigitalCommissionsEnabled(): boolean {
  return envFlag("PARTNER_DIGITAL_COMMISSIONS_ENABLED", true);
}

/**
 * Sponsor (L1/L2) commission accruals. Independent of direct-seller commissions and of payouts.
 * Default true for private Stripe **test** verification of 30/5/2. This flag alone never
 * authorizes live/real-money accrual — see `isPartnerCommissionAccrualEnvironmentAllowed()`.
 */
export function isPartnerSponsorCommissionsEnabled(): boolean {
  return envFlag("PARTNER_SPONSOR_COMMISSIONS_ENABLED", true);
}

export function isPartnerTravelCommissionsEnabled(): boolean {
  return envFlag("PARTNER_TRAVEL_COMMISSIONS_ENABLED", false);
}

export function isPartnerCampaignCommissionsEnabled(): boolean {
  return envFlag("PARTNER_CAMPAIGN_COMMISSIONS_ENABLED", false);
}

/**
 * Partner-attributed Stripe Checkout on live keys (sk_live_).
 * Default OFF — existing non-attributed checkout is unaffected.
 * Enabling this is not payment-provider acceptance of the partner model.
 */
export function isPartnerAttributedLivePaymentsEnabled(): boolean {
  return envFlag("PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED", false);
}

/**
 * Partner-attributed Stripe Checkout on test keys (sk_test_) for private verification.
 * Default ON so private E2E can use Stripe test mode without touching live money.
 */
export function isPartnerAttributedTestPaymentsEnabled(): boolean {
  return envFlag("PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED", true);
}

/** Real money payouts. Admin toggle alone is not external provider approval. */
export function isPartnerPayoutsEnabled(): boolean {
  return envFlag("PARTNER_PAYOUTS_ENABLED", false);
}

export function getStripeSecretKeyMode(): "live" | "test" | "unknown" | "missing" {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!key) return "missing";
  if (key.startsWith("sk_live_")) return "live";
  if (key.startsWith("sk_test_")) return "test";
  return "unknown";
}

/**
 * Whether partner-attributed checkout may create a Stripe session under the current key mode.
 * Unrelated (non-attributed) checkout is always allowed by this helper.
 */
export function canProcessPartnerAttributedCheckout(): {
  allowed: boolean;
  reason: string | null;
  stripeMode: ReturnType<typeof getStripeSecretKeyMode>;
} {
  const stripeMode = getStripeSecretKeyMode();
  if (stripeMode === "missing" || stripeMode === "unknown") {
    return {
      allowed: false,
      reason: "stripe_key_unavailable",
      stripeMode,
    };
  }
  if (stripeMode === "live") {
    if (!isPartnerAttributedLivePaymentsEnabled()) {
      return {
        allowed: false,
        reason: "partner_attributed_live_payments_disabled",
        stripeMode,
      };
    }
    return { allowed: true, reason: null, stripeMode };
  }
  // test mode
  if (!isPartnerAttributedTestPaymentsEnabled()) {
    return {
      allowed: false,
      reason: "partner_attributed_test_payments_disabled",
      stripeMode,
    };
  }
  return { allowed: true, reason: null, stripeMode };
}

export function getPartnerAttributedPaymentsStatusLabel(): string {
  const stripeMode = getStripeSecretKeyMode();
  if (stripeMode === "live" && !isPartnerAttributedLivePaymentsEnabled()) {
    return "Partner-attributed checkout is blocked on live Stripe keys. Existing non-referral checkout is unchanged. Use Stripe test mode for private partner payment tests.";
  }
  if (stripeMode === "test" && isPartnerAttributedTestPaymentsEnabled()) {
    return "Partner-attributed checkout is allowed in Stripe test mode only. Live attributed payments remain disabled.";
  }
  if (!isPartnerAttributedTestPaymentsEnabled() && !isPartnerAttributedLivePaymentsEnabled()) {
    return "Partner-attributed checkout is disabled for both test and live Stripe keys.";
  }
  return "Partner-attributed payment processing follows current environment flags.";
}

/**
 * Whether any partner commission ledger accrual (direct or sponsor) is allowed under the
 * current Stripe key mode. Default-true digital/sponsor flags must not create real-money
 * liabilities while live attributed payments remain unapproved.
 */
export function isPartnerCommissionAccrualEnvironmentAllowed(): {
  allowed: boolean;
  reason: string | null;
  stripeMode: ReturnType<typeof getStripeSecretKeyMode>;
} {
  const stripeMode = getStripeSecretKeyMode();
  if (stripeMode === "test") {
    return { allowed: true, reason: null, stripeMode };
  }
  if (stripeMode === "live") {
    if (isPartnerAttributedLivePaymentsEnabled()) {
      return { allowed: true, reason: null, stripeMode };
    }
    return {
      allowed: false,
      reason: "live_commission_accrual_requires_attributed_live_payments",
      stripeMode,
    };
  }
  return {
    allowed: false,
    reason: "stripe_key_unavailable_for_commission_accrual",
    stripeMode,
  };
}

export function isPartnerMarketingCampaignsEnabled(): boolean {
  return envFlag("PARTNER_MARKETING_CAMPAIGNS_ENABLED", false);
}

export function getPartnerMinPayoutCents(): number {
  const raw = Number(process.env.PARTNER_MIN_PAYOUT_CENTS ?? "5000");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 5000;
}

export function getPartnerDormancyDays(): number {
  const raw = Number(process.env.PARTNER_DORMANCY_DAYS ?? "90");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 90;
}

export function getPartnerOpportunityOwnershipDays(): number {
  const raw = Number(process.env.PARTNER_OPPORTUNITY_OWNERSHIP_DAYS ?? "60");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 60;
}

export function getPartnerPayoutStatusLabel(): string {
  if (!isPartnerPayoutsEnabled()) {
    return "Payouts are not available yet. A recorded commission is not a payment.";
  }
  return "Payouts can be sent after identity and payout details are verified. A submitted payout is not paid until the provider confirms it.";
}

export function getPartnerEnrollmentStatusLabel(): string {
  if (!isPartnerPublicEnrollmentEnabled()) {
    return "Self-service enrollment is not open yet. An invitation is required.";
  }
  return "Self-service enrollment is open. Joining does not activate live charges or payouts.";
}
