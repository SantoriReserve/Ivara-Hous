import { SOCIAL_ACCOUNT_MAP, accountById, providerForPlatform } from "@/lib/social/accounts";
import { postRefreshDays, snapshotLookbackDays, socialSyncEnabled, socialTimeZone } from "@/lib/social/config";
import { createSocialRequest } from "@/lib/social/http";
import { socialLog } from "@/lib/social/log";
import { applyNotionWrites, ensureAnalyticsSchema, loadCalendarCandidates, loadExistingBundle } from "@/lib/social/notion";
import { refreshProviderToken } from "@/lib/social/oauth";
import { pullInstagram } from "@/lib/social/pull-instagram";
import { pullTikTok } from "@/lib/social/pull-tiktok";
import { pullYouTube } from "@/lib/social/pull-youtube";
import { executeSocialSync } from "@/lib/social/sync";
import { listBindings, loadAccessToken, recordSyncRun } from "@/lib/social/token-store";
import type { AccountMapEntry, PlatformPull, SyncMode, SyncReport } from "@/lib/social/types";

function expiresSoon(expiresAt: string | null, withinMs: number): boolean {
  if (!expiresAt) return false;
  const time = Date.parse(expiresAt);
  if (Number.isNaN(time)) return false;
  return time - Date.now() <= withinMs;
}

async function pullBoundAccount(entry: AccountMapEntry, externalAccountId: string): Promise<PlatformPull> {
  const provider = providerForPlatform(entry.platform);
  const loaded = await loadAccessToken({ provider, externalAccountId });
  if (!loaded) {
    throw new Error("No encrypted token is stored for this account.");
  }
  let token = loaded.token;
  const refreshWindow = provider === "instagram" ? 7 * 24 * 60 * 60 * 1000 : 5 * 60 * 1000;
  if (expiresSoon(loaded.credential.expiresAt, refreshWindow)) {
    token = await refreshProviderToken({
      provider,
      accessToken: loaded.credential.accessToken,
      refreshToken: loaded.credential.refreshToken,
      credentialId: loaded.credential.id,
    });
  }
  const request = createSocialRequest();
  const common = {
    accessToken: token,
    now: new Date(),
    timeZone: socialTimeZone(),
    postRefreshDays: postRefreshDays(),
    snapshotLookbackDays: snapshotLookbackDays(),
    request,
  };
  if (provider === "instagram") return pullInstagram({ ...common, igUserId: externalAccountId });
  if (provider === "youtube") return pullYouTube(common);
  return pullTikTok(common);
}

export async function runSocialSync(mode: SyncMode, now = new Date()): Promise<SyncReport> {
  if (mode === "write" && !socialSyncEnabled()) {
    throw new Error("SOCIAL_SYNC_ENABLED is not true. Live writes stay off until you enable them.");
  }
  const report = await executeSocialSync({
    mode,
    now,
    timeZone: socialTimeZone(),
    accounts: SOCIAL_ACCOUNT_MAP,
    bindings: mode === "plan" ? await bindingsOrEmpty() : await listBindings(),
    loadPull: (entry, binding) => pullBoundAccount(entry, binding.externalAccountId),
    loadExisting: (entry, externalAccountId) =>
      loadExistingBundle({ brand: entry.brand, platform: entry.platform, externalAccountId }),
    loadCalendar: loadCalendarCandidates,
    ensureSchema: ensureAnalyticsSchema,
    write: applyNotionWrites,
  });
  try {
    await recordSyncRun({
      dryRun: mode !== "write",
      status: report.accounts.some((account) => account.outcome === "error") ? "partial" : "ok",
      summary: report,
    });
  } catch (error) {
    socialLog("warn", "sync-run-not-recorded", { message: error instanceof Error ? error.message : "unknown" });
  }
  socialLog("info", "sync-finished", {
    mode,
    writes: report.writes,
    wrote: report.wrote,
    accounts: report.accounts.map((account) => ({ mapId: account.mapId, outcome: account.outcome })),
  });
  return report;
}

async function bindingsOrEmpty() {
  try {
    return await listBindings();
  } catch (error) {
    socialLog("warn", "bindings-unavailable", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return [];
  }
}

export async function importTikTokAccount(input: {
  mapId: string;
  body: string;
  filename?: string;
  mode: Exclude<SyncMode, "plan">;
  now?: Date;
}): Promise<SyncReport> {
  const entry = accountById(input.mapId);
  if (!entry || entry.platform !== "TikTok") {
    throw new Error("Choose a TikTok account from the catalog.");
  }
  if (entry.posting === "on_hold") {
    throw new Error("This account is on hold. The import was not applied.");
  }
  if (input.mode === "write" && !socialSyncEnabled()) {
    throw new Error("SOCIAL_SYNC_ENABLED is not true. Live writes stay off until you enable them.");
  }
  const { parseTikTokExport } = await import("@/lib/social/tiktok-export");
  const now = input.now ?? new Date();
  const imported = parseTikTokExport({
    body: input.body,
    now,
    timeZone: socialTimeZone(),
    postRefreshDays: postRefreshDays(),
    filename: input.filename,
  });
  const report = await executeSocialSync({
    mode: input.mode,
    now,
    timeZone: socialTimeZone(),
    accounts: [entry],
    bindings: [{ mapId: entry.id, provider: "tiktok", externalAccountId: `import:${entry.id}` }],
    source: "Imported",
    loadPull: async () => imported.pull,
    loadExisting: (account, externalAccountId) =>
      loadExistingBundle({ brand: account.brand, platform: account.platform, externalAccountId }),
    loadCalendar: loadCalendarCandidates,
    ensureSchema: ensureAnalyticsSchema,
    write: applyNotionWrites,
  });
  report.accounts.forEach((account) => {
    account.message = `${account.message} Skipped rows: ${imported.skipped.length}.`;
  });
  await recordSyncRun({
    dryRun: input.mode !== "write",
    status: "ok",
    summary: { ...report, skipped: imported.skipped.length },
  });
  return report;
}
