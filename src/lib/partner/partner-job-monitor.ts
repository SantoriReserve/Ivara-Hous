import { notifyOwnerPartnerFinanceAlert } from "@/lib/email/owner-notifications";
import {
  countOpenPartnerExceptions,
  countUnreconciledPayoutItems,
} from "@/lib/partner/payout-workflow";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const FINANCIAL_JOB = "job.financial_cycle";
const MISSED_SCHEDULE_HOURS = 36;
const EXCEPTION_BACKLOG_ALERT = 10;

export type PartnerFinanceMonitorResult = {
  lastSuccessAt: string | null;
  missedSchedule: boolean;
  unreconciledPayouts: number;
  openExceptions: number;
  alerts: string[];
};

export async function recordFinancialJobResult(input: {
  ok: boolean;
  metadata: Record<string, unknown>;
}): Promise<void> {
  await getSupabaseAdmin().from("partner_audit_events").insert({
    actor_email: "system:financial-cycle",
    action: input.ok ? `${FINANCIAL_JOB}.succeeded` : `${FINANCIAL_JOB}.failed`,
    entity_type: "partner_job",
    metadata: input.metadata,
  });
}

export async function monitorPartnerFinanceJobs(
  options: { now?: Date; sendAlerts?: boolean } = {}
): Promise<PartnerFinanceMonitorResult> {
  const now = options.now ?? new Date();
  const { data, error } = await getSupabaseAdmin()
    .from("partner_audit_events")
    .select("created_at")
    .eq("action", `${FINANCIAL_JOB}.succeeded`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load financial job history: ${error.message}`);
  }

  const lastSuccessAt = (data?.created_at as string | undefined) ?? null;
  const missedSchedule =
    !lastSuccessAt ||
    now.getTime() - Date.parse(lastSuccessAt) > MISSED_SCHEDULE_HOURS * 60 * 60 * 1000;

  const [unreconciledPayouts, openExceptions] = await Promise.all([
    countUnreconciledPayoutItems(),
    countOpenPartnerExceptions(),
  ]);

  const alerts: string[] = [];
  if (missedSchedule) {
    alerts.push("The partner financial cycle has not succeeded in the last 36 hours.");
  }
  if (unreconciledPayouts > 0) {
    alerts.push(`${unreconciledPayouts} payout item(s) are still initiated and unreconciled.`);
  }
  if (openExceptions >= EXCEPTION_BACKLOG_ALERT) {
    alerts.push(`${openExceptions} partner exceptions are open or in review.`);
  }

  if (options.sendAlerts !== false) {
    for (const alert of alerts) {
      await notifyOwnerPartnerFinanceAlert({
        eventId: `${now.toISOString().slice(0, 10)}:${alert}`,
        summary: alert,
      });
    }
  }

  return { lastSuccessAt, missedSchedule, unreconciledPayouts, openExceptions, alerts };
}
