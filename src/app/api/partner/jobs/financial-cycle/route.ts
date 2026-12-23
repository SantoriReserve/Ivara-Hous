import { NextResponse } from "next/server";
import { authorizePartnerJob } from "@/lib/partner/partner-job-auth";
import { monitorPartnerFinanceJobs, recordFinancialJobResult } from "@/lib/partner/partner-job-monitor";
import { canManageFinance } from "@/lib/partner/partner-roles";
import { runPartnerFinancialCycle } from "@/lib/partner/payout-workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Durable daily financial cycle: approve after hold, mark payable when eligible,
 * refuse real payouts until an accepted provider is integrated, then monitor.
 */
async function run(request: Request) {
  const auth = await authorizePartnerJob(request, canManageFinance);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const cycle = await runPartnerFinancialCycle();
    await recordFinancialJobResult({
      ok: true,
      metadata: { via: auth.caller.via, ...cycle },
    });
    const monitor = await monitorPartnerFinanceJobs({ sendAlerts: true });
    return NextResponse.json({ ok: true, cycle, monitor });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job failed";
    console.error("[partner/jobs/financial-cycle] failed:", error);
    await recordFinancialJobResult({
      ok: false,
      metadata: { via: auth.caller.via, error: message },
    }).catch(() => undefined);
    await monitorPartnerFinanceJobs({ sendAlerts: true }).catch(() => undefined);
    return NextResponse.json({ ok: false, error: "Job failed" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
