import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateDigitalCommissionShares } from "@/lib/partner/commission-engine";

/**
 * Mirrors reverseCommissionsForRefund proportional math without DB:
 * targetReversed = floor(original * refundedTotal / purchaseAmount)
 */
function proportionalReversal(params: {
  originalCents: number;
  purchaseAmountCents: number;
  previousRefundedCents: number;
  refundCents: number;
}): { delta: number; remaining: number; targetReversed: number } {
  const refundedTotal = Math.min(
    params.purchaseAmountCents,
    params.previousRefundedCents + params.refundCents
  );
  const targetReversed =
    refundedTotal >= params.purchaseAmountCents
      ? params.originalCents
      : Math.floor((params.originalCents * refundedTotal) / params.purchaseAmountCents);
  const previousReversed = Math.floor(
    (params.originalCents * Math.min(params.purchaseAmountCents, params.previousRefundedCents)) /
      params.purchaseAmountCents
  );
  const delta = targetReversed - previousReversed;
  return {
    delta,
    remaining: params.originalCents - targetReversed,
    targetReversed,
  };
}

describe("partial refund commission math", () => {
  const sale = calculateDigitalCommissionShares({
    baseAmountCents: 15000,
    plan: {
      directBps: 3000,
      sponsorL1Bps: 500,
      sponsorL2Bps: 200,
      maxAllocationBps: 3700,
    },
    hasDirectPartner: true,
    hasSponsorL1: true,
    hasSponsorL2: true,
  });

  it("reverses half of each share on a 50% refund", () => {
    for (const share of sale.shares) {
      const result = proportionalReversal({
        originalCents: share.amountCents,
        purchaseAmountCents: 15000,
        previousRefundedCents: 0,
        refundCents: 7500,
      });
      assert.equal(result.targetReversed, Math.floor(share.amountCents / 2));
      assert.equal(result.remaining, share.amountCents - result.targetReversed);
    }
  });

  it("is idempotent when the same cumulative refund is replayed", () => {
    const original = 4500;
    const first = proportionalReversal({
      originalCents: original,
      purchaseAmountCents: 15000,
      previousRefundedCents: 0,
      refundCents: 7500,
    });
    const replay = proportionalReversal({
      originalCents: original,
      purchaseAmountCents: 15000,
      previousRefundedCents: 7500,
      refundCents: 0,
    });
    // Replaying with refundCents=0 after already recording 7500 should not add delta
    // when previousRefunded already equals that total — simulate second call with same refund id
    // by computing delta from previousReversed already at target.
    assert.equal(first.delta, 2250);
    assert.equal(replay.targetReversed, first.targetReversed);
  });

  it("fully reverses on a complete refund after a partial", () => {
    const original = 4500;
    const partial = proportionalReversal({
      originalCents: original,
      purchaseAmountCents: 15000,
      previousRefundedCents: 0,
      refundCents: 5000,
    });
    const full = proportionalReversal({
      originalCents: original,
      purchaseAmountCents: 15000,
      previousRefundedCents: 5000,
      refundCents: 10000,
    });
    assert.ok(partial.delta > 0);
    assert.equal(full.targetReversed, original);
    assert.equal(full.remaining, 0);
    assert.equal(full.delta, original - partial.targetReversed);
  });
});
