import type { AccountSnapshotDraft, PostDraft, UnavailableMetric } from "@/lib/social/types";

const VIDEO_GAPS: UnavailableMetric[] = [
  { metric: "reach", reason: "TikTok Display API does not provide reach." },
  { metric: "impressions", reason: "TikTok Display API does not provide impressions." },
  { metric: "saves", reason: "TikTok Display API does not provide saves." },
  { metric: "watch_time_seconds", reason: "TikTok Display API does not provide watch time." },
  {
    metric: "new_followers_attributed",
    reason: "TikTok Display API does not provide per-video follower attribution. Daily follower changes were not allocated.",
  },
];

const ACCOUNT_GAPS: UnavailableMetric[] = [
  { metric: "new_followers", reason: "TikTok Display API does not provide daily follows. Snapshot deltas were not used." },
  { metric: "unfollows", reason: "TikTok Display API does not provide daily unfollows. Snapshot deltas were not used." },
  { metric: "net_growth", reason: "Net growth was not derived from successive follower totals." },
  { metric: "views", reason: "TikTok Display API does not provide account-level daily views." },
  { metric: "reach", reason: "TikTok Display API does not provide reach." },
  { metric: "impressions", reason: "TikTok Display API does not provide impressions." },
  { metric: "profile_views", reason: "TikTok Display API does not provide profile views." },
];

function numberField(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === "number" ? value : null;
}

export function parseTikTokUser(payload: unknown): {
  openId: string;
  handle: string | null;
  displayName: string | null;
  profileUrl: string | null;
  followers: number | null;
} {
  const root = (payload ?? {}) as { data?: { user?: Record<string, unknown> } };
  const user = root.data?.user ?? {};
  const username = typeof user.username === "string" ? user.username.replace(/^@/, "") : null;
  return {
    openId: typeof user.open_id === "string" ? user.open_id : "",
    handle: username ? `@${username}` : null,
    displayName: typeof user.display_name === "string" ? user.display_name : null,
    profileUrl:
      typeof user.profile_deep_link === "string"
        ? user.profile_deep_link
        : username
          ? `https://www.tiktok.com/@${username}`
          : null,
    followers: numberField(user, "follower_count"),
  };
}

export function parseTikTokVideo(video: Record<string, unknown>): PostDraft | null {
  const postId = typeof video.id === "string" ? video.id : "";
  if (!postId) return null;
  const description = typeof video.video_description === "string" ? video.video_description.trim() : "";
  const title = typeof video.title === "string" && video.title.trim() ? video.title.trim() : description;
  const created = typeof video.create_time === "number" ? new Date(video.create_time * 1000).toISOString() : "";
  const unavailable = [...VIDEO_GAPS];
  const views = numberField(video, "view_count");
  const likes = numberField(video, "like_count");
  const comments = numberField(video, "comment_count");
  const shares = numberField(video, "share_count");
  if (views == null) unavailable.push({ metric: "views", reason: "TikTok did not return view_count." });
  if (likes == null) unavailable.push({ metric: "likes", reason: "TikTok did not return like_count." });
  if (comments == null) unavailable.push({ metric: "comments", reason: "TikTok did not return comment_count." });
  if (shares == null) unavailable.push({ metric: "shares", reason: "TikTok did not return share_count." });
  return {
    postId,
    title: (title || `TikTok ${postId}`).slice(0, 120),
    permalink: typeof video.share_url === "string" ? video.share_url : null,
    publishedAt: created,
    format: "Video",
    views,
    reach: null,
    impressions: null,
    likes,
    comments,
    shares,
    saves: null,
    watchTimeSeconds: null,
    newFollowersAttributed: null,
    unavailable,
    syncNotes: ["TikTok Display API integration. Metrics the API does not return were left blank."],
  };
}

export function tiktokFollowerSnapshot(date: string, followers: number | null): AccountSnapshotDraft {
  return {
    date,
    followers,
    newFollowers: null,
    unfollows: null,
    netGrowth: null,
    views: null,
    reach: null,
    impressions: null,
    profileViews: null,
    unavailable: [
      ...ACCOUNT_GAPS,
      ...(followers == null
        ? [{ metric: "followers", reason: "TikTok did not return follower_count. user.info.stats may be missing." }]
        : []),
    ],
  };
}
