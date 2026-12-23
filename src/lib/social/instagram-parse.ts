import type { AccountSnapshotDraft, PostDraft, PostFormat, UnavailableMetric } from "@/lib/social/types";

type InsightRow = {
  name?: string;
  values?: { value?: unknown }[];
  total_value?: {
    value?: unknown;
    breakdowns?: {
      dimension_keys?: string[];
      results?: { dimension_values?: string[]; value?: unknown }[];
    }[];
  };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function insightRows(payload: unknown): InsightRow[] {
  const record = asRecord(payload);
  const data = record?.data;
  return Array.isArray(data) ? (data as InsightRow[]) : [];
}

export function insightNumber(payload: unknown, metric: string): number | "empty" | "absent" {
  const row = insightRows(payload).find((item) => item.name === metric);
  if (!row) return "absent";
  if (typeof row.total_value?.value === "number") return row.total_value.value;
  const values = row.values ?? [];
  if (values.length === 0) return "empty";
  const value = values[values.length - 1]?.value;
  return typeof value === "number" ? value : "empty";
}

const FOLLOW = new Set(["FOLLOW", "FOLLOWS", "FOLLOWING"]);
const UNFOLLOW = new Set(["UNFOLLOW", "UNFOLLOWS", "UNFOLLOWED"]);

export function parseFollowsAndUnfollows(payload: unknown): {
  newFollowers: number | null;
  unfollows: number | null;
  reason: string | null;
} {
  const row = insightRows(payload).find((item) => item.name === "follows_and_unfollows");
  if (!row) {
    return {
      newFollowers: null,
      unfollows: null,
      reason: "Instagram returned no follows_and_unfollows data for this day.",
    };
  }
  const results = row.total_value?.breakdowns?.flatMap((breakdown) => breakdown.results ?? []) ?? [];
  const labels = results.map((result) => (result.dimension_values?.[0] ?? "").toUpperCase());
  if (labels.length > 0 && labels.every((label) => label === "FOLLOWER" || label === "NON_FOLLOWER")) {
    return {
      newFollowers: null,
      unfollows: null,
      reason:
        "Instagram follows_and_unfollows used FOLLOWER and NON_FOLLOWER, which does not identify follows versus unfollows.",
    };
  }
  let follows: number | null = null;
  let unfollows: number | null = null;
  for (const result of results) {
    const label = (result.dimension_values?.[0] ?? "").toUpperCase();
    if (typeof result.value !== "number") continue;
    if (FOLLOW.has(label)) follows = result.value;
    if (UNFOLLOW.has(label)) unfollows = result.value;
  }
  if (follows != null && unfollows != null) {
    return { newFollowers: follows, unfollows, reason: null };
  }
  return {
    newFollowers: null,
    unfollows: null,
    reason:
      "Instagram returned follows_and_unfollows without a follows versus unfollows breakdown. The combined total was not stored.",
  };
}

export function parseInstagramProfile(payload: unknown): {
  id: string;
  handle: string | null;
  displayName: string | null;
  followers: number | null;
  profileUrl: string | null;
} {
  const record = asRecord(payload) ?? {};
  const username = typeof record.username === "string" ? record.username : null;
  return {
    id: typeof record.id === "string" ? record.id : "",
    handle: username ? `@${username.replace(/^@/, "")}` : null,
    displayName: typeof record.name === "string" ? record.name : null,
    followers: typeof record.followers_count === "number" ? record.followers_count : null,
    profileUrl: username ? `https://www.instagram.com/${username.replace(/^@/, "")}/` : null,
  };
}

export function instagramFormat(mediaType: string | null, productType: string | null): PostFormat | null {
  const product = (productType ?? "").toUpperCase();
  const media = (mediaType ?? "").toUpperCase();
  if (product === "STORY") return "Story";
  if (product === "REELS") return "Reel";
  if (media === "CAROUSEL_ALBUM") return "Carousel";
  if (media === "IMAGE") return "Photo";
  if (media === "VIDEO") return "Video";
  return null;
}

function metricOrUnavailable(
  metrics: Map<string, number | "empty" | "absent">,
  key: string,
  label: string,
  reason: string
): { value: number | null; unavailable: UnavailableMetric[] } {
  const value = metrics.get(key);
  if (typeof value === "number") return { value, unavailable: [] };
  return { value: null, unavailable: [{ metric: label, reason }] };
}

export function parseInstagramMedia(input: {
  media: Record<string, unknown>;
  insights: unknown | null;
  insightError: string | null;
}): PostDraft | null {
  const postId = typeof input.media.id === "string" ? input.media.id : "";
  if (!postId) return null;
  const caption = typeof input.media.caption === "string" ? input.media.caption.trim() : "";
  const product = typeof input.media.media_product_type === "string" ? input.media.media_product_type : null;
  const mediaType = typeof input.media.media_type === "string" ? input.media.media_type : null;
  const format = instagramFormat(mediaType, product);
  const metrics = new Map<string, number | "empty" | "absent">();
  if (input.insights) {
    for (const name of ["views", "reach", "saved", "shares", "likes", "comments", "follows"]) {
      metrics.set(name, insightNumber(input.insights, name));
    }
  }
  const unavailable: UnavailableMetric[] = [];
  const views = metricOrUnavailable(
    metrics,
    "views",
    "views",
    input.insightError ?? "Instagram did not return views for this media."
  );
  const reach = metricOrUnavailable(
    metrics,
    "reach",
    "reach",
    input.insightError ?? "Instagram did not return reach for this media."
  );
  const saves = metricOrUnavailable(
    metrics,
    "saved",
    "saves",
    input.insightError ?? "Instagram did not return saves for this media."
  );
  const shares = metricOrUnavailable(
    metrics,
    "shares",
    "shares",
    input.insightError ?? "Instagram did not return shares for this media."
  );
  unavailable.push(...views.unavailable, ...reach.unavailable, ...saves.unavailable, ...shares.unavailable);

  const likesInsight = metrics.get("likes");
  const commentsInsight = metrics.get("comments");
  const likes =
    typeof likesInsight === "number"
      ? likesInsight
      : typeof input.media.like_count === "number"
        ? input.media.like_count
        : null;
  const comments =
    typeof commentsInsight === "number"
      ? commentsInsight
      : typeof input.media.comments_count === "number"
        ? input.media.comments_count
        : null;
  if (likes == null) unavailable.push({ metric: "likes", reason: "Instagram did not return likes for this media." });
  if (comments == null) {
    unavailable.push({ metric: "comments", reason: "Instagram did not return comments for this media." });
  }

  const follows = metrics.get("follows");
  const newFollowersAttributed = typeof follows === "number" ? follows : null;
  if (newFollowersAttributed == null) {
    unavailable.push({
      metric: "new_followers_attributed",
      reason: "Instagram did not return the media follows metric. Daily account follower changes were not allocated to this post.",
    });
  }

  unavailable.push(
    {
      metric: "impressions",
      reason: "Instagram deprecated impressions. Views are stored separately when the API returns them.",
    },
    {
      metric: "watch_time_seconds",
      reason:
        "Instagram Reel watch time was not stored. Average watch time is not total watch time, and Meta does not document the unit of ig_reels_video_view_total_time.",
    }
  );

  const publishedAt = typeof input.media.timestamp === "string" ? input.media.timestamp : "";
  return {
    postId,
    title: caption.slice(0, 120) || `${format ?? "Instagram"} ${postId}`,
    permalink: typeof input.media.permalink === "string" ? input.media.permalink : null,
    publishedAt,
    format,
    views: views.value,
    reach: reach.value,
    impressions: null,
    likes,
    comments,
    shares: shares.value,
    saves: saves.value,
    watchTimeSeconds: null,
    newFollowersAttributed,
    unavailable,
    syncNotes: [],
  };
}

export function emptyDaySnapshot(date: string, extras: UnavailableMetric[] = []): AccountSnapshotDraft {
  return {
    date,
    followers: null,
    newFollowers: null,
    unfollows: null,
    netGrowth: null,
    views: null,
    reach: null,
    impressions: null,
    profileViews: null,
    unavailable: extras,
  };
}

export function applyAccountInsight(
  snapshot: AccountSnapshotDraft,
  metric: "views" | "reach" | "profile_views",
  payload: unknown,
  error: string | null
): void {
  const label = metric === "profile_views" ? "profile_views" : metric;
  if (error) {
    snapshot.unavailable.push({ metric: label, reason: error });
    return;
  }
  const value = insightNumber(payload, metric);
  if (typeof value === "number") {
    if (metric === "views") snapshot.views = value;
    if (metric === "reach") snapshot.reach = value;
    if (metric === "profile_views") snapshot.profileViews = value;
    return;
  }
  snapshot.unavailable.push({
    metric: label,
    reason:
      metric === "profile_views"
        ? "Instagram did not return profile_views. profile_links_taps is a different metric and was not substituted."
        : `Instagram did not return ${metric} for this day.`,
  });
}
