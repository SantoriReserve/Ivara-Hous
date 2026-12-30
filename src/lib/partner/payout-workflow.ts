import { createHash } from "crypto";
import {
  approveEligibleCommissions,
  markCommissionsPayable,
} from "@/lib/partner/commission-service";
import { getPartnerMinPayoutCents } from "@/lib/partner/partner-config";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { getPayoutAdapter } from "@/lib/partner/payout-adapter";
import { isAcceptedRealPayoutProvider } from "@/lib/partner/partner-provider-acceptance";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type PayoutProviderOutcome = "initiated" | "paid" | "failed";

export function getPartnerPayoutScheduleDay(): number {
  const raw = Number(process.env.PARTNER_PAYOUT_SCHEDULE_DAY ?? "15");
  return Number.isFinite(raw) && raw >= 1 && raw <= 28 ? Math.floor(raw) : 15;
}

export function getNextPayoutDate(from: Date = new Date()): Date {
  const day = getPartnerPayoutScheduleDay();
  const next = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), day));
  if (from.getUTCDate() >= day) {
    next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

export function buildPayoutIdempotencyKey(input: {
  partnerId: string;
  allocationIds: string[];
  amountCents: number;
  currency: string;
  scheduleDate: string;
}): string {
  const allocations = [...input.allocationIds].sort().join(",");
  return createHash("sha256")
    .update(
      `${input.partnerId}|${allocations}|${input.amountCents}|${input.currency}|${input.scheduleDate}`
    )
    .digest("hex");
}

/** A submitted payout is never treated as paid. */
export function commissionStatusAfterProviderResult(
  outcome: PayoutProviderOutcome
): "payout_initiated" | "paid" | "payable" {
  if (outcome === "paid") return "paid";
  if (outcome === "initiated") return "payout_initiated";
  return "payable";
}

export function shouldMarkCommissionPaid(outcome: PayoutProviderOutcome): boolean {
  return outcome === "paid";
}

export function refundAfterPayoutRequiresClawback(status: string): boolean {
  return status === "paid" || status === "payout_initiated";
}

export type FinancialCycleResult = {
  approvedCount: number;
  payableCount: number;
  scheduledItemCount: number;
  initiatedCount: number;
  paidCount: number;
  failedCount: number;
  refusedReason: string | null;
  nextPayoutDate: string;
};

/**
 * Provider-independent financial cycle. Real money moves only when a written
 * accepted provider adapter is configured. Submission never marks commissions paid.
 */
export async function runPartnerFinancialCycle(
  options: { now?: Date } = {}
): Promise<FinancialCycleResult> {
  const now = options.now ?? new Date();
  const approved = await approveEligibleCommissions();
  const payable = await markCommissionsPayable();
  const adapter = getPayoutAdapter();
  const accepted = isAcceptedRealPayoutProvider() && adapter.capabilities.movesRealMoney;

  const result: FinancialCycleResult = {
    approvedCount: approved.approvedCount,
    payableCount: payable.payableCount,
    scheduledItemCount: 0,
    initiatedCount: 0,
    paidCount: 0,
    failedCount: 0,
    refusedReason: accepted ? null : "accepted_payout_provider_missing",
    nextPayoutDate: getNextPayoutDate(now).toISOString().slice(0, 10),
  };

  if (!accepted) {
    await writeAuditEvent({
      actorEmail: "system:financial-cycle",
      action: "payout.cycle_refused",
      entityType: "payout_batch",
      metadata: {
        reason: result.refusedReason,
        adapter: adapter.id,
        minPayoutCents: getPartnerMinPayoutCents(),
        nextPayoutDate: result.nextPayoutDate,
      },
    });
    return result;
  }

  // Real provider send is intentionally unimplemented until the accepted adapter exists.
  result.refusedReason = "accepted_provider_adapter_not_integrated";
  await writeAuditEvent({
    actorEmail: "system:financial-cycle",
    action: "payout.cycle_refused",
    entityType: "payout_batch",
    metadata: { reason: result.refusedReason, adapter: adapter.id },
  });
  return result;
}

export async function countOpenPartnerExceptions(): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from("partner_exceptions")
    .select("id", { count: "exact", head: true })
    .in("status", ["open", "in_review"]);
  if (error) {
    throw new Error(`Failed to count partner exceptions: ${error.message}`);
  }
  return count ?? 0;
}

export async function countUnreconciledPayoutItems(): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from("partner_payout_items")
    .select("id", { count: "exact", head: true })
    .eq("status", "initiated");
  if (error) {
    throw new Error(`Failed to count unreconciled payouts: ${error.message}`);
  }
  return count ?? 0;
}
