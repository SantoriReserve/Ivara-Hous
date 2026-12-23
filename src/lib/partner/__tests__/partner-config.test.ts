import assert from "node:assert/strict";
import { describe, it, beforeEach, afterEach } from "node:test";
import {
  isPartnerCampaignCommissionsEnabled,
  isPartnerInvitationRequired,
  isPartnerMarketingCampaignsEnabled,
  isPartnerPayoutsEnabled,
  isPartnerCompensationSchedulePublic,
  isPartnerPublicEnrollmentEnabled,
  isPartnerPublicPageEnabled,
  isPartnerTravelCommissionsEnabled,
} from "@/lib/partner/partner-config";

const FLAG_KEYS = [
  "PARTNER_PUBLIC_ENROLLMENT_ENABLED",
  "PARTNER_PUBLIC_PAGE_ENABLED",
  "PARTNER_COMPENSATION_SCHEDULE_PUBLIC",
  "PARTNER_PAYOUTS_ENABLED",
  "PARTNER_TRAVEL_COMMISSIONS_ENABLED",
  "PARTNER_CAMPAIGN_COMMISSIONS_ENABLED",
  "PARTNER_MARKETING_CAMPAIGNS_ENABLED",
  "PARTNER_INVITATION_REQUIRED",
] as const;

describe("partner-config defaults", () => {
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of FLAG_KEYS) {
      previous[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of FLAG_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("keeps public enrollment and live payouts disabled by default", () => {
    // Flags are read from process.env on each call.
    assert.equal(isPartnerPublicEnrollmentEnabled(), false);
    assert.equal(isPartnerPublicPageEnabled(), true);
    assert.equal(isPartnerCompensationSchedulePublic(), false);
    assert.equal(isPartnerInvitationRequired(), true);
    assert.equal(isPartnerPayoutsEnabled(), false);
    assert.equal(isPartnerTravelCommissionsEnabled(), false);
    assert.equal(isPartnerCampaignCommissionsEnabled(), false);
    assert.equal(isPartnerMarketingCampaignsEnabled(), false);
  });
});
