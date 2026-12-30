import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPayoutIdempotencyKey,
  commissionStatusAfterProviderResult,
  getNextPayoutDate,
  refundAfterPayoutRequiresClawback,
  shouldMarkCommissionPaid,
} from "@/lib/partner/payout-workflow";
import { getPartnerProviderAcceptance } from "@/lib/partner/partner-provider-acceptance";

describe("payout workflow invariants", () => {
  it("does not treat a submitted payout as paid", () => {
    assert.equal(commissionStatusAfterProviderResult("initiated"), "payout_initiated");
    assert.equal(shouldMarkCommissionPaid("initiated"), false);
    assert.equal(commissionStatusAfterProviderResult("paid"), "paid");
    assert.equal(shouldMarkCommissionPaid("paid"), true);
  });

  it("returns a failed payout to payable for recovery", () => {
    assert.equal(commissionStatusAfterProviderResult("failed"), "payable");
    assert.equal(shouldMarkCommissionPaid("failed"), false);
  });

  it("builds a stable idempotency key for the same allocations regardless of order", () => {
    const first = buildPayoutIdempotencyKey({
      partnerId: "p1",
      allocationIds: ["b", "a"],
      amountCents: 5000,
      currency: "usd",
      scheduleDate: "2026-12-15",
    });
    const second = buildPayoutIdempotencyKey({
      partnerId: "p1",
      allocationIds: ["a", "b"],
      amountCents: 5000,
      currency: "usd",
      scheduleDate: "2026-12-15",
    });
    assert.equal(first, second);
  });

  it("opens a clawback path for refunds after payout initiation or payment", () => {
    assert.equal(refundAfterPayoutRequiresClawback("paid"), true);
    assert.equal(refundAfterPayoutRequiresClawback("payout_initiated"), true);
    assert.equal(refundAfterPayoutRequiresClawback("payable"), false);
  });

  it("schedules the next published payout date", () => {
    const next = getNextPayoutDate(new Date("2026-12-15T12:00:00.000Z"));
    assert.equal(next.toISOString().slice(0, 10), "2027-01-15");
  });

  it("does not treat Stripe test success or a synthetic provider as acceptance", () => {
    const previous = {
      provider: process.env.PARTNER_PAYOUT_PROVIDER,
      acceptance: process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF,
      payments: process.env.PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF,
    };
    process.env.PARTNER_PAYOUT_PROVIDER = "test";
    delete process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF;
    delete process.env.PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF;
    try {
      const acceptance = getPartnerProviderAcceptance();
      assert.equal(acceptance.payoutsAccepted, false);
      assert.equal(acceptance.customerPaymentsAccepted, false);
    } finally {
      if (previous.provider === undefined) delete process.env.PARTNER_PAYOUT_PROVIDER;
      else process.env.PARTNER_PAYOUT_PROVIDER = previous.provider;
      if (previous.acceptance === undefined) delete process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF;
      else process.env.PARTNER_PAYOUT_PROVIDER_ACCEPTANCE_REF = previous.acceptance;
      if (previous.payments === undefined) delete process.env.PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF;
      else process.env.PARTNER_CUSTOMER_PAYMENTS_ACCEPTANCE_REF = previous.payments;
    }
  });
});
