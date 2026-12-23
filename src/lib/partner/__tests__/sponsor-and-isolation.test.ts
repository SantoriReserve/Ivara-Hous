import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PartnerError } from "@/lib/partner/partner-repository";
import { DisabledPayoutAdapter, TestPayoutAdapter } from "@/lib/partner/payout-adapter";

/**
 * Pure cycle detection used by assertValidSponsorAssignment (inlined for unit coverage
 * without a database). Walks sponsorId → upline map.
 */
function wouldCreateSponsorCycle(
  partnerId: string,
  sponsorPartnerId: string,
  upline: Record<string, string | null>
): boolean {
  if (partnerId === sponsorPartnerId) return true;
  const visited = new Set<string>([sponsorPartnerId]);
  let cursor: string | null = sponsorPartnerId;
  for (let depth = 0; depth < 50 && cursor; depth += 1) {
    const next: string | null = upline[cursor] ?? null;
    if (!next) return false;
    if (next === partnerId || visited.has(next)) return true;
    visited.add(next);
    cursor = next;
  }
  return false;
}

describe("sponsor cycles and self-referral guards", () => {
  it("detects self-sponsorship", () => {
    assert.equal(wouldCreateSponsorCycle("A", "A", {}), true);
  });

  it("detects a circular sponsor chain A→B→C→A", () => {
    const upline = { B: "C", C: "A", A: "B" };
    assert.equal(wouldCreateSponsorCycle("A", "B", upline), true);
  });

  it("allows a valid two-level upline", () => {
    const upline = { L1: "L2", L2: null };
    assert.equal(wouldCreateSponsorCycle("SELLER", "L1", upline), false);
  });

  it("PartnerError codes cover self and circular sponsorship", () => {
    const self = new PartnerError("self_sponsorship", "no");
    const cycle = new PartnerError("circular_sponsor", "no");
    assert.equal(self.code, "self_sponsorship");
    assert.equal(cycle.code, "circular_sponsor");
  });
});

describe("failed payout behavior", () => {
  it("disabled adapter never marks payouts paid", async () => {
    const adapter = new DisabledPayoutAdapter();
    const result = await adapter.initiatePayout({
      payoutItemId: "pi_1",
      partnerId: "partner_1",
      amountCents: 5000,
      currency: "usd",
      idempotencyKey: "k1",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "payouts_disabled");
  });

  it("test adapter is synthetic and does not move real money", async () => {
    const adapter = new TestPayoutAdapter();
    assert.equal(adapter.capabilities.movesRealMoney, false);
    const a = await adapter.initiatePayout({
      payoutItemId: "pi_1",
      partnerId: "partner_1",
      amountCents: 5000,
      currency: "usd",
      idempotencyKey: "same-key",
    });
    const b = await adapter.initiatePayout({
      payoutItemId: "pi_1",
      partnerId: "partner_1",
      amountCents: 5000,
      currency: "usd",
      idempotencyKey: "same-key",
    });
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    if (a.ok && b.ok) {
      assert.equal(a.synthetic, true);
      assert.equal(a.providerRef, b.providerRef);
    }
  });
});

describe("permission isolation expectations", () => {
  it("partner route prefixes stay separate from customer dashboard", async () => {
    const { ROUTES } = await import("@/lib/constants");
    assert.equal(ROUTES.dashboard, "/dashboard");
    assert.equal(ROUTES.partnersDashboard, "/partners/dashboard");
    assert.notEqual(ROUTES.dashboard, ROUTES.partnersDashboard);
    assert.ok(ROUTES.partnersDashboard.startsWith("/partners/"));
    assert.ok(!ROUTES.partnersOffers.startsWith("/dashboard/"));
  });
});
