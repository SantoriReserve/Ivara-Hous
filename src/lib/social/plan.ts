import { matchCalendarEntry } from "@/lib/social/calendar-match";
import { formatZonedDay } from "@/lib/social/time";
import type {
  AccountMapEntry,
  AccountSyncSummary,
  CalendarCandidate,
  ExistingBundle,
  NotionWrite,
  PlatformPull,
  PostDraft,
  SyncMode,
  UnavailableMetric,
} from "@/lib/social/types";

const MANUAL = "Manual";

export function unavailableText(items: UnavailableMetric[]): string {
  return items.map((item) => `${item.metric}: ${item.reason}`).join("\n").slice(0, 1900);
}

function text(value: string | null): { rich_text: { type: "text"; text: { content: string } }[] } {
  if (!value) return { rich_text: [] };
  return { rich_text: [{ type: "text", text: { content: value.slice(0, 1900) } }] };
}

function title(value: string): { title: { type: "text"; text: { content: string } }[] } {
  return { title: [{ type: "text", text: { content: value.slice(0, 1900) || "Untitled" } }] };
}

function select(value: string): { select: { name: string } } {
  return { select: { name: value } };
}

function dateOnly(value: string): { date: { start: string } } {
  return { date: { start: value.slice(0, 10) } };
}

function dateTime(value: string): { date: { start: string } } {
  return { date: { start: value } };
}

function number(value: number): { number: number } {
  return { number: value };
}

function url(value: string): { url: string } {
  return { url: value };
}

function relation(pageId: string): { relation: { id: string }[] } {
  return { relation: [{ id: pageId }] };
}

function assignMetric(
  properties: Record<string, unknown>,
  key: string,
  value: number | null
): void {
  if (value != null) properties[key] = number(value);
}

export function assertWritableProperties(properties: Record<string, unknown>): void {
  for (const key of ["Notes", "Content Pillar", "Activity", "Video Concept", "Call to Action"]) {
    if (key in properties) {
      throw new Error(`Refusing to write editorial field ${key}.`);
    }
  }
}

function accountProperties(input: {
  entry: AccountMapEntry;
  externalAccountId: string | null;
  pull: PlatformPull | null;
  connectionStatus: string;
  syncStatus: string;
  unavailable: UnavailableMetric[];
  syncNotes: string[];
  now: string;
}): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    Account: title(`${input.entry.brand} · ${input.entry.platform}`),
    Brand: select(input.entry.brand),
    Platform: select(input.entry.platform),
    "Connection Status": select(input.connectionStatus),
    "Sync Status": select(input.syncStatus),
    "Last Sync": dateTime(input.now),
    "External Account ID": text(input.externalAccountId),
    "Unavailable Metrics": text(unavailableText(input.unavailable)),
    "Sync Notes": text(input.syncNotes.join("\n")),
  };
  if (input.pull?.handle) properties.Handle = text(input.pull.handle);
  if (input.pull?.profileUrl) properties["Profile Link"] = url(input.pull.profileUrl);
  assertWritableProperties(properties);
  return properties;
}

function postProperties(input: {
  entry: AccountMapEntry;
  externalAccountId: string;
  post: PostDraft;
  source: "API" | "Imported";
  now: string;
  matchStatus: "Linked" | "Needs Review" | "Unmatched";
  matchReason: string;
  calendarPageId: string | null;
  preserveFormat: boolean;
}): Record<string, unknown> {
  const notes = [...input.post.syncNotes, input.matchReason].filter(Boolean);
  const properties: Record<string, unknown> = {
    Post: title(input.post.title),
    Brand: select(input.entry.brand),
    Platform: select(input.entry.platform),
    "Post ID": text(input.post.postId),
    "External Account ID": text(input.externalAccountId),
    "Published At": dateTime(input.post.publishedAt),
    Source: select(input.source),
    "Sync Status": select("Synced"),
    "Last Sync": dateTime(input.now),
    "Calendar Match": select(input.matchStatus),
    "Unavailable Metrics": text(unavailableText(input.post.unavailable)),
    "Sync Notes": text(notes.join("\n")),
  };
  if (input.post.permalink) properties["Post Link"] = url(input.post.permalink);
  if (!input.preserveFormat && input.post.format) properties.Format = select(input.post.format);
  assignMetric(properties, "Views", input.post.views);
  assignMetric(properties, "Reach", input.post.reach);
  assignMetric(properties, "Impressions", input.post.impressions);
  assignMetric(properties, "Likes", input.post.likes);
  assignMetric(properties, "Comments", input.post.comments);
  assignMetric(properties, "Shares", input.post.shares);
  assignMetric(properties, "Saves", input.post.saves);
  assignMetric(properties, "Watch Time Seconds", input.post.watchTimeSeconds);
  assignMetric(properties, "New Followers Attributed", input.post.newFollowersAttributed);
  if (input.calendarPageId) properties["Calendar Entry"] = relation(input.calendarPageId);
  assertWritableProperties(properties);
  return properties;
}

