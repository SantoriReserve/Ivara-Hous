import {
  bindSocialAccountAction,
  importTikTokAction,
  previewSocialLiveAction,
  previewSocialPlanAction,
  runSocialSyncAction,
  unbindSocialAccountAction,
} from "@/app/actions/social-actions";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { buttonClass, filterInputClass, StatusPill } from "@/components/admin/partners/partner-admin-ui";
import { loadSocialAdminView } from "@/lib/social/health";
import type { SyncReport } from "@/lib/social/types";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ notice?: string; detail?: string; error?: string; provider?: string; connected?: string; discovered?: string }>;
};

function toneFor(value: string): "good" | "warn" | "bad" | "neutral" | "info" {
  if (value === "synced" || value === "Connected" || value === "active") return "good";
  if (value === "error" || value === "failed") return "bad";
  if (value === "on_hold" || value === "skipped" || value === "pending" || value === "unbound") return "warn";
  if (value === "previewed" || value === "planned") return "info";
  return "neutral";
}

function isReport(value: unknown): value is SyncReport {
  return Boolean(value && typeof value === "object" && "accounts" in value && Array.isArray((value as SyncReport).accounts));
}

export default async function SocialAdminPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const view = await loadSocialAdminView();
  const latest = view.runs[0];
  const latestReport = latest && isReport(latest.summary) ? latest.summary : null;

  return (
    <div className="space-y-10">
      <AdminPageHeader
        eyebrow="Private"
        title="Social Tracker"
        description="Connect official Instagram, YouTube, and TikTok access, then sync metrics into the existing Notion databases. Nothing is marked connected until an authorization is stored."
      />

      {query.notice || query.error ? (
        <p className="border border-black/10 bg-black/[0.02] px-4 py-3 font-sans text-sm text-black">
          {query.error
            ? `Authorization did not finish (${query.error}${query.provider ? `, ${query.provider}` : ""}). No account was marked connected.`
            : query.notice === "synced"
              ? "Sync finished. Confirm the Notion rows before relying on the schedule."
              : query.notice === "failed"
                ? `The action did not finish. ${query.detail ?? ""}`
                : `Recorded: ${query.notice}${query.detail ? `. ${query.detail}` : ""}`}
        </p>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(
          [
            ["Notion key", view.config.notion],
            ["Token encryption", view.config.encryption],
            ["Supabase storage", view.config.supabase],
            ["Live writes", view.config.syncEnabled],
            ["Meta app", view.config.meta],
            ["Google app", view.config.google],
            ["TikTok app", view.config.tiktok],
            ["Cron secret", view.config.cron],
          ] as const
        ).map(([label, ready]) => (
          <div key={label} className="border border-black/10 px-4 py-3">
            <p className="luxury-label text-gray-muted">{label}</p>
            <div className="mt-2">
              <StatusPill label={ready ? "Configured" : "Missing"} tone={ready ? "good" : "warn"} />
            </div>
          </div>
        ))}
      </section>

      {view.storageError ? (
        <p className="font-sans text-sm text-red-800">Token storage: {view.storageError}</p>
      ) : null}

      <section className="space-y-4">
        <h3 className="font-serif text-2xl font-normal">Connections</h3>
        <p className="max-w-3xl font-sans text-sm leading-relaxed text-gray-mid">
          Instagram uses Meta Facebook Login for professional accounts linked to a Facebook Page. YouTube uses Google OAuth.
          TikTok stays pending until a Login Kit app is approved. The export form below is the official fallback. Passwords are never requested.
        </p>
        <div className="flex flex-wrap gap-3">
          {view.config.meta ? (
            <form action="/api/social/oauth/instagram/start" method="get">
              <button className={buttonClass.primary} type="submit">Connect Instagram</button>
            </form>
          ) : (
            <span className={buttonClass.secondary}>Instagram needs META_APP_ID and META_APP_SECRET</span>
          )}
          {view.config.google ? (
            <form action="/api/social/oauth/youtube/start" method="get">
              <button className={buttonClass.primary} type="submit">Connect YouTube</button>
            </form>
          ) : (
            <span className={buttonClass.secondary}>YouTube needs Google OAuth credentials</span>
          )}
          {view.config.tiktok ? (
            <form action="/api/social/oauth/tiktok/start" method="get">
              <button className={buttonClass.primary} type="submit">Connect TikTok</button>
            </form>
          ) : (
            <span className={buttonClass.secondary}>TikTok API approval pending</span>
          )}
        </div>
        <ul className="space-y-1 font-sans text-xs text-gray-mid">
          <li>Instagram redirect: {view.redirectUris.instagram}</li>
          <li>YouTube redirect: {view.redirectUris.youtube}</li>
          <li>TikTok redirect: {view.redirectUris.tiktok}</li>
        </ul>
        {view.credentials.length === 0 ? (
          <p className="font-sans text-sm text-gray-mid">No OAuth credential is stored.</p>
        ) : (
          <ul className="space-y-2">
            {view.credentials.map((credential) => (
              <li key={credential.id} className="font-sans text-sm text-black">
                <StatusPill label={credential.status} tone={credential.status === "connected" ? "good" : "warn"} />{" "}
                {credential.provider} · expires {credential.expiresAt ? new Date(credential.expiresAt).toLocaleString() : "unknown"}
                {credential.scopes ? ` · scopes ${credential.scopes}` : ""}
                {credential.lastError ? ` · ${credential.lastError}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="font-serif text-2xl font-normal">Account mapping</h3>
        <div className="overflow-x-auto border border-black/10">
          <table className="min-w-full border-collapse font-sans text-sm">
            <thead className="bg-black/[0.03] text-left text-xs uppercase tracking-nav text-gray-mid">
              <tr>
                <th className="px-3 py-2 font-normal">Brand</th>
                <th className="px-3 py-2 font-normal">Platform</th>
                <th className="px-3 py-2 font-normal">Posting</th>
                <th className="px-3 py-2 font-normal">Binding</th>
              </tr>
            </thead>
            <tbody>
              {view.accounts.map((account) => {
                const choices = view.discovered.filter((item) => item.provider === account.provider);
                return (
                  <tr key={account.id} className="border-t border-black/10 align-top">
                    <td className="px-3 py-3">{account.brand}</td>
                    <td className="px-3 py-3">{account.platform}</td>
                    <td className="px-3 py-3">
                      <StatusPill label={account.posting === "on_hold" ? "On hold" : "Active"} tone={toneFor(account.posting)} />
                    </td>
                    <td className="px-3 py-3">
                      {account.posting === "on_hold" ? (
                        <span className="text-gray-mid">No posts are requested for LUU GÍA A.</span>
                      ) : account.binding ? (
                        <form action={unbindSocialAccountAction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="mapId" value={account.id} />
                          <span>{account.binding}</span>
                          <button className={buttonClass.secondary} type="submit">Unbind</button>
                        </form>
                      ) : (
                        <form action={bindSocialAccountAction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="mapId" value={account.id} />
                          <select className={filterInputClass} name="externalAccountId" defaultValue="">
                            <option value="" disabled>Discovered account</option>
                            {choices.map((choice) => (
                              <option key={choice.externalAccountId} value={choice.externalAccountId}>
                                {choice.handle ?? choice.displayName ?? choice.externalAccountId}
                              </option>
                            ))}
                          </select>
                          <button className={buttonClass.primary} type="submit" disabled={choices.length === 0}>
                            Bind
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="font-serif text-2xl font-normal">Sync</h3>
        <p className="max-w-3xl font-sans text-sm leading-relaxed text-gray-mid">
          Plan mode does not call a platform or write to Notion. Live preview calls the APIs and writes nothing.
          The daily cron at 12:00 UTC also writes nothing until SOCIAL_SYNC_ENABLED is true. The editorial calendar is only read.
        </p>
        <div className="flex flex-wrap gap-3">
          <form action={previewSocialPlanAction}>
            <button className={buttonClass.secondary} type="submit">Preview plan</button>
          </form>
          <form action={previewSocialLiveAction}>
            <button className={buttonClass.secondary} type="submit">Preview live data</button>
          </form>
          <form action={runSocialSyncAction}>
            <button className={buttonClass.primary} type="submit">Sync now</button>
          </form>
        </div>
        {latestReport ? (
          <div className="space-y-2">
            <p className="font-sans text-xs uppercase tracking-nav text-gray-muted">
              Latest run {latest?.status} · {latest?.dryRun ? "no Notion writes" : "write attempted"} · {latest?.startedAt}
            </p>
            <ul className="space-y-1">
              {latestReport.accounts.map((account) => (
                <li key={account.mapId} className="font-sans text-sm">
                  <StatusPill label={account.outcome} tone={toneFor(account.outcome)} /> {account.brand} · {account.platform}
                  {" · "}
                  {account.message}
                  {account.missingPermissions.length > 0 ? ` · missing ${account.missingPermissions.join(", ")}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="font-sans text-sm text-gray-mid">No sync has been recorded.</p>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="font-serif text-2xl font-normal">TikTok export fallback</h3>
        <p className="max-w-3xl font-sans text-sm leading-relaxed text-gray-mid">
          Use a TikTok data download or the documented JSON while API approval is pending. Metrics absent from the file stay blank.
          Leave preview checked to avoid Notion writes. Live import also requires SOCIAL_SYNC_ENABLED.
        </p>
        <form action={importTikTokAction} className="max-w-3xl space-y-3">
          <select className={filterInputClass} name="mapId" defaultValue="personal-tiktok">
            {view.accounts
              .filter((account) => account.platform === "TikTok" && account.posting === "active")
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.brand}
                </option>
              ))}
          </select>
          <textarea
            className={`${filterInputClass} min-h-40 w-full`}
            name="export"
            placeholder='{"exportedAt":"2026-11-23T12:00:00Z","account":{"handle":"name","followers":100},"videos":[{"id":"123","publishedAt":"2026-11-20T15:00:00Z","views":10,"likes":2}]}'
          />
          <label className="flex items-center gap-2 font-sans text-sm">
            <input type="checkbox" name="preview" value="1" defaultChecked />
            Preview only
          </label>
          <button className={buttonClass.primary} type="submit">Import TikTok file</button>
        </form>
      </section>
    </div>
  );
}
