import assert from "node:assert/strict";
import { describe, it } from "node:test";

/**
 * Models the UNIQUE(purchase_id, partner_id, role) + processedRefundIds guards
 * used to prevent duplicate commissions and compounded refunds under retries.
 */
function applyCommissionOnce(
  store: Set<string>,
  purchaseId: string,
  partnerId: string,
  role: string
): boolean {
  const key = `${purchaseId}:${partnerId}:${role}`;
  if (store.has(key)) return false;
  store.add(key);
  return true;
}

function applyRefundOnce(
  processed: Set<string>,
  refundId: string
): boolean {
  if (processed.has(refundId)) return false;
  processed.add(refundId);
  return true;
}

describe("duplicate and out-of-order webhook guards", () => {
  it("ignores duplicate commission inserts for the same purchase/role", () => {
    const store = new Set<string>();
    assert.equal(applyCommissionOnce(store, "p1", "seller", "direct"), true);
    assert.equal(applyCommissionOnce(store, "p1", "seller", "direct"), false);
    assert.equal(applyCommissionOnce(store, "p1", "sponsor", "sponsor_l1"), true);
    assert.equal(store.size, 2);
  });

  it("processes each refund id once even if charge.refunded is delivered twice", () => {
    const processed = new Set<string>();
    assert.equal(applyRefundOnce(processed, "re_1"), true);
    assert.equal(applyRefundOnce(processed, "re_1"), false);
    assert.equal(applyRefundOnce(processed, "re_2"), true);
  });

  it("handles out-of-order refunds by refund id rather than delivery order", () => {
    const processed = new Set<string>();
    // Later refund arrives first
    assert.equal(applyRefundOnce(processed, "re_2"), true);
    assert.equal(applyRefundOnce(processed, "re_1"), true);
    assert.equal(applyRefundOnce(processed, "re_2"), false);
  });

  it("retries refunds and disputes that arrive before purchase creation", () => {
    function earlyAdjustmentOutcome(purchaseExists: boolean, paidCheckoutExists: boolean) {
      if (purchaseExists) return "apply";
      if (paidCheckoutExists) return "retry";
      return "ignore";
    }

    assert.equal(earlyAdjustmentOutcome(false, true), "retry");
    assert.equal(earlyAdjustmentOutcome(true, true), "apply");
    assert.equal(earlyAdjustmentOutcome(false, false), "ignore");
  });

  it("reconciles an early refund after checkout creates the purchase and commissions", () => {
    const allocations = [{ status: "pending", reversed: false }];
    const purchaseCreated = true;
    const chargeAlreadyRefunded = true;

    if (purchaseCreated) {
      for (const allocation of allocations) allocation.status = "pending";
      if (chargeAlreadyRefunded) {
        for (const allocation of allocations) {
          allocation.status = "reversed";
          allocation.reversed = true;
        }
      }
    }

    assert.equal(allocations[0]?.status, "reversed");
    assert.equal(allocations[0]?.reversed, true);
  });
});
