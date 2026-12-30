import { normalizeEmail } from "@/lib/auth/normalize-email";
import type { PurchaseRecord } from "@/lib/purchase-schema";
import { snapshotAttributionOnPurchase } from "@/lib/partner/attribution";
import { calculateDigitalCommissionShares } from "@/lib/partner/commission-engine";
import { LEDGER_ACCOUNT_CODES, postBalancedEntries } from "@/lib/partner/ledger";
import {
  isPartnerCommissionAccrualEnvironmentAllowed,
  isPartnerDigitalCommissionsEnabled,
  isPartnerSponsorCommissionsEnabled,
} from "@/lib/partner/partner-config";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import {
  mapPartnerCommissionAllocationRow,
  type PartnerCommissionAllocationRow,
} from "@/lib/partner/partner-schema";
import {
  getActiveCompensationPlan,
  getCompensationPlanById,
  getOfferBySlug,
  getPartnerById,
  recordMeaningfulActivity,
} from "@/lib/partner/partner-repository";
import type {
  CommissionRole,
  PartnerCommissionAllocation,
  PartnerCompensationPlan,
  PartnerRecord,
} from "@/lib/partner/partner-types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const DEFAULT_COMMISSION_HOLD_DAYS = 30;
const BATCH_SIZE = 100;

export type CommissionCheckoutMetadata = {
  attributionVisitorKey?: string | null;
  partnerReferralCode?: string | null;
  partnerAttributedCheckout?: string | null;
  partnerStripeMode?: string | null;
};

export type ProcessCommissionOptions = {
  /** Stripe session metadata (or equivalent) carrying checkout attribution hints. */
  metadata?: CommissionCheckoutMetadata | Record<string, string> | null;
  /** Commissionable base in cents (collected amount after discounts, excluding tax). */
  baseAmountCents?: number;
};

export type ProcessCommissionResult =
  | { status: "skipped"; reason: string }
  | {
      status: "processed";
      allocations: PartnerCommissionAllocation[];
      createdCount: number;
      companyRetainedCents: number;
    };

export function getCommissionHoldDays(): number {
  const raw = Number(process.env.PARTNER_COMMISSION_HOLD_DAYS ?? DEFAULT_COMMISSION_HOLD_DAYS);
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : DEFAULT_COMMISSION_HOLD_DAYS;
}

function isCommissionablePartner(partner: PartnerRecord): boolean {
  return (
    partner.salesEligible &&
    partner.accountStatus !== "restricted" &&
    partner.accountStatus !== "closed"
  );
}

function isBuyer(partner: PartnerRecord, purchase: PurchaseRecord): boolean {
  return (
    (purchase.userId !== null && partner.userId === purchase.userId) ||
    normalizeEmail(partner.email) === normalizeEmail(purchase.customerEmail)
  );
}

function chunk<T>(items: T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function loadAllocationRows(purchaseId: string): Promise<PartnerCommissionAllocationRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("*")
    .eq("purchase_id", purchaseId);

  if (error) {
    throw new Error(`Failed to load commission allocations: ${error.message}`);
  }

  return (data ?? []) as PartnerCommissionAllocationRow[];
}

