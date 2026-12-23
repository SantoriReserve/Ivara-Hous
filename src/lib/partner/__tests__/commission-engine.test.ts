import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateDigitalCommissionShares,
  digitalCdsWorkedExample,
} from "@/lib/partner/commission-engine";

const PLAN_30_5_2 = {
  directBps: 3000,
  sponsorL1Bps: 500,
  sponsorL2Bps: 200,
  maxAllocationBps: 3700,
};

describe("calculateDigitalCommissionShares", () => {
  it("splits a $150 sale as 45 / 7.50 / 3 with Ivara retaining 94.50", () => {
    const result = digitalCdsWorkedExample();
    assert.equal(result.allocatedCents, 4500 + 750 + 300);
    assert.equal(result.companyRetainedCents, 9450);

    const byRole = Object.fromEntries(result.shares.map((s) => [s.role, s.amountCents]));
    assert.equal(byRole.direct, 4500);
    assert.equal(byRole.sponsor_l1, 750);
    assert.equal(byRole.sponsor_l2, 300);
  });

  it("keeps missing sponsor shares with the company (no compression upward)", () => {
    const result = calculateDigitalCommissionShares({
      baseAmountCents: 15000,
      plan: PLAN_30_5_2,
      hasDirectPartner: true,
      hasSponsorL1: false,
      hasSponsorL2: false,
    });
    assert.equal(result.shares.length, 1);
    assert.equal(result.shares[0]?.amountCents, 4500);
    assert.equal(result.companyRetainedCents, 10500);
  });

  it("allocates nothing without a direct partner", () => {
    const result = calculateDigitalCommissionShares({
      baseAmountCents: 15000,
      plan: PLAN_30_5_2,
      hasDirectPartner: false,
      hasSponsorL1: true,
      hasSponsorL2: true,
    });
    assert.equal(result.allocatedCents, 0);
    assert.equal(result.companyRetainedCents, 15000);
  });

  it("floors fractional cents deterministically", () => {
    const result = calculateDigitalCommissionShares({
      baseAmountCents: 10001,
      plan: PLAN_30_5_2,
      hasDirectPartner: true,
      hasSponsorL1: true,
      hasSponsorL2: true,
    });
    assert.equal(result.shares.find((s) => s.role === "direct")?.amountCents, 3000);
    assert.equal(result.shares.find((s) => s.role === "sponsor_l1")?.amountCents, 500);
    assert.equal(result.shares.find((s) => s.role === "sponsor_l2")?.amountCents, 200);
    assert.equal(result.allocatedCents, 3700);
    assert.equal(result.companyRetainedCents, 6301);
  });

  it("never exceeds max allocation bps", () => {
    const result = calculateDigitalCommissionShares({
      baseAmountCents: 10000,
      plan: {
        directBps: 4000,
        sponsorL1Bps: 1000,
        sponsorL2Bps: 1000,
        maxAllocationBps: 3700,
      },
      hasDirectPartner: true,
      hasSponsorL1: true,
      hasSponsorL2: true,
    });
    assert.ok(result.allocatedCents <= 3700);
    assert.equal(result.companyRetainedCents, 10000 - result.allocatedCents);
  });

  it("treats negative bases as zero", () => {
    const result = calculateDigitalCommissionShares({
      baseAmountCents: -500,
      plan: PLAN_30_5_2,
      hasDirectPartner: true,
      hasSponsorL1: true,
      hasSponsorL2: true,
    });
    assert.equal(result.allocatedCents, 0);
    assert.equal(result.companyRetainedCents, 0);
  });
});
