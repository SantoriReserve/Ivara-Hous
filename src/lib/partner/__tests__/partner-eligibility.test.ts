import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PARTNER_AGREEMENT_VERSIONS } from "@/lib/partner/partner-config";
import {
  evaluateDigitalEarningEligibility,
  evaluateOnboardingReadiness,
  evaluatePayoutEligibility,
} from "@/lib/partner/partner-eligibility";
import type { PartnerRecord } from "@/lib/partner/partner-types";

function partner(overrides: Partial<PartnerRecord> = {}): PartnerRecord {
  return {
    id: "p1",
    userId: "u1",
    email: "partner@example.com",
    fullName: "Test Partner",
    preferredLanguage: "en",
    timezone: "UTC",
    countryCode: "US",
    marketingChannels: [],
    intendedActivities: ["digital_product"],
    referralCode: "IHTESTCODE",
    username: "test-partner",
    sponsorPartnerId: null,
    invitationId: null,
    accountStatus: "onboarding",
    salesEligible: false,
    payoutEligible: false,
    onboardingStep: 11,
    onboardingState: {
      offersAcknowledgedAt: "2026-01-01T00:00:00.000Z",
      scenariosAcknowledgedAt: "2026-01-01T00:00:00.000Z",
      compensationAcknowledgedAt: "2026-01-01T00:00:00.000Z",
      payoutNoticeAcknowledgedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:00:00.000Z",
    },
    knowledgeCheckPassedAt: "2026-01-01T00:00:00.000Z",
    termsVersionAccepted: PARTNER_AGREEMENT_VERSIONS.terms,
    termsAcceptedAt: "2026-01-01T00:00:00.000Z",
    privacyVersionAccepted: PARTNER_AGREEMENT_VERSIONS.privacy,
    privacyAcceptedAt: "2026-01-01T00:00:00.000Z",
    marketingRulesVersionAccepted: PARTNER_AGREEMENT_VERSIONS.marketingRules,
    marketingRulesAcceptedAt: "2026-01-01T00:00:00.000Z",
    lastMeaningfulActivityAt: null,
    dormantAt: null,
    restrictedReason: null,
    payoutProvider: null,
    payoutProviderAccountRef: null,
    payoutVerificationStatus: "not_started",
    isTestAccount: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("automatic earning eligibility", () => {
  it("treats onboarding complete as separate from live earning", () => {
    const ready = evaluateOnboardingReadiness(partner(), { emailConfirmed: true });
    const earning = evaluateDigitalEarningEligibility(partner(), { emailConfirmed: true });
    assert.equal(ready.eligible, true);
    assert.equal(earning.eligible, false);
  });

  it("does not enable live earning merely because a recognized country is selected", () => {
    const result = evaluateDigitalEarningEligibility(partner({ countryCode: "US" }), {
      emailConfirmed: true,
    });
    assert.equal(result.eligible, false);
    assert.ok(result.requirements.some((item) => item.id === "supported_country" && !item.met));
  });

  it("returns an actionable reason when email is unverified", () => {
    const result = evaluateOnboardingReadiness(partner(), { emailConfirmed: false });
    assert.equal(result.eligible, false);
    assert.match(result.blockingReasons[0] ?? "", /confirmation link/i);
  });

  it("keeps payouts blocked without written provider acceptance", () => {
    const previous = {
      provider: process.env.PARTNER_PAYOUT_PROVIDER,
      acceptance: process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF,
      countries: process.env.PARTNER_PAYOUT_COUNTRY_CODES,
    };
    delete process.env.PARTNER_PAYOUT_PROVIDER;
    delete process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF;
    delete process.env.PARTNER_PAYOUT_COUNTRY_CODES;
    try {
      const result = evaluatePayoutEligibility(partner(), { emailConfirmed: true });
      assert.equal(result.eligible, false);
      assert.ok(result.requirements.some((item) => item.id === "payout_arrangement" && !item.met));
    } finally {
      if (previous.provider === undefined) delete process.env.PARTNER_PAYOUT_PROVIDER;
      else process.env.PARTNER_PAYOUT_PROVIDER = previous.provider;
      if (previous.acceptance === undefined) delete process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF;
      else process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF = previous.acceptance;
      if (previous.countries === undefined) delete process.env.PARTNER_PAYOUT_COUNTRY_CODES;
      else process.env.PARTNER_PAYOUT_COUNTRY_CODES = previous.countries;
    }
  });
});
