import { assertOk, SocialHttpError, type SocialRequest } from "@/lib/social/http";
import { parseTikTokUser, parseTikTokVideo, tiktokFollowerSnapshot } from "@/lib/social/tiktok-parse";
import type { PlatformPull } from "@/lib/social/types";
import { formatZonedDay, withinHours } from "@/lib/social/time";

const VIDEO_FIELDS = "id,title,video_description,create_time,share_url,like_count,comment_count,share_count,view_count";

export async function pullTikTok(input: {
  accessToken: string;
  now: Date;
  timeZone: string;
  postRefreshDays: number;
  request: SocialRequest;
}): Promise<PlatformPull> {
  const userResponse = await input.request({
    url: "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,profile_deep_link,follower_count",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });
  const userJson = assertOk(userResponse, "TikTok");
  const error = (userJson as { error?: { code?: string; message?: string } }).error;
  if (error?.code && error.code !== "ok") {
    throw new SocialHttpError(`TikTok: ${error.message ?? error.code}`, userResponse.status || 400);
  }
  const user = parseTikTokUser(userJson);
  const missing: string[] = [];
  if (user.followers == null) missing.push("user.info.stats");
  if (!user.handle) missing.push("user.info.profile");

  const posts = [];
  let cursor: number | null = null;
  for (let page = 0; page < 10; page += 1) {
    const response = await input.request({
      url: `https://open.tiktokapis.com/v2/video/list/?fields=${VIDEO_FIELDS}`,
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(cursor == null ? { max_count: 20 } : { max_count: 20, cursor }),
    });
    const json = assertOk(response, "TikTok") as {
      data?: { videos?: Record<string, unknown>[]; cursor?: number; has_more?: boolean };
      error?: { code?: string; message?: string };
    };
    if (json.error?.code && json.error.code !== "ok") {
      throw new SocialHttpError(`TikTok: ${json.error.message ?? json.error.code}`, response.status || 400);
    }
    let older = 0;
    for (const video of json.data?.videos ?? []) {
      const post = parseTikTokVideo(video);
      if (!post?.publishedAt || !withinHours(post.publishedAt, input.now, input.postRefreshDays)) {
        older += 1;
        continue;
      }
      posts.push(post);
    }
    if (!json.data?.has_more || older > 0) break;
    cursor = json.data.cursor ?? null;
    if (cursor == null) break;
  }

  return {
    handle: user.handle,
    displayName: user.displayName,
    profileUrl: user.profileUrl,
    snapshots: [tiktokFollowerSnapshot(formatZonedDay(input.now, input.timeZone), user.followers)],
    posts,
    missingPermissions: missing,
    syncNotes: [
      "TikTok Display API. Daily follows, unfollows, reach, impressions, saves, and watch time are not provided and were left blank.",
    ],
  };
}
