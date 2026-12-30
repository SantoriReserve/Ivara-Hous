import { GRAPH_VERSION } from "@/lib/social/config";
import {
  applyAccountInsight,
  emptyDaySnapshot,
  parseFollowsAndUnfollows,
  parseInstagramMedia,
  parseInstagramProfile,
} from "@/lib/social/instagram-parse";
import { SocialHttpError, assertOk, graphErrorMessage, type SocialRequest } from "@/lib/social/http";
import type { PlatformPull } from "@/lib/social/types";
import { addCivilDays, completedLocalDays, formatZonedDay, withinHours, zonedStartUtc } from "@/lib/social/time";

const MEDIA_FIELDS = "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count";

async function graphGet(request: SocialRequest, url: string, token: string): Promise<unknown> {
  const response = await request({
    url,
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = assertOk(response, "Instagram");
  const message = graphErrorMessage(json);
  if (message) throw new SocialHttpError(message, response.status || 400);
  return json;
}

async function optionalGraph(request: SocialRequest, url: string, token: string): Promise<{ json: unknown | null; error: string | null }> {
  try {
    return { json: await graphGet(request, url, token), error: null };
  } catch (error) {
    return { json: null, error: error instanceof Error ? error.message : "Instagram request failed." };
  }
}

function mediaMetrics(productType: string | null): string {
  const product = (productType ?? "").toUpperCase();
  if (product === "STORY") return "views,reach,shares,follows";
  if (product === "REELS") return "views,reach,saved,shares,likes,comments,follows";
  return "views,reach,saved,shares,likes,comments,follows";
}

export async function pullInstagram(input: {
  igUserId: string;
  accessToken: string;
  now: Date;
  timeZone: string;
  postRefreshDays: number;
  snapshotLookbackDays: number;
  request: SocialRequest;
}): Promise<PlatformPull> {
  const base = `https://graph.facebook.com/${GRAPH_VERSION}`;
  const profile = parseInstagramProfile(
    await graphGet(input.request, `${base}/${input.igUserId}?fields=id,username,name,followers_count`, input.accessToken)
  );
  const days = completedLocalDays(input.now, input.timeZone, input.snapshotLookbackDays);
  const today = formatZonedDay(input.now, input.timeZone);
  const snapshots = days.map((date) => emptyDaySnapshot(date));
  snapshots.push(emptyDaySnapshot(today));
  const todaySnapshot = snapshots[snapshots.length - 1];
  if (profile.followers == null) {
    todaySnapshot.unavailable.push({
      metric: "followers",
      reason: "Instagram did not return followers_count.",
    });
  } else {
    todaySnapshot.followers = profile.followers;
  }
  todaySnapshot.unavailable.push(
    { metric: "new_followers", reason: "Today is incomplete. Follows and unfollows are requested for completed days only." },
    { metric: "unfollows", reason: "Today is incomplete. Follows and unfollows are requested for completed days only." },
    { metric: "net_growth", reason: "Net growth is stored only when Instagram returns both follows and unfollows." },
    { metric: "views", reason: "Today is incomplete. Views are requested for completed days only." },
    { metric: "reach", reason: "Today is incomplete. Reach is requested for completed days only." },
    { metric: "impressions", reason: "Instagram deprecated impressions. Views are stored when a completed day returns them." },
    { metric: "profile_views", reason: "Today is incomplete. profile_views is requested for completed days only." }
  );

  for (const snapshot of snapshots.slice(0, -1)) {
    const since = Math.floor(zonedStartUtc(snapshot.date, input.timeZone).getTime() / 1000);
    const until = Math.floor(zonedStartUtc(addCivilDays(snapshot.date, 1), input.timeZone).getTime() / 1000);
    const query = `period=day&metric_type=total_value&since=${since}&until=${until}`;
    for (const metric of ["views", "reach", "profile_views"] as const) {
      const result = await optionalGraph(
        input.request,
        `${base}/${input.igUserId}/insights?metric=${metric}&${query}`,
        input.accessToken
      );
      applyAccountInsight(snapshot, metric, result.json, result.error);
    }
    snapshot.unavailable.push({
      metric: "impressions",
      reason: "Instagram deprecated impressions. Views are stored when the API returns them.",
    });
    const follows = await optionalGraph(
      input.request,
      `${base}/${input.igUserId}/insights?metric=follows_and_unfollows&breakdown=follow_type&${query}`,
      input.accessToken
    );
    if (follows.error || !follows.json) {
      snapshot.unavailable.push({
        metric: "new_followers",
        reason: follows.error ?? "Instagram did not return follows_and_unfollows.",
      });
      snapshot.unavailable.push({
        metric: "unfollows",
        reason: follows.error ?? "Instagram did not return follows_and_unfollows.",
      });
      snapshot.unavailable.push({
        metric: "net_growth",
        reason: "Net growth needs both follows and unfollows from Instagram.",
      });
    } else {
      const parsed = parseFollowsAndUnfollows(follows.json);
      snapshot.newFollowers = parsed.newFollowers;
      snapshot.unfollows = parsed.unfollows;
      snapshot.netGrowth =
        parsed.newFollowers != null && parsed.unfollows != null ? parsed.newFollowers - parsed.unfollows : null;
      if (parsed.reason) {
        snapshot.unavailable.push({ metric: "new_followers", reason: parsed.reason });
        snapshot.unavailable.push({ metric: "unfollows", reason: parsed.reason });
        snapshot.unavailable.push({ metric: "net_growth", reason: parsed.reason });
      }
    }
  }

  const sinceMedia = Math.floor(input.now.getTime() / 1000 - input.postRefreshDays * 24 * 60 * 60);
  const posts = [];
  for (const edge of ["media", "stories"] as const) {
    let next: string | null = `${base}/${input.igUserId}/${edge}?fields=${MEDIA_FIELDS}&since=${sinceMedia}&limit=50`;
    let pages = 0;
    while (next && pages < 10) {
      pages += 1;
      const result = await optionalGraph(input.request, next, input.accessToken);
      if (result.error || !result.json) {
        if (edge === "stories") {
          todaySnapshot.unavailable.push({
            metric: "stories",
            reason: result.error ?? "Instagram stories could not be read.",
          });
        } else {
          throw new SocialHttpError(result.error ?? "Instagram media could not be read.", 502);
        }
        break;
      }
      const body = result.json as { data?: Record<string, unknown>[]; paging?: { next?: string } };
      for (const media of body.data ?? []) {
        const timestamp = typeof media.timestamp === "string" ? media.timestamp : "";
        if (!withinHours(timestamp, input.now, input.postRefreshDays)) continue;
        const product = typeof media.media_product_type === "string" ? media.media_product_type : null;
        const mediaId = typeof media.id === "string" ? media.id : "";
        const insights = mediaId
          ? await optionalGraph(
              input.request,
              `${base}/${mediaId}/insights?metric=${mediaMetrics(product)}`,
              input.accessToken
            )
          : { json: null, error: "Instagram media had no ID." };
        const post = parseInstagramMedia({
          media,
          insights: insights.json,
          insightError: insights.error,
        });
        if (post?.publishedAt) posts.push(post);
      }
      next = body.paging?.next ?? null;
    }
  }

  return {
    handle: profile.handle,
    displayName: profile.displayName,
    profileUrl: profile.profileUrl,
    snapshots,
    posts,
    missingPermissions: [],
    syncNotes: [
      "Instagram professional account via the Meta Graph API.",
      "Per-post follower attribution is stored only when the media follows metric is present.",
    ],
  };
}
