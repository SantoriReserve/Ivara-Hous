import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { getPartnerDormancyDays } from "@/lib/partner/partner-config";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type DormancyJobResult = {
  dormancyDays: number;
  cutoff: string;
  candidates: number;
  markedDormant: number;
};

const DORMANCY_ELIGIBLE_STATUSES = ["registered", "onboarding", "qualified", "payout_ready"];

/**
 * Marks partners dormant after `getPartnerDormancyDays()` without meaningful activity
 * (last_meaningful_activity_at, falling back to created_at). Logins do not count as activity.
 *
 * Safe + idempotent:
 *  - Only `account_status`/`dormant_at` change. sales_eligible, payout_eligible, commission
 *    allocations, and ledger entries are never touched, so earned commissions are preserved.
 *  - The update repeats the staleness filter and status guard, so a partner who records
 *    activity mid-run (or is already dormant/restricted/closed) is skipped.
 *  - recordMeaningfulActivity() revives dormant partners automatically.
 */
export async function markDormantPartners(
  options: { now?: Date; limit?: number; dryRun?: boolean } = {}
): Promise<DormancyJobResult> {
  const dormancyDays = getPartnerDormancyDays();
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - dormancyDays * 86_400_000).toISOString();
  const limit = Math.min(Math.max(options.limit ?? 500, 1), 1000);
  const supabase = getSupabaseAdmin();

  const stale = `last_meaningful_activity_at.lt.${cutoff},and(last_meaningful_activity_at.is.null,created_at.lt.${cutoff})`;

  const { data, error } = await supabase
    .from("partners")
    .select("id")
    .in("account_status", DORMANCY_ELIGIBLE_STATUSES)
    .or(stale)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) {
    throw new Error(`Failed to load dormancy candidates: ${error.message}`);
  }

  const ids = (data ?? []).map((row) => row.id as string);
  const result: DormancyJobResult = {
    dormancyDays,
    cutoff,
    candidates: ids.length,
    markedDormant: 0,
  };

  if (ids.length === 0 || options.dryRun) {
    return result;
  }

  const stamp = now.toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("partners")
    .update({ account_status: "dormant", dormant_at: stamp, updated_at: stamp })
    .in("id", ids)
    .in("account_status", DORMANCY_ELIGIBLE_STATUSES)
    .or(stale)
    .select("id");

  if (updateError) {
    throw new Error(`Failed to mark partners dormant: ${updateError.message}`);
  }

  const updatedIds = (updated ?? []).map((row) => row.id as string);
  result.markedDormant = updatedIds.length;

  if (updatedIds.length > 0) {
    await writeAuditEvent({
      actorEmail: "system:dormancy-job",
      action: "partner.dormancy_marked",
      entityType: "partner",
      metadata: {
        count: updatedIds.length,
        dormancyDays,
        cutoff,
        partnerIds: updatedIds.slice(0, 100),
        commissionsPreserved: true,
      },
    });
  }

  return result;
}
