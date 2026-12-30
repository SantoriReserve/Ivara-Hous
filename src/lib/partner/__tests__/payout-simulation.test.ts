import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyNegativeBalance,
  nextSimulatedPayoutStep,
  simulatedPayoutLabel,
} from "@/lib/partner/payout-simulation";

describe("labeled test payout preview", () => {
  it("walks failure and recovery before any confirmation", () => {
    let step = nextSimulatedPayoutStep("scheduled");
    assert.equal(step, "submitted");
    step = nextSimulatedPayoutStep(step);
    assert.equal(step, "failed");
    step = nextSimulatedPayoutStep(step);
    assert.equal(step, "recovered");
    step = nextSimulatedPayoutStep(step);
    assert.equal(step, "confirmed");
    assert.match(simulatedPayoutLabel("submitted"), /not paid/i);
    assert.match(simulatedPayoutLabel("confirmed"), /no real money/i);
  });

  it("offsets a clawback against the next payable amount", () => {
    const result = applyNegativeBalance({ payableCents: 4500, clawbackCents: 1500 });
    assert.equal(result.payableCents, 3000);
    assert.equal(result.remainingClawbackCents, 0);
  });
});
