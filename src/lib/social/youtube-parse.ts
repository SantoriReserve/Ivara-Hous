import type { AccountSnapshotDraft, PostDraft, UnavailableMetric } from "@/lib/social/types";

type AnalyticsReport = {
  columnHeaders?: { name?: string }[];
  rows?: unknown[][];
};

export function youtubeTotalRow(payload: unknown): Record<string, number> | null {
  const report = (payload ?? {}) as AnalyticsReport;
  const headers = report.columnHeaders?.map((header) => header.name ?? "") ?? [];
  const row = report.rows?.[0];
  if (!row) return null;
  const metrics: Record<string, number> = {};
  headers.forEach((name, index) => {
    if (typeof row[index] === "number") metrics[name] = row[index] as number;
  });
  return metrics;
}

export function youtubeDayRows(payload: unknown): { date: string; metrics: Record<string, number> }[] {
  const report = (payload ?? {}) as AnalyticsReport;
  const headers = report.columnHeaders?.map((header) => header.name ?? "") ?? [];
  const dayIndex = headers.indexOf("day");
  return (report.rows ?? []).flatMap((row) => {
    const date = dayIndex >= 0 && typeof row[dayIndex] === "string" ? row[dayIndex] : null;
    if (!date) return [];
    const metrics: Record<string, number> = {};
    headers.forEach((name, index) => {
      if (typeof row[index] === "number") metrics[name] = row[index] as number;
    });
    return [{ date, metrics }];
  });
}

export function youtubeSnapshot(input: {
  date: string;
  metrics: Record<string, number> | null;
  followers: number | null;
  followerReason: string | null;
}): AccountSnapshotDraft {
  const metrics = input.metrics;
  const gained = metrics?.subscribersGained;
  const lost = metrics?.subscribersLost;
  const both = typeof gained === "number" && typeof lost === "number";
  const unavailable: UnavailableMetric[] = [
    {
      metric: "reach",
      reason: "YouTube Analytics reports.query has no reach metric.",
    },
    {
      metric: "impressions",
      reason:
        "YouTube Analytics reports.query has no thumbnail impression metric. The Reporting API bulk report was not queried.",
    },
    {
      metric: "profile_views",
      reason: "YouTube Analytics has no profile-views metric.",
    },
  ];
  if (!both) {
    unavailable.push({
      metric: "net_growth",
      reason: "Net growth is stored only when YouTube returns both subscribersGained and subscribersLost.",
    });
  }
  if (typeof gained !== "number") {
    unavailable.push({ metric: "new_followers", reason: "YouTube did not return subscribersGained for this day." });
  }
  if (typeof lost !== "number") {
    unavailable.push({ metric: "unfollows", reason: "YouTube did not return subscribersLost for this day." });
  }
  if (input.followerReason) unavailable.push({ metric: "followers", reason: input.followerReason });
  if (typeof metrics?.views !== "number") {
    unavailable.push({ metric: "views", reason: "YouTube did not return views for this day." });
  }
  return {
    date: input.date,
    followers: input.followers,
    newFollowers: typeof gained === "number" ? gained : null,
    unfollows: typeof lost === "number" ? lost : null,
    netGrowth: both ? gained - lost : null,
    views: typeof metrics?.views === "number" ? metrics.views : null,
    reach: null,
    impressions: null,
    profileViews: null,
    unavailable,
  };
}

export function parseYouTubeVideo(input: {
  video: Record<string, unknown>;
  analytics: Record<string, number> | null;
  analyticsError: string | null;
}): PostDraft | null {
  const postId = typeof input.video.id === "string" ? input.video.id : "";
  if (!postId) return null;
  const snippet = (input.video.snippet ?? {}) as Record<string, unknown>;
  const statistics = (input.video.statistics ?? {}) as Record<string, unknown>;
  const title = typeof snippet.title === "string" && snippet.title.trim() ? snippet.title.trim() : `YouTube ${postId}`;
  const publishedAt = typeof snippet.publishedAt === "string" ? snippet.publishedAt : "";
  const numberStat = (key: string): number | null => {
    const raw = statistics[key];
    if (typeof raw === "number") return raw;
    if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
    return null;
  };
  const unavailable: UnavailableMetric[] = [
    { metric: "reach", reason: "YouTube Analytics reports.query has no reach metric for this video." },
    { metric: "impressions", reason: "YouTube Analytics reports.query has no thumbnail impression metric for this video." },
    { metric: "saves", reason: "YouTube has no saves metric. Playlist adds were not substituted." },
  ];
  const views = numberStat("viewCount");
  const likes = numberStat("likeCount");
  const comments = numberStat("commentCount");
  if (views == null) unavailable.push({ metric: "views", reason: "YouTube did not return a public view count." });
  if (likes == null) unavailable.push({ metric: "likes", reason: "YouTube did not return a public like count." });
  if (comments == null) unavailable.push({ metric: "comments", reason: "YouTube did not return a public comment count." });

  let shares: number | null = null;
  let watchTimeSeconds: number | null = null;
  let newFollowersAttributed: number | null = null;
  const syncNotes: string[] = [
    "Format was left blank. The YouTube Data API does not label Shorts, and duration was not used as a substitute.",
  ];
  if (input.analytics && typeof input.analytics.estimatedMinutesWatched === "number") {
    watchTimeSeconds = Math.round(input.analytics.estimatedMinutesWatched * 60);
    syncNotes.push("Watch time is YouTube estimatedMinutesWatched converted to seconds.");
  } else {
    unavailable.push({
      metric: "watch_time_seconds",
      reason: input.analyticsError ?? "YouTube Analytics did not return estimatedMinutesWatched.",
    });
  }
  if (input.analytics && typeof input.analytics.shares === "number") {
    shares = input.analytics.shares;
  } else {
    unavailable.push({ metric: "shares", reason: input.analyticsError ?? "YouTube Analytics did not return shares." });
  }
  if (input.analytics && typeof input.analytics.subscribersGained === "number") {
    newFollowersAttributed = input.analytics.subscribersGained;
    syncNotes.push("New followers attributed is YouTube's video-level subscribersGained, not a share of the channel's daily change.");
  } else {
    unavailable.push({
      metric: "new_followers_attributed",
      reason:
        input.analyticsError ??
        "YouTube Analytics did not return subscribersGained for this video. Channel subscriber changes were not allocated to it.",
    });
  }

  return {
    postId,
    title: title.slice(0, 120),
    permalink: `https://www.youtube.com/watch?v=${postId}`,
    publishedAt,
    format: null,
    views,
    reach: null,
    impressions: null,
    likes,
    comments,
    shares,
    saves: null,
    watchTimeSeconds,
    newFollowersAttributed,
    unavailable,
    syncNotes,
  };
}
