import type { CommissionRole, PartnerCompensationPlan } from "@/lib/partner/partner-types";

export type CommissionShare = {
  role: CommissionRole;
  bps: number;
  amountCents: number;
};

/**
 * Deterministic commission split in integer cents.
 * Floor each share; remainder stays with Ivara (never compresses upward).
 */
export function calculateDigitalCommissionShares(params: {
  baseAmountCents: number;
  plan: Pick<
    PartnerCompensationPlan,
    "directBps" | "sponsorL1Bps" | "sponsorL2Bps" | "maxAllocationBps"
  >;
  hasDirectPartner: boolean;
  hasSponsorL1: boolean;
  hasSponsorL2: boolean;
}): {
  shares: CommissionShare[];
  allocatedCents: number;
  companyRetainedCents: number;
} {
  const base = Math.max(0, Math.floor(params.baseAmountCents));
  const shares: CommissionShare[] = [];

  // No sponsor commission without an eligible direct partner sale.
  if (!params.hasDirectPartner) {
    return { shares: [], allocatedCents: 0, companyRetainedCents: base };
  }

  if (params.plan.directBps > 0) {
    shares.push({
      role: "direct",
      bps: params.plan.directBps,
      amountCents: Math.floor((base * params.plan.directBps) / 10000),
    });
  }

  if (params.hasSponsorL1 && params.plan.sponsorL1Bps > 0) {
    shares.push({
      role: "sponsor_l1",
      bps: params.plan.sponsorL1Bps,
      amountCents: Math.floor((base * params.plan.sponsorL1Bps) / 10000),
    });
  }

  if (params.hasSponsorL2 && params.plan.sponsorL2Bps > 0) {
    shares.push({
      role: "sponsor_l2",
      bps: params.plan.sponsorL2Bps,
      amountCents: Math.floor((base * params.plan.sponsorL2Bps) / 10000),
    });
  }

  let allocatedCents = shares.reduce((sum, share) => sum + share.amountCents, 0);
  const maxAllocation = Math.floor((base * params.plan.maxAllocationBps) / 10000);
  if (allocatedCents > maxAllocation) {
    // Cap without redistributing — reduce from L2 then L1 then direct.
    let overflow = allocatedCents - maxAllocation;
    for (const role of ["sponsor_l2", "sponsor_l1", "direct"] as CommissionRole[]) {
      const share = shares.find((row) => row.role === role);
      if (!share || overflow <= 0) continue;
      const cut = Math.min(share.amountCents, overflow);
      share.amountCents -= cut;
      overflow -= cut;
    }
    allocatedCents = shares.reduce((sum, share) => sum + share.amountCents, 0);
  }

  return {
    shares: shares.filter((share) => share.amountCents > 0),
    allocatedCents,
    companyRetainedCents: base - allocatedCents,
  };
}

/** Proposed digital schedule. Not an active public earning offer until separately approved. */
export const PROPOSED_DIGITAL_PLAN = {
  directBps: 3000,
  sponsorL1Bps: 500,
  sponsorL2Bps: 200,
  maxAllocationBps: 3700,
} as const;

/** Worked example for $150 sale under the proposed 30/5/2 schedule. */
export function digitalCdsWorkedExample() {
  const plan = PROPOSED_DIGITAL_PLAN;
  return calculateDigitalCommissionShares({
    baseAmountCents: 15000,
    plan,
    hasDirectPartner: true,
    hasSponsorL1: true,
    hasSponsorL2: true,
  });
}
