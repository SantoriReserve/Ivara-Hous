import { NextResponse } from "next/server";
import { approveEligibleCommissions, markCommissionsPayable } from "@/lib/partner/commission-service";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { authorizePartnerJob } from "@/lib/partner/partner-job-auth";
import { canManageFinance } from "@/lib/partner/partner-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Approves pending commissions that passed the refund-hold window.
 * Idempotent: only `pending` rows on completed purchases for non-restricted partners move to
 * `approved`, via a status-guarded update, so concurrent or repeated runs are harmless.
 * Held / disputed / reversed rows are never approved here.
 */
async function run(request: Request) {
  const auth = await authorizePartnerJob(request, canManageFinance);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const result = await approveEligibleCommissions();
    const payable = await markCommissionsPayable();
    await writeAuditEvent({
      actorEmail: auth.caller.via === "admin" ? auth.caller.email : "system:cron",
      action: "job.approve_commissions",
      entityType: "commission_allocation",
      metadata: {
        via: auth.caller.via,
        approvedCount: result.approvedCount,
        payableCount: payable.payableCount,
      },
    });
    return NextResponse.json({ ok: true, ...result, payableCount: payable.payableCount });
  } catch (error) {
    console.error("[partner/jobs/approve-commissions] failed:", error);
    return NextResponse.json({ ok: false, error: "Job failed" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
