import {
  PARTNER_AGREEMENT_VERSIONS,
  isPartnerAttributedLivePaymentsEnabled,
  isPartnerDigitalCommissionsEnabled,
  isPartnerPayoutsEnabled,
} from "@/lib/partner/partner-config";
import { isRecognizedPartnerLocation } from "@/lib/partner/partner-locations";
import { getPartnerProviderAcceptance } from "@/lib/partner/partner-provider-acceptance";
import type { PartnerRecord } from "@/lib/partner/partner-types";

export type EligibilityRequirement = {
  id: string;
  label: string;
  met: boolean;
  action: string;
  href: string;
};

export type ActivityEligibility = {
  activity: "digital_product" | "travel_introduction" | "hospitality_campaign" | "payout";
  eligible: boolean;
  commissionReady: boolean;
  requirements: EligibilityRequirement[];
  blockingReasons: string[];
};

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  return raw === "1" || raw.toLowerCase() === "true" || raw.toLowerCase() === "yes";
}

function hasCurrentAgreements(partner: PartnerRecord): boolean {
  return (
    partner.termsVersionAccepted === PARTNER_AGREEMENT_VERSIONS.terms &&
    partner.privacyVersionAccepted === PARTNER_AGREEMENT_VERSIONS.privacy &&
    partner.marketingRulesVersionAccepted === PARTNER_AGREEMENT_VERSIONS.marketingRules
  );
}

export function isPartnerOnboardingComplete(partner: PartnerRecord): boolean {
  const state = partner.onboardingState ?? {};
  return Boolean(
    partner.knowledgeCheckPassedAt &&
      hasCurrentAgreements(partner) &&
      state.offersAcknowledgedAt &&
      state.scenariosAcknowledgedAt &&
      state.compensationAcknowledgedAt &&
      state.payoutNoticeAcknowledgedAt &&
      (state.completedAt || partner.onboardingStep >= 11)
  );
}

export function getAcceptedPayoutCountryCodes(): string[] {
  return (process.env.PARTNER_PAYOUT_COUNTRY_CODES ?? "")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
}

export function isDigitalServiceApproved(): boolean {
  return envFlag("PARTNER_DIGITAL_SERVICE_APPROVED", false) && isPartnerDigitalCommissionsEnabled();
}

export function isLiveFinancialActivationOpen(): boolean {
  const acceptance = getPartnerProviderAcceptance();
  return (
    isDigitalServiceApproved() &&
    acceptance.customerPaymentsAccepted &&
    acceptance.payoutsAccepted &&
    isPartnerAttributedLivePaymentsEnabled() &&
    isPartnerPayoutsEnabled() &&
    getAcceptedPayoutCountryCodes().length > 0
  );
}

function requirement(
  id: string,
  label: string,
  met: boolean,
  action: string,
  href: string
): EligibilityRequirement {
  return { id, label, met, action, href };
}

export function evaluateOnboardingReadiness(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean }
): ActivityEligibility {
  const requirements = [
    requirement(
      "email",
      "Verify your email",
      options.emailConfirmed,
      "Open the confirmation link sent to your inbox.",
      "/partners/verify-email"
    ),
    requirement(
      "account",
      "Keep the account in good standing",
      partner.accountStatus !== "restricted" && partner.accountStatus !== "closed",
      "Contact support if this account is restricted or closed.",
      "/partners/dashboard/support"
    ),
    requirement(
      "country",
      "Confirm a recognized country or territory",
      Boolean(partner.countryCode && isRecognizedPartnerLocation(partner.countryCode)),
      "Add your country in settings or onboarding. A recognized country does not enable earning.",
      "/partners/dashboard/settings"
    ),
    requirement(
      "onboarding",
      "Complete guided onboarding",
      isPartnerOnboardingComplete(partner),
      "Finish the remaining onboarding steps, including the knowledge check.",
      "/partners/onboarding"
    ),
    requirement(
      "agreements",
      "Accept the current partner agreements",
      hasCurrentAgreements(partner),
      "Review and accept the current terms, privacy notice, and marketing rules.",
      "/partners/onboarding"
    ),
  ];

  const blockingReasons = requirements.filter((item) => !item.met).map((item) => item.action);
  return {
    activity: "digital_product",
    eligible: blockingReasons.length === 0,
    commissionReady: false,
    requirements,
    blockingReasons,
  };
}