function snapshotProperties(input: {
  entry: AccountMapEntry;
  externalAccountId: string;
  snapshot: PlatformPull["snapshots"][number];
  source: "API" | "Imported";
  now: string;
}): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    Snapshot: title(`${input.entry.brand} · ${input.entry.platform} · ${input.snapshot.date}`),
    Brand: select(input.entry.brand),
    Platform: select(input.entry.platform),
    Date: dateOnly(input.snapshot.date),
    "External Account ID": text(input.externalAccountId),
    Source: select(input.source),
    "Sync Status": select("Synced"),
    "Last Sync": dateTime(input.now),
    "Unavailable Metrics": text(unavailableText(input.snapshot.unavailable)),
    "Sync Notes": text(""),
  };
  assignMetric(properties, "Followers", input.snapshot.followers);
  assignMetric(properties, "New Followers", input.snapshot.newFollowers);
  assignMetric(properties, "Unfollows", input.snapshot.unfollows);
  assignMetric(properties, "Net Growth", input.snapshot.netGrowth);
  assignMetric(properties, "Views", input.snapshot.views);
  assignMetric(properties, "Reach", input.snapshot.reach);
  assignMetric(properties, "Impressions", input.snapshot.impressions);
  assignMetric(properties, "Profile Views", input.snapshot.profileViews);
  assertWritableProperties(properties);
  return properties;
}

