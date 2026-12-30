import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type HoldDisputeResult = {
  heldCount: number;
  clawbackRiskCount: number;
  exceptionsCreated: number;
};

const HOLDABLE_STATUSES = ["pending", "approved", "payable"] as const;
const PAID_STATUSES = ["payout_initiated", "paid"] as const;

/**
 * Freezes commissions on a purchase when a card dispute opens.
 *  - pending/approved/payable -> `disputed` (previous status remembered; staff release manually)
 *  - already paid/in-flight allocations are left alone and surface a clawback-risk exception
 * Idempotent: webhook replays find nothing left to hold and don't duplicate exceptions
 * (exceptions are keyed on kind + dispute id).
 */
export async function holdCommissionsForDispute(
  purchaseId: string,
  options: { disputeId: string; amountCents?: number | null; reason?: string | null }
): Promise<HoldDisputeResult> {
  const supabase = getSupabaseAdmin();
  const result: HoldDisputeResult = { heldCount: 0, clawbackRiskCount: 0, exceptionsCreated: 0 };

  const { data, error } = await supabase
    .from("partner_commission_allocations")
    .select("id, partner_id, status, metadata")
    .eq("purchase_id", purchaseId);
  if (error) {
    throw new Error(`Failed to load allocations for dispute: ${error.message}`);
  }

  const rows = data ?? [];
  const now = new Date().toISOString();
  const holdReason = `Stripe dispute ${options.disputeId}${options.reason ? ` (${options.reason})` : ""}`;

  for (const row of rows) {
    const status = row.status as string;
    const metadata = { ...((row.metadata ?? {}) as Record<string, unknown>) };

    if ((HOLDABLE_STATUSES as readonly string[]).includes(status)) {
      const { data: updated, error: updateError } = await supabase
        .from("partner_commission_allocations")
        .update({
          status: "disputed",
          hold_reason: holdReason.slice(0, 500),
          metadata: { ...metadata, statusBeforeDispute: status, disputeId: options.disputeId },
          updated_at: now,
        })
        .eq("id", row.id)
        .eq("status", status)
        .select("id");
      if (updateError) {
        throw new Error(`Failed to hold disputed commission: ${updateError.message}`);
      }
      if ((updated ?? []).length > 0) result.heldCount += 1;
    } else if ((PAID_STATUSES as readonly string[]).includes(status)) {
      result.clawbackRiskCount += 1;
    }
  }

  if (result.heldCount > 0 || result.clawbackRiskCount > 0) {
    const { data: existing, error: existingError } = await supabase
      .from("partner_exceptions")
      .select("id")
      .eq("kind", "commission_dispute")
      .eq("related_entity_id", options.disputeId)
      .limit(1);
    if (existingError) {
      throw new Error(`Failed to check dispute exceptions: ${existingError.message}`);
    }

    if (!(existing ?? []).length) {
      const partnerId = (rows[0]?.partner_id as string | undefined) ?? null;
      const { error: insertError } = await supabase.from("partner_exceptions").insert({
        kind: "commission_dispute",
        severity: result.clawbackRiskCount > 0 ? "high" : "medium",
        partner_id: partnerId,
        related_entity_type: "stripe_dispute",
        related_entity_id: options.disputeId,
        title: "Card dispute on a commissioned purchase",
        detail: `Purchase ${purchaseId}: ${result.heldCount} commission(s) held, ${result.clawbackRiskCount} already paid out (clawback risk). Dispute amount: ${options.amountCents ?? "unknown"} cents.`,
      });
      if (insertError) {
        throw new Error(`Failed to create dispute exception: ${insertError.message}`);
      }
      result.exceptionsCreated = 1;
    }

    await writeAuditEvent({
      actorEmail: "system:stripe-webhook",
      action: "commission.disputed_hold",
      entityType: "purchase",
      entityId: purchaseId,
      metadata: { disputeId: options.disputeId, ...result },
    });
  }

  return result;
}