export function evaluateDigitalEarningEligibility(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean }
): ActivityEligibility {
  const onboarding = evaluateOnboardingReadiness(partner, options);
  const acceptance = getPartnerProviderAcceptance();
  const acceptedCountries = getAcceptedPayoutCountryCodes();
  const country = partner.countryCode?.toUpperCase() ?? "";

  const requirements = [
    ...onboarding.requirements,
    requirement(
      "service",
      "Receive digital-product service approval",
      isDigitalServiceApproved(),
      "Live earning stays closed until the digital-product service is approved.",
      "/partners/dashboard/offers"
    ),
    requirement(
      "customer_payments",
      "Record customer-payment acceptance",
      acceptance.customerPaymentsAccepted && isPartnerAttributedLivePaymentsEnabled(),
      "Live earning stays closed until customer-payment acceptance is documented.",
      "/partners/dashboard/earnings"
    ),
    requirement(
      "payout_arrangement",
      "Use an accepted payout arrangement",
      acceptance.payoutsAccepted && isPartnerPayoutsEnabled(),
      "Live earning stays closed until a payout provider accepts this model in writing.",
      "/partners/dashboard/payouts"
    ),
    requirement(
      "supported_country",
      "Confirm an explicitly supported earning country",
      Boolean(country && acceptedCountries.includes(country)),
      acceptedCountries.length
        ? "This country is not on the approved earning and payout list."
        : "No earning country is approved yet. Selecting a recognized country does not enable earning.",
      "/partners/dashboard/settings"
    ),
  ];

  const blockingReasons = requirements.filter((item) => !item.met).map((item) => item.action);
  const eligible = blockingReasons.length === 0 && isLiveFinancialActivationOpen();
  return {
    activity: "digital_product",
    eligible,
    commissionReady: eligible,
    requirements,
    blockingReasons,
  };
}

export function evaluateIntroductionEligibility(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean },
  activity: "travel_introduction" | "hospitality_campaign"
): ActivityEligibility {
  const onboarding = evaluateOnboardingReadiness(partner, options);
  return {
    activity,
    eligible: onboarding.eligible,
    commissionReady: false,
    requirements: onboarding.requirements,
    blockingReasons: onboarding.blockingReasons,
  };
}

export function evaluatePayoutEligibility(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean }
): ActivityEligibility {
  const digital = evaluateDigitalEarningEligibility(partner, options);
  const requirements = [
    ...digital.requirements,
    requirement(
      "payout_account",
      "Complete payout-account verification",
      partner.payoutVerificationStatus === "verified" && Boolean(partner.payoutProviderAccountRef),
      "Connect and verify a payout account after the accepted provider is available.",
      "/partners/dashboard/payouts"
    ),
  ];

  const blockingReasons = requirements.filter((item) => !item.met).map((item) => item.action);
  return {
    activity: "payout",
    eligible: blockingReasons.length === 0,
    commissionReady: false,
    requirements,
    blockingReasons,
  };
}

export function evaluatePartnerEligibility(
  partner: PartnerRecord,
  options: { emailConfirmed: boolean }
) {
  return {
    onboarding: evaluateOnboardingReadiness(partner, options),
    digital: evaluateDigitalEarningEligibility(partner, options),
    travel: evaluateIntroductionEligibility(partner, options, "travel_introduction"),
    campaign: evaluateIntroductionEligibility(partner, options, "hospitality_campaign"),
    payout: evaluatePayoutEligibility(partner, options),
  };
}