async function postAccrualLedger(row: PartnerCommissionAllocationRow): Promise<void> {
  if (row.ledger_entry_group_id || row.amount_cents <= 0) {
    return;
  }

  const description = `Commission accrual (${row.role})`;
  const result = await postBalancedEntries({
    idempotencyKey: `commission-accrual:${row.purchase_id}:${row.partner_id}:${row.role}`,
    entries: [
      {
        accountCode: LEDGER_ACCOUNT_CODES.commissionExpense,
        partnerId: null,
        direction: "debit",
        amountCents: row.amount_cents,
        currency: row.currency,
        entryType: "commission_accrual",
        purchaseId: row.purchase_id,
        compensationPlanId: row.compensation_plan_id,
        compensationPlanVersion: row.compensation_plan_version,
        description,
        metadata: { allocationId: row.id, role: row.role, partnerId: row.partner_id },
      },
      {
        accountCode: LEDGER_ACCOUNT_CODES.commissionsPayable,
        partnerId: row.partner_id,
        direction: "credit",
        amountCents: row.amount_cents,
        currency: row.currency,
        entryType: "commission_accrual",
        purchaseId: row.purchase_id,
        compensationPlanId: row.compensation_plan_id,
        compensationPlanVersion: row.compensation_plan_version,
        description,
        metadata: { allocationId: row.id, role: row.role },
      },
    ],
  });

  const { error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .update({ ledger_entry_group_id: result.entryGroupId, updated_at: new Date().toISOString() })
    .eq("id", row.id);

  if (error) {
    throw new Error(`Failed to link ledger group to allocation: ${error.message}`);
  }
}

async function resolvePurchaseAttribution(
  purchase: PurchaseRecord,
  options: ProcessCommissionOptions
): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const readPartnerId = async () => {
    const { data, error } = await supabase
      .from("purchases")
      .select("attributed_partner_id")
      .eq("id", purchase.id)
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to load purchase attribution: ${error.message}`);
    }
    return (data?.attributed_partner_id as string | null | undefined) ?? null;
  };

  const existing = await readPartnerId();
  if (existing) {
    return existing;
  }

  const metadata = (options.metadata ?? {}) as CommissionCheckoutMetadata;
  const snapshot = await snapshotAttributionOnPurchase({
    purchaseId: purchase.id,
    customerEmail: purchase.customerEmail,
    customerUserId: purchase.userId,
    visitorKey: metadata.attributionVisitorKey,
    offerSlug: purchase.productSlug,
    purchasedAt: purchase.purchasedAt,
    claimedReferralCode: metadata.partnerReferralCode,
  });

  return snapshot?.partnerId ?? readPartnerId();
}

async function resolveCommissionPlan(
  planId: string | null
): Promise<PartnerCompensationPlan | null> {
  const plan = planId ? await getCompensationPlanById(planId) : await getActiveCompensationPlan();
  return plan && plan.status !== "draft" ? plan : null;
}

/**
 * Creates pending allocations and accrual ledger entries for a completed digital purchase.
 * Idempotent: UNIQUE(purchase_id, partner_id, role) plus ledger idempotency keys.
 * Unfilled or ineligible sponsor levels stay with the company (no compression).
 */
export async function processDigitalProductCommission(
  purchase: PurchaseRecord,
  options: ProcessCommissionOptions = {}
): Promise<ProcessCommissionResult> {
  if (!isPartnerDigitalCommissionsEnabled()) {
    return { status: "skipped", reason: "commissions_disabled" };
  }
  if (purchase.status !== "completed") {
    return { status: "skipped", reason: "purchase_not_completed" };
  }

  // Hard stop: default-true digital/sponsor flags must never create real-money liabilities
  // on live Stripe keys while PARTNER_ATTRIBUTED_LIVE_PAYMENTS_ENABLED remains false.
  // Accrual is allowed only in Stripe test mode, or live mode with that explicit approval.
  const accrualEnv = isPartnerCommissionAccrualEnvironmentAllowed();
  if (!accrualEnv.allowed) {
    return { status: "skipped", reason: accrualEnv.reason ?? "commission_accrual_environment_blocked" };
  }
  if (accrualEnv.stripeMode === "live") {
    const { isLiveFinancialActivationOpen } = await import("@/lib/partner/partner-eligibility");
    if (!isLiveFinancialActivationOpen()) {
      return { status: "skipped", reason: "live_earning_activation_blocked" };
    }
  }

  const offer = await getOfferBySlug(purchase.productSlug, { includeInactive: true });
  if (!offer || offer.kind !== "digital_product" || !offer.commissionsEnabled) {
    return { status: "skipped", reason: "offer_not_commissionable" };
  }

  const plan = await resolveCommissionPlan(offer.compensationPlanId);
  if (!plan) {
    return { status: "skipped", reason: "no_compensation_plan" };
  }

  const baseAmountCents = Math.floor(options.baseAmountCents ?? purchase.amountCents);
  if (!Number.isSafeInteger(baseAmountCents) || baseAmountCents <= 0) {
    return { status: "skipped", reason: "no_commissionable_amount" };
  }

  const directPartnerId = await resolvePurchaseAttribution(purchase, options);
  if (!directPartnerId) {
    return { status: "skipped", reason: "no_attribution" };
  }

  const direct = await getPartnerById(directPartnerId);
  const skipChain = async (reason: string): Promise<ProcessCommissionResult> => {
    await writeAuditEvent({
      action: "commission.skipped",
      entityType: "purchase",
      entityId: purchase.id,
      metadata: { reason, directPartnerId },
    });
    return { status: "skipped", reason };
  };

  if (!direct || !isCommissionablePartner(direct)) {
    return skipChain("direct_partner_ineligible");
  }
  if (plan.excludeSelfPurchases && isBuyer(direct, purchase)) {
    return skipChain("self_purchase_excluded");
  }

  const seen = new Set<string>([direct.id]);
  const resolveSponsor = async (sponsorId: string | null): Promise<PartnerRecord | null> => {
    if (!sponsorId || seen.has(sponsorId)) {
      return null;
    }
    seen.add(sponsorId);
    return getPartnerById(sponsorId);
  };

  const sponsorsEnabled = isPartnerSponsorCommissionsEnabled();
  const sponsorL1Raw = sponsorsEnabled
    ? await resolveSponsor(direct.sponsorPartnerId)
    : null;
  const sponsorL2Raw =
    sponsorsEnabled && sponsorL1Raw
      ? await resolveSponsor(sponsorL1Raw.sponsorPartnerId)
      : null;

  const usable = (partner: PartnerRecord | null): PartnerRecord | null => {
    if (!partner || !isCommissionablePartner(partner)) return null;
    if (plan.excludeSelfPurchases && isBuyer(partner, purchase)) return null;
    return partner;
  };
  const sponsorL1 = usable(sponsorL1Raw);
  const sponsorL2 = usable(sponsorL2Raw);

  const { shares, companyRetainedCents } = calculateDigitalCommissionShares({
    baseAmountCents,
    plan,
    hasDirectPartner: true,
    hasSponsorL1: sponsorL1 !== null,
    hasSponsorL2: sponsorL2 !== null,
  });

  const partnerByRole: Record<CommissionRole, PartnerRecord | null> = {
    direct,
    sponsor_l1: sponsorL1,
    sponsor_l2: sponsorL2,
  };

  const now = new Date().toISOString();
  const rows = shares.flatMap((share) => {
    const partner = partnerByRole[share.role];
    if (!partner) return [];
    return [
      {
        purchase_id: purchase.id,
        partner_id: partner.id,
        role: share.role,
        amount_cents: share.amountCents,
        currency: purchase.currency,
        bps: share.bps,
        base_amount_cents: baseAmountCents,
        status: "pending",
        compensation_plan_id: plan.id,
        compensation_plan_version: plan.version,
        metadata: {
          originalAmountCents: share.amountCents,
          companyRetainedCents,
          isTestAccount: partner.isTestAccount,
        },
        updated_at: now,
      },
    ];
  });

  let createdCount = 0;
  if (rows.length > 0) {
    const { data: inserted, error } = await getSupabaseAdmin()
      .from("partner_commission_allocations")
      .upsert(rows, { onConflict: "purchase_id,partner_id,role", ignoreDuplicates: true })
      .select("id");

    if (error) {
      throw new Error(`Failed to create commission allocations: ${error.message}`);
    }
    createdCount = (inserted ?? []).length;
  }

  const allocationRows = await loadAllocationRows(purchase.id);
  for (const row of allocationRows) {
    try {
      await postAccrualLedger(row);
    } catch (error) {
      console.error("[commission-service] Ledger posting failed:", row.id, error);
    }
  }

  if (createdCount > 0) {
    await writeAuditEvent({
      action: "commission.allocated",
      entityType: "purchase",
      entityId: purchase.id,
      metadata: {
        planId: plan.id,
        planVersion: plan.version,
        baseAmountCents,
        companyRetainedCents,
        roles: shares.map((share) => ({ role: share.role, amountCents: share.amountCents })),
      },
    });

    try {
      await recordMeaningfulActivity(direct.id);
    } catch (error) {
      console.error("[commission-service] Activity update failed:", error);
    }
  }

  return {
    status: "processed",
    allocations: allocationRows.map(mapPartnerCommissionAllocationRow),
    createdCount,
    companyRetainedCents,
  };
}

/** Re-posts accrual ledger entries for allocations that never received them. */
export async function repairMissingLedgerEntries(limit = 100): Promise<{ repaired: number }> {
  const { data, error } = await getSupabaseAdmin()
    .from("partner_commission_allocations")
    .select("*")
    .is("ledger_entry_group_id", null)
    .gt("amount_cents", 0)
    .in("status", ["pending", "approved", "payable", "held", "disputed"])
    .limit(limit);

  if (error) {
    throw new Error(`Failed to load unposted allocations: ${error.message}`);
  }

  let repaired = 0;
  for (const row of (data ?? []) as PartnerCommissionAllocationRow[]) {
    try {
      await postAccrualLedger(row);
      repaired += 1;
    } catch (repairError) {
      console.error("[commission-service] Ledger repair failed:", row.id, repairError);
    }
  }

  return { repaired };
}

export type ReverseCommissionsResult = {
  reversedAllocationCount: number;
  totalReversedCents: number;
  clawbackCents: number;
};

/**
 * Proportionally reverses commissions for a (partial) refund.
 * Pass the Stripe refund id for replay safety; without it, replays compound.
 * Allocations already paid out keep their status and open a clawback exception.
 */
export async function reverseCommissionsForRefund(
  purchaseId: string,
  refundAmountCents: number,
  options: { refundId?: string | null } = {}
): Promise<ReverseCommissionsResult> {
  const result: ReverseCommissionsResult = {
    reversedAllocationCount: 0,
    totalReversedCents: 0,
    clawbackCents: 0,
  };

  const refund = Math.floor(refundAmountCents);
  if (!Number.isSafeInteger(refund) || refund <= 0) {
    return result;
  }

  const supabase = getSupabaseAdmin();
  const { data: purchase, error: purchaseError } = await supabase
    .from("purchases")
    .select("amount_cents")
    .eq("id", purchaseId)
    .maybeSingle();

  if (purchaseError) {
    throw new Error(`Failed to load purchase for refund: ${purchaseError.message}`);
  }
  const purchaseAmount = Number(purchase?.amount_cents ?? 0);
  if (purchaseAmount <= 0) {
    return result;
  }

  const rows = await loadAllocationRows(purchaseId);
  for (const row of rows) {
    const metadata = { ...(row.metadata ?? {}) } as Record<string, unknown>;
    const processedRefundIds = (metadata.processedRefundIds as string[] | undefined) ?? [];
    if (options.refundId && processedRefundIds.includes(options.refundId)) {
      continue;
    }

    const original = Number(metadata.originalAmountCents ?? row.amount_cents);
    const previousRefunded = Number(metadata.refundedPurchaseCents ?? 0);
    const previousReversed = Number(metadata.reversedCents ?? 0);
    const refundedTotal = Math.min(purchaseAmount, previousRefunded + refund);
    const targetReversed =
      refundedTotal >= purchaseAmount
        ? original
        : Math.floor((original * refundedTotal) / purchaseAmount);
    const delta = targetReversed - previousReversed;

    const nextMetadata: Record<string, unknown> = {
      ...metadata,
      originalAmountCents: original,
      refundedPurchaseCents: refundedTotal,
      reversedCents: targetReversed,
      processedRefundIds: options.refundId ? [...processedRefundIds, options.refundId] : processedRefundIds,
    };
    const now = new Date().toISOString();

    if (delta > 0) {
      await postBalancedEntries({
        idempotencyKey: `commission-reversal:${row.id}:${options.refundId ?? `cum-${refundedTotal}`}`,
        entries: [
          {
            accountCode: LEDGER_ACCOUNT_CODES.commissionsPayable,
            partnerId: row.partner_id,
            direction: "debit",
            amountCents: delta,
            currency: row.currency,
            entryType: "commission_reversal",
            purchaseId,
            compensationPlanId: row.compensation_plan_id,
            compensationPlanVersion: row.compensation_plan_version,
            description: `Commission reversal (${row.role})`,
            metadata: { allocationId: row.id, refundId: options.refundId ?? null },
          },
          {
            accountCode: LEDGER_ACCOUNT_CODES.commissionExpense,
            partnerId: null,
            direction: "credit",
            amountCents: delta,
            currency: row.currency,
            entryType: "commission_reversal",
            purchaseId,
            compensationPlanId: row.compensation_plan_id,
            compensationPlanVersion: row.compensation_plan_version,
            description: `Commission reversal (${row.role})`,
            metadata: { allocationId: row.id, refundId: options.refundId ?? null },
          },
        ],
      });
    }

    const alreadyPaidOut = row.status === "paid" || row.status === "payout_initiated";
    const patch: Record<string, unknown> = { updated_at: now };

    if (alreadyPaidOut) {
      if (delta > 0) {
        nextMetadata.clawbackCents = Number(metadata.clawbackCents ?? 0) + delta;
        result.clawbackCents += delta;
        await supabase.from("partner_exceptions").insert({
          kind: "commission_clawback_required",
          severity: "high",
          partner_id: row.partner_id,
          related_entity_type: "commission_allocation",
          related_entity_id: row.id,
          title: "Refund after commission payout",
          detail: `Refund requires clawback of ${delta} ${row.currency} cents on purchase ${purchaseId}.`,
        });
      }
    } else {
      const remaining = original - targetReversed;
      patch.amount_cents = remaining;
      if (remaining === 0) {
        patch.status = "reversed";
        patch.reversed_at = now;
      }
    }

    patch.metadata = nextMetadata;
    const { error } = await supabase
      .from("partner_commission_allocations")
      .update(patch)
      .eq("id", row.id);

    if (error) {
      throw new Error(`Failed to update reversed allocation: ${error.message}`);
    }

    if (delta > 0) {
      result.reversedAllocationCount += 1;
      result.totalReversedCents += delta;
    }
  }

  if (result.reversedAllocationCount > 0) {
    await writeAuditEvent({
      action: "commission.reversed",
      entityType: "purchase",
      entityId: purchaseId,
      metadata: { ...result, refundAmountCents: refund, refundId: options.refundId ?? null },
    });
  }

  return result;
}

/** Moves pending commissions past the hold window to approved (completed purchases only). */
export async function approveEligibleCommissions(
  options: { holdDays?: number; limit?: number } = {}
): Promise<{ approvedCount: number }> {
  const holdDays = options.holdDays ?? getCommissionHoldDays();
  const cutoff = new Date(Date.now() - holdDays * 86_400_000).toISOString();
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase
    .from("partner_commission_allocations")
    .select("id, purchase_id, partner_id")
    .eq("status", "pending")
    .lte("created_at", cutoff)
    .limit(options.limit ?? 500);

  if (error) {
    throw new Error(`Failed to load pending commissions: ${error.message}`);
  }

  const candidates = data ?? [];
  if (candidates.length === 0) {
    return { approvedCount: 0 };
  }

  const completedPurchaseIds = new Set<string>();
  for (const ids of chunk([...new Set(candidates.map((row) => row.purchase_id as string))])) {
    const { data: purchases, error: purchaseError } = await supabase
      .from("purchases")
      .select("id")
      .in("id", ids)
      .eq("status", "completed");
    if (purchaseError) {
      throw new Error(`Failed to load purchases: ${purchaseError.message}`);
    }
    (purchases ?? []).forEach((purchase) => completedPurchaseIds.add(purchase.id as string));
  }

  const blockedPartnerIds = new Set<string>();
  for (const ids of chunk([...new Set(candidates.map((row) => row.partner_id as string))])) {
    const { data: partners, error: partnerError } = await supabase
      .from("partners")
      .select("id")
      .in("id", ids)
      .in("account_status", ["restricted", "closed"]);
    if (partnerError) {
      throw new Error(`Failed to load partners: ${partnerError.message}`);
    }
    (partners ?? []).forEach((partner) => blockedPartnerIds.add(partner.id as string));
  }

  const approvable = candidates
    .filter(
      (row) =>
        completedPurchaseIds.has(row.purchase_id as string) &&
        !blockedPartnerIds.has(row.partner_id as string)
    )
    .map((row) => row.id as string);

  const now = new Date().toISOString();
  let approvedCount = 0;
  for (const ids of chunk(approvable)) {
    const { data: updated, error: updateError } = await supabase
      .from("partner_commission_allocations")
      .update({ status: "approved", approved_at: now, updated_at: now })
      .in("id", ids)
      .eq("status", "pending")
      .select("id");
    if (updateError) {
      throw new Error(`Failed to approve commissions: ${updateError.message}`);
    }
    approvedCount += (updated ?? []).length;
  }

  if (approvedCount > 0) {
    await writeAuditEvent({
      action: "commission.approved_batch",
      entityType: "commission_allocation",
      metadata: { approvedCount, holdDays },
    });
  }

  return { approvedCount };
}

/** Marks approved commissions payable for partners who are payout eligible and verified. */
export async function markCommissionsPayable(
  options: { limit?: number } = {}
): Promise<{ payableCount: number }> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase
    .from("partner_commission_allocations")
    .select("id, partner_id")
    .eq("status", "approved")
    .limit(options.limit ?? 500);

  if (error) {
    throw new Error(`Failed to load approved commissions: ${error.message}`);
  }

  const candidates = data ?? [];
  if (candidates.length === 0) {
    return { payableCount: 0 };
  }

  const eligiblePartnerIds = new Set<string>();
  for (const ids of chunk([...new Set(candidates.map((row) => row.partner_id as string))])) {
    const { data: partners, error: partnerError } = await supabase
      .from("partners")
      .select("id")
      .in("id", ids)
      .eq("payout_eligible", true)
      .eq("payout_verification_status", "verified")
      .not("account_status", "in", "(restricted,closed)");
    if (partnerError) {
      throw new Error(`Failed to load partners: ${partnerError.message}`);
    }
    (partners ?? []).forEach((partner) => eligiblePartnerIds.add(partner.id as string));
  }

  const payable = candidates
    .filter((row) => eligiblePartnerIds.has(row.partner_id as string))
    .map((row) => row.id as string);

  const now = new Date().toISOString();
  let payableCount = 0;
  for (const ids of chunk(payable)) {
    const { data: updated, error: updateError } = await supabase
      .from("partner_commission_allocations")
      .update({ status: "payable", payable_at: now, updated_at: now })
      .in("id", ids)
      .eq("status", "approved")
      .select("id");
    if (updateError) {
      throw new Error(`Failed to mark commissions payable: ${updateError.message}`);
    }
    payableCount += (updated ?? []).length;
  }

  if (payableCount > 0) {
    await writeAuditEvent({
      action: "commission.payable_batch",
      entityType: "commission_allocation",
      metadata: { payableCount },
    });
  }

  return { payableCount };
}

export const markPayable = markCommissionsPayable;
