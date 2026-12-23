import { SocialHttpError } from "@/lib/social/http";
import { sanitizeErrorMessage } from "@/lib/social/log";
import { planAccountSync } from "@/lib/social/plan";
import type {
  AccountBinding,
  AccountMapEntry,
  AccountSyncSummary,
  CalendarCandidate,
  ExistingBundle,
  NotionWrite,
  PlatformPull,
  SyncMode,
  SyncReport,
} from "@/lib/social/types";

const EMPTY_EXISTING: ExistingBundle = { account: null, duplicateAccounts: 0, posts: [], snapshots: [] };

export type PullFailure = { kind: "auth" | "permission" | "other"; message: string };

export function classifyPullError(error: unknown): PullFailure {
  const message = sanitizeErrorMessage(error);
  if (error instanceof SocialHttpError && (error.status === 401 || error.status === 403)) {
    return { kind: error.status === 401 ? "auth" : "permission", message };
  }
  const lower = message.toLowerCase();
  if (lower.includes("invalid_grant") || lower.includes("access token") || lower.includes("oauth")) {
    return { kind: "auth", message };
  }
  return { kind: "other", message };
}

export async function executeSocialSync(input: {
  mode: SyncMode;
  now: Date;
  timeZone: string;
  accounts: readonly AccountMapEntry[];
  bindings: AccountBinding[];
  source?: "API" | "Imported";
  loadPull: (entry: AccountMapEntry, binding: AccountBinding) => Promise<PlatformPull>;
  loadExisting: (entry: AccountMapEntry, externalAccountId: string | null) => Promise<ExistingBundle>;
  loadCalendar: () => Promise<CalendarCandidate[]>;
  ensureSchema: () => Promise<void>;
  write: (writes: NotionWrite[]) => Promise<void>;
}): Promise<SyncReport> {
  const startedAt = input.now.toISOString();
  if (input.mode === "write") await input.ensureSchema();
  const calendar = input.mode === "plan" ? [] : await input.loadCalendar();
  const summaries: AccountSyncSummary[] = [];
  const writes: NotionWrite[] = [];

  for (const entry of input.accounts) {
    const binding = input.bindings.find((item) => item.mapId === entry.id) ?? null;
    try {
      if (input.mode === "plan") {
        const planned = planAccountSync({
          entry,
          externalAccountId: binding?.externalAccountId ?? null,
          pull: null,
          pullError: null,
          existing: EMPTY_EXISTING,
          calendar,
          now: input.now,
          timeZone: input.timeZone,
          source: input.source ?? "API",
          mode: "plan",
        });
        summaries.push(planned.summary);
        continue;
      }

      const existing = await input.loadExisting(entry, entry.posting === "on_hold" ? null : binding?.externalAccountId ?? null);
      if (entry.posting === "on_hold" || !binding) {
        const planned = planAccountSync({
          entry,
          externalAccountId: binding?.externalAccountId ?? null,
          pull: null,
          pullError: null,
          existing,
          calendar,
          now: input.now,
          timeZone: input.timeZone,
          source: input.source ?? "API",
          mode: input.mode,
        });
        writes.push(...planned.writes);
        summaries.push(planned.summary);
        continue;
      }

      try {
        const pull = await input.loadPull(entry, binding);
        const planned = planAccountSync({
          entry,
          externalAccountId: binding.externalAccountId,
          pull,
          pullError: null,
          existing,
          calendar,
          now: input.now,
          timeZone: input.timeZone,
          source: input.source ?? "API",
          mode: input.mode,
        });
        writes.push(...planned.writes);
        summaries.push(planned.summary);
      } catch (error) {
        const planned = planAccountSync({
          entry,
          externalAccountId: binding.externalAccountId,
          pull: null,
          pullError: classifyPullError(error),
          existing,
          calendar,
          now: input.now,
          timeZone: input.timeZone,
          source: input.source ?? "API",
          mode: input.mode,
        });
        writes.push(...planned.writes);
        summaries.push(planned.summary);
      }
    } catch (error) {
      summaries.push({
        mapId: entry.id,
        brand: entry.brand,
        platform: entry.platform,
        posting: entry.posting,
        externalAccountId: binding?.externalAccountId ?? null,
        outcome: "error",
        message: sanitizeErrorMessage(error),
        posts: 0,
        snapshots: 0,
        calendarLinks: 0,
        calendarReviews: 0,
        missingPermissions: [],
      });
    }
  }

  if (input.mode === "write" && writes.length > 0) {
    await input.write(writes);
  }

  return {
    mode: input.mode,
    startedAt,
    finishedAt: new Date().toISOString(),
    accounts: summaries,
    writes: writes.length,
    wrote: input.mode === "write",
  };
}
