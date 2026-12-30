import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { evaluatePartnerAttributedCheckoutGate } from "@/lib/partner/partner-payment-gate";
import {
  canProcessPartnerAttributedCheckout,
  isPartnerCommissionAccrualEnvironmentAllowed,
  isPartnerSponsorCommissionsEnabled,
} from "@/lib/partner/partner-config";

const KEYS = [
  "STRIPE_SECRET_KEY",
  "PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED",
  "PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED",
  "PARTNER_SPONSOR_COMMISSIONS_ENABLED",
] as const;

describe("partner attributed payment gate", () => {
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      previous[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("allows non-attributed checkout on live Stripe keys", () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_example";
    process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED = "false";
    const gate = evaluatePartnerAttributedCheckoutGate({
      hasAttribution: false,
      partnerReferralCode: null,
      attributionVisitorKey: null,
    });
    assert.equal(gate.blocked, false);
  });

  it("blocks partner-attributed checkout on live Stripe keys by default", () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_example";
    delete process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED;
    const gate = evaluatePartnerAttributedCheckoutGate({
      hasAttribution: true,
      partnerReferralCode: "IHABCDEFGH",
      attributionVisitorKey: "visitor-1",
    });
    assert.equal(gate.blocked, true);
    assert.equal(gate.httpStatus, 403);
    assert.equal(gate.reason, "partner_attributed_live_payments_disabled");
  });

  it("allows partner-attributed checkout on test Stripe keys by default", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_example";
    delete process.env.PARTNER_ATTRIBUTED_TEST_PAYMENTS_ENABLED;
    const decision = canProcessPartnerAttributedCheckout();
    assert.equal(decision.allowed, true);
    assert.equal(decision.stripeMode, "test");
  });

  it("can disable sponsor commissions independently via env", () => {
    process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED = "false";
    assert.equal(isPartnerSponsorCommissionsEnabled(), false);
    process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED = "true";
    assert.equal(isPartnerSponsorCommissionsEnabled(), true);
  });

  it("blocks all commission accrual on live Stripe even when sponsor flag defaults true", () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_example";
    delete process.env.PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED;
    delete process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED;
    assert.equal(isPartnerSponsorCommissionsEnabled(), true);
    const accrual = isPartnerCommissionAccrualEnvironmentAllowed();
    assert.equal(accrual.allowed, false);
    assert.equal(accrual.reason, "live_commission_accrual_requires_attributed_live_payments");
  });

  it("allows commission accrual in Stripe test mode with sponsor flag true", () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_example";
    delete process.env.PARTNER_SPONSOR_COMMISSIONS_ENABLED;
    assert.equal(isPartnerSponsorCommissionsEnabled(), true);
    const accrual = isPartnerCommissionAccrualEnvironmentAllowed();
    assert.equal(accrual.allowed, true);
  });
});
