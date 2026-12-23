import { NextResponse } from "next/server";
import { authorizeSocialJob } from "@/lib/social/job-auth";
import { sanitizeErrorMessage, socialLog } from "@/lib/social/log";
import { socialSyncEnabled } from "@/lib/social/config";
import { runSocialSync } from "@/lib/social/sync-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(request: Request) {
  const auth = await authorizeSocialJob(request);
  if (!auth.ok) return auth.response;

  const dryRun = new URL(request.url).searchParams.get("dryRun");
  const mode = dryRun === "live" ? "live-preview" : dryRun === "1" ? "plan" : "write";
  if (mode === "write" && !socialSyncEnabled()) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: "SOCIAL_SYNC_ENABLED is not true. No Notion rows were written.",
    });
  }

  try {
    const report = await runSocialSync(mode);
    return NextResponse.json({ ok: true, via: auth.via, report });
  } catch (error) {
    socialLog("error", "sync-route-failed", { message: error instanceof Error ? error.message : "failed" });
    return NextResponse.json({ ok: false, error: sanitizeErrorMessage(error) }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
