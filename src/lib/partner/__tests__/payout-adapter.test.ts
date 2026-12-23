import assert from "node:assert/strict";
import { describe, it, beforeEach, afterEach } from "node:test";
import { getPayoutAdapter } from "@/lib/partner/payout-adapter";

describe("getPayoutAdapter", () => {
  const keys = ["PARTNER_PAYOUTS_ENABLED", "PARTNER_PAYOUT_PROVIDER"] as const;
  const previous: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of keys) {
      previous[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it("returns a disabled adapter when payouts are off", async () => {
    const adapter = getPayoutAdapter();
    assert.equal(adapter.capabilities.movesRealMoney, false);
    assert.equal(adapter.id, "disabled");
    const result = await adapter.initiatePayout({
      payoutItemId: "item-1",
      partnerId: "p1",
      amountCents: 5000,
      currency: "usd",
      idempotencyKey: "test-1",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "payouts_disabled");
  });
});
