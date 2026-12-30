import type { PlatformPull, PostDraft, UnavailableMetric } from "@/lib/social/types";
import { tiktokFollowerSnapshot } from "@/lib/social/tiktok-parse";
import { formatZonedDay, withinHours } from "@/lib/social/time";

export type TikTokImport = {
  pull: PlatformPull;
  skipped: { reason: string }[];
};

const IMPORT_NOTE = "Imported from a TikTok export file. Values were stored only when the file included them.";

function unavailable(metric: string, reason: string): UnavailableMetric {
  return { metric, reason };
}

function optionalNumber(record: Record<string, unknown>, key: string, metric: string, posts: UnavailableMetric[]): number | null {
  if (!(key in record) || record[key] === "" || record[key] == null) {
    posts.push(unavailable(metric, `The import file did not include ${key}.`));
    return null;
  }
  const value = typeof record[key] === "number" ? record[key] : Number(record[key]);
  if (!Number.isFinite(value)) {
    posts.push(unavailable(metric, `The import file had a non-numeric ${key}.`));
    return null;
  }
  return value;
}

function videoFromRecord(record: Record<string, unknown>, sourceLabel: string): PostDraft | null {
  const link = typeof record.url === "string" ? record.url : typeof record.Link === "string" ? record.Link : null;
  const fromLink = link?.match(/\/video\/(\d+)/)?.[1] ?? null;
  const postId = typeof record.id === "string" && record.id ? record.id : fromLink;
  if (!postId) return null;
  const publishedRaw =
    (typeof record.publishedAt === "string" && record.publishedAt) ||
    (typeof record.published_at === "string" && record.published_at) ||
    (typeof record.Date === "string" && record.Date) ||
    "";
  const publishedAt = publishedRaw.includes("T") ? publishedRaw : publishedRaw ? publishedRaw.replace(" ", "T") + "Z" : "";
  const description =
    (typeof record.description === "string" && record.description) ||
    (typeof record.video_description === "string" && record.video_description) ||
    "";
  const gaps: UnavailableMetric[] = [];
  const views = optionalNumber(record, "views" in record ? "views" : "view_count" in record ? "view_count" : "views", "views", gaps);
  const likes = optionalNumber(record, "likes" in record ? "likes" : "Likes" in record ? "Likes" : "like_count", "likes", gaps);
  const comments = optionalNumber(record, "comments" in record ? "comments" : "comment_count", "comments", gaps);
  const shares = optionalNumber(record, "shares" in record ? "shares" : "share_count", "shares", gaps);
  const saves = optionalNumber(record, "saves", "saves", gaps);
  const watch = optionalNumber(record, "watch_time_seconds", "watch_time_seconds", gaps);
  const attributed = optionalNumber(record, "new_followers_attributed", "new_followers_attributed", gaps);
  return {
    postId,
    title: (description || `TikTok ${postId}`).slice(0, 120),
    permalink: link,
    publishedAt,
    format: "Video",
    views,
    reach: null,
    impressions: null,
    likes,
    comments,
    shares,
    saves,
    watchTimeSeconds: watch,
    newFollowersAttributed: attributed,
    unavailable: [
      ...gaps,
      unavailable("reach", "The import file has no reach column. None was inferred."),
      unavailable("impressions", "The import file has no impressions column. None was inferred."),
    ],
    syncNotes: [IMPORT_NOTE, sourceLabel],
  };
}

function rowsFromJson(parsed: unknown): { account: Record<string, unknown>; videos: Record<string, unknown>[]; exportedAt: string | null } {
  const record = (parsed ?? {}) as Record<string, unknown>;
  if (Array.isArray(record.videos)) {
    return {
      account: (record.account ?? {}) as Record<string, unknown>,
      videos: record.videos.filter((item) => item && typeof item === "object") as Record<string, unknown>[],
      exportedAt: typeof record.exportedAt === "string" ? record.exportedAt : null,
    };
  }
  const videoList = (((record.Video as Record<string, unknown> | undefined)?.Videos as Record<string, unknown> | undefined)
    ?.VideoList ?? null) as unknown;
  if (Array.isArray(videoList)) {
    return {
      account: {},
      videos: videoList.filter((item) => item && typeof item === "object") as Record<string, unknown>[],
      exportedAt: null,
    };
  }
  throw new Error("Unrecognized TikTok export. Use the documented JSON or a TikTok data-download VideoList.");
}

function parseCsv(text: string): Record<string, unknown>[] {
  const lines = splitCsv(text).filter((line) => line.some((cell) => cell.trim()));
  if (lines.length < 2) throw new Error("CSV export needs a header and at least one row.");
  const headers = lines[0].map((cell) => cell.trim());
  return lines.slice(1).map((cells) => {
    const row: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index]?.trim() ?? "";
    });
    return row;
  });
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function parseTikTokExport(input: {
  body: string;
  now: Date;
  timeZone: string;
  postRefreshDays: number;
  filename?: string;
}): TikTokImport {
  const trimmed = input.body.trim();
  if (!trimmed) throw new Error("TikTok export file is empty.");
  if (trimmed.length > 2_000_000) throw new Error("TikTok export is larger than 2 MB.");
  const skipped: { reason: string }[] = [];
  let account: Record<string, unknown> = {};
  let videos: Record<string, unknown>[] = [];
  let exportedAt: string | null = null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = rowsFromJson(JSON.parse(trimmed));
    account = parsed.account;
    videos = parsed.videos;
    exportedAt = parsed.exportedAt;
  } else {
    videos = parseCsv(trimmed);
  }

  const posts: PostDraft[] = [];
  for (const video of videos) {
    const post = videoFromRecord(video, input.filename ?? "tiktok-export");
    if (!post || !post.publishedAt || Number.isNaN(Date.parse(post.publishedAt))) {
      skipped.push({ reason: "A row had no post ID or no usable published time." });
      continue;
    }
    if (!withinHours(post.publishedAt, input.now, input.postRefreshDays)) {
      skipped.push({ reason: `${post.postId} is outside the ${input.postRefreshDays}-day refresh window.` });
      continue;
    }
    posts.push(post);
  }

  const followers = typeof account.followers === "number" ? account.followers : null;
  const day = formatZonedDay(exportedAt ? new Date(exportedAt) : input.now, input.timeZone);
  const handle = typeof account.handle === "string" ? account.handle : null;
  return {
    skipped,
    pull: {
      handle,
      displayName: null,
      profileUrl: handle ? `https://www.tiktok.com/${handle.startsWith("@") ? handle : `@${handle}`}` : null,
      snapshots: [
        {
          ...tiktokFollowerSnapshot(day, followers),
          unavailable: [
            ...tiktokFollowerSnapshot(day, followers).unavailable,
            unavailable("source", "Snapshot values came from an export file, not the TikTok API."),
          ],
        },
      ],
      posts,
      missingPermissions: ["TikTok official API approval is still pending. This import is the export fallback."],
      syncNotes: [
        "Pending TikTok API approval. This row was imported from an official export or the documented file format.",
      ],
    },
  };
}
