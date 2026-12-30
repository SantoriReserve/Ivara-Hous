import { NextResponse } from "next/server";
import { writeAuditEvent } from "@/lib/partner/partner-audit";
import { authorizePartnerJob } from "@/lib/partner/partner-job-auth";
import { markDormantPartners } from "@/lib/partner/partner-jobs";
import { canManagePartners } from "@/lib/partner/partner-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Marks partners dormant after PARTNER_DORMANCY_DAYS without meaningful activity.
 * Only account_status/dormant_at change; commissions and eligibility flags are preserved.
 * Add `?dryRun=1` to preview without writing.
 */
async function run(request: Request) {
  const auth = await authorizePartnerJob(request, canManagePartners);
  if (!auth.ok) {
    return auth.response;
  }

  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";

  try {
    const result = await markDormantPartners({ dryRun });
    if (!dryRun) {
      await writeAuditEvent({
        actorEmail: auth.caller.via === "admin" ? auth.caller.email : "system:cron",
        action: "job.dormancy",
        entityType: "partner",
        metadata: {
          via: auth.caller.via,
          candidates: result.candidates,
          markedDormant: result.markedDormant,
        },
      });
    }
    return NextResponse.json({ ok: true, dryRun, ...result });
  } catch (error) {
    console.error("[partner/jobs/dormancy] failed:", error);
    return NextResponse.json({ ok: false, error: "Job failed" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