export function planAccountSync(input: {
  entry: AccountMapEntry;
  externalAccountId: string | null;
  pull: PlatformPull | null;
  pullError: { kind: "auth" | "permission" | "other"; message: string } | null;
  existing: ExistingBundle;
  calendar: CalendarCandidate[];
  now: Date;
  timeZone: string;
  source: "API" | "Imported";
  mode: SyncMode;
}): { writes: NotionWrite[]; summary: AccountSyncSummary } {
  const nowIso = input.now.toISOString();
  const base = {
    mapId: input.entry.id,
    brand: input.entry.brand,
    platform: input.entry.platform,
    posting: input.entry.posting,
    externalAccountId: input.externalAccountId,
    posts: 0,
    snapshots: 0,
    calendarLinks: 0,
    calendarReviews: 0,
    missingPermissions: input.pull?.missingPermissions ?? [],
  };

  if (input.mode === "plan") {
    const outcome = input.entry.posting === "on_hold" ? "skipped" : input.externalAccountId ? "planned" : "unbound";
    return {
      writes: [],
      summary: {
        ...base,
        outcome,
        message:
          input.entry.posting === "on_hold"
            ? "On hold. No posts will be requested and no posting activity is assumed."
            : input.externalAccountId
              ? "Bound. A live sync would pull official metrics."
              : "Not bound to a discovered account.",
      },
    };
  }

  const writes: NotionWrite[] = [];
  const push = (write: NotionWrite) => {
    assertWritableProperties(write.properties);
    writes.push(write);
  };

  if (input.entry.posting === "on_hold") {
    push({
      kind: "account",
      action: input.existing.account ? "update" : "create",
      pageId: input.existing.account?.pageId,
      properties: accountProperties({
        entry: input.entry,
        externalAccountId: null,
        pull: null,
        connectionStatus: "Not Connected",
        syncStatus: "Skipped",
        unavailable: [],
        syncNotes: ["On hold. Posting activity is not assumed and no platform request was made."],
        now: nowIso,
      }),
    });
    return {
      writes,
      summary: {
        ...base,
        externalAccountId: null,
        outcome: input.mode === "write" ? "synced" : "previewed",
        message: "On hold. Account status only.",
      },
    };
  }

  if (!input.externalAccountId) {
    push({
      kind: "account",
      action: input.existing.account ? "update" : "create",
      pageId: input.existing.account?.pageId,
      properties: accountProperties({
        entry: input.entry,
        externalAccountId: null,
        pull: null,
        connectionStatus: "Needs Authorization",
        syncStatus: "Pending",
        unavailable: [],
        syncNotes: ["Authorize the platform, then bind this brand account to the discovered profile."],
        now: nowIso,
      }),
    });
    return {
      writes,
      summary: {
        ...base,
        outcome: input.mode === "write" ? "synced" : "previewed",
        message: "Needs authorization and a binding.",
      },
    };
  }

  if (input.pullError || !input.pull) {
    const auth = input.pullError?.kind === "auth" || input.pullError?.kind === "permission";
    push({
      kind: "account",
      action: input.existing.account ? "update" : "create",
      pageId: input.existing.account?.pageId,
      properties: accountProperties({
        entry: input.entry,
        externalAccountId: input.externalAccountId,
        pull: null,
        connectionStatus: auth ? "Needs Authorization" : input.existing.account?.connectionStatus === "Connected"
          ? "Connected"
          : "Needs Authorization",
        syncStatus: "Error",
        unavailable: [],
        syncNotes: [input.pullError?.message ?? "Platform pull returned no data."],
        now: nowIso,
      }),
    });
    return {
      writes,
      summary: {
        ...base,
        outcome: "error",
        message: input.pullError?.message ?? "Platform pull returned no data.",
      },
    };
  }

  const notes = [...input.pull.syncNotes];
  if (input.existing.duplicateAccounts > 0) {
    notes.push("More than one Notion account row matched this brand and platform. Only the first row was updated.");
  }
  push({
    kind: "account",
    action: input.existing.account ? "update" : "create",
    pageId: input.existing.account?.pageId,
    properties: accountProperties({
      entry: input.entry,
      externalAccountId: input.externalAccountId,
      pull: input.pull,
      connectionStatus: "Connected",
      syncStatus: "Synced",
      unavailable: input.pull.snapshots.flatMap((snapshot) => snapshot.unavailable).slice(0, 20),
      syncNotes: notes,
      now: nowIso,
    }),
  });

  let posts = 0;
  let snapshots = 0;
  let calendarLinks = 0;
  let calendarReviews = 0;

  for (const snapshot of input.pull.snapshots) {
    const existing = input.existing.snapshots.find((item) => item.date.slice(0, 10) === snapshot.date);
    if (existing?.source === MANUAL) continue;
    snapshots += 1;
    push({
      kind: "snapshot",
      action: existing ? "update" : "create",
      pageId: existing?.pageId,
      properties: snapshotProperties({
        entry: input.entry,
        externalAccountId: input.externalAccountId,
        snapshot,
        source: input.source,
        now: nowIso,
      }),
    });
  }

  for (const post of input.pull.posts) {
    const existing = input.existing.posts.find(
      (item) => item.postId === post.postId && item.externalAccountId === input.externalAccountId
    );
    if (existing?.source === MANUAL) continue;
    const match = matchCalendarEntry({
      brand: input.entry.brand,
      platform: input.entry.platform,
      post,
      publishedDay: formatZonedDay(new Date(post.publishedAt), input.timeZone),
      candidates: input.calendar,
    });
    const alreadyLinked = (existing?.calendarEntryIds.length ?? 0) > 0;
    const linkId = !alreadyLinked && match.status === "linked" ? match.pageId : null;
    if (alreadyLinked || match.status === "linked") calendarLinks += 1;
    if (!alreadyLinked && match.status === "review") calendarReviews += 1;
    posts += 1;
    push({
      kind: "post",
      action: existing ? "update" : "create",
      pageId: existing?.pageId,
      properties: postProperties({
        entry: input.entry,
        externalAccountId: input.externalAccountId,
        post,
        source: input.source,
        now: nowIso,
        matchStatus: alreadyLinked ? "Linked" : match.status === "linked" ? "Linked" : match.status === "review" ? "Needs Review" : "Unmatched",
        matchReason: alreadyLinked ? "Kept the existing calendar link." : match.reason,
        calendarPageId: linkId,
        preserveFormat: Boolean(existing?.format),
      }),
    });
  }

  return {
    writes,
    summary: {
      ...base,
      posts,
      snapshots,
      calendarLinks,
      calendarReviews,
      missingPermissions: input.pull.missingPermissions,
      outcome: input.mode === "write" ? "synced" : "previewed",
      message: "Official metrics prepared.",
    },
  };
}
