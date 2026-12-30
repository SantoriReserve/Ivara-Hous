import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin/admin-auth";
import { loadSocialAdminView } from "@/lib/social/health";
import { hasValidCronSecret } from "@/lib/social/job-auth";
import { sanitizeErrorMessage } from "@/lib/social/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasValidCronSecret(request)) {
    const session = await getAdminSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const view = await loadSocialAdminView();
    return NextResponse.json({
      ok: true,
      config: view.config,
      accounts: view.accounts,
      credentials: view.credentials.map((credential) => ({
        provider: credential.provider,
        status: credential.status,
        expiresAt: credential.expiresAt,
        scopes: credential.scopes,
        lastError: credential.lastError,
      })),
      discovered: view.discovered.map((account) => ({
        provider: account.provider,
        externalAccountId: account.externalAccountId,
        handle: account.handle,
        hasAccessToken: account.hasAccessToken,
      })),
      runs: view.runs,
      storageError: view.storageError,
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: sanitizeErrorMessage(error) }, { status: 500 });
  }
}
