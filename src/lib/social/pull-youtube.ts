import { assertOk, graphErrorMessage, SocialHttpError, type SocialRequest } from "@/lib/social/http";
import type { PlatformPull } from "@/lib/social/types";
import { addCivilDays, completedLocalDays, withinHours } from "@/lib/social/time";
import { parseYouTubeVideo, youtubeDayRows, youtubeSnapshot, youtubeTotalRow } from "@/lib/social/youtube-parse";

async function googleGet(request: SocialRequest, url: string, token: string, context: string): Promise<unknown> {
  const response = await request({ url, headers: { Authorization: `Bearer ${token}` } });
  const json = assertOk(response, context);
  const message = graphErrorMessage(json);
  if (message) throw new SocialHttpError(`${context}: ${message}`, response.status || 400);
  return json;
}

export async function pullYouTube(input: {
  accessToken: string;
  now: Date;
  timeZone: string;
  postRefreshDays: number;
  snapshotLookbackDays: number;
  request: SocialRequest;
}): Promise<PlatformPull> {
  const channelJson = (await googleGet(
    input.request,
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true",
    input.accessToken,
    "YouTube"
  )) as { items?: Record<string, unknown>[] };
  const channel = channelJson.items?.[0];
  if (!channel || typeof channel.id !== "string") {
    throw new SocialHttpError("YouTube did not return a channel for this authorization.", 404);
  }
  const snippet = (channel.snippet ?? {}) as Record<string, unknown>;
  const statistics = (channel.statistics ?? {}) as Record<string, unknown>;
  const hidden = statistics.hiddenSubscriberCount === true;
  const followers = hidden
    ? null
    : typeof statistics.subscriberCount === "string" && Number.isFinite(Number(statistics.subscriberCount))
      ? Number(statistics.subscriberCount)
      : null;
  const followerReason = hidden
    ? "YouTube hid this channel's subscriber count."
    : followers == null
      ? "YouTube did not return subscriberCount."
      : null;
  const customUrl = typeof snippet.customUrl === "string" ? snippet.customUrl : null;
  const days = completedLocalDays(input.now, input.timeZone, input.snapshotLookbackDays);
  const start = days[0];
  const end = days[days.length - 1] ?? addCivilDays(start, 0);
  let analyticsError: string | null = null;
  let dayRows: { date: string; metrics: Record<string, number> }[] = [];
  try {
    const report = await googleGet(
      input.request,
      `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==${channel.id}&startDate=${start}&endDate=${end}&dimensions=day&metrics=views,estimatedMinutesWatched,subscribersGained,subscribersLost,likes,comments,shares`,
      input.accessToken,
      "YouTube Analytics"
    );
    dayRows = youtubeDayRows(report);
  } catch (error) {
    analyticsError = error instanceof Error ? error.message : "YouTube Analytics request failed.";
  }

  const today = addCivilDays(end, 1);
  const snapshots = [today, ...days].map((date) => {
    const row = dayRows.find((item) => item.date === date);
    return youtubeSnapshot({
      date,
      metrics: row?.metrics ?? null,
      followers: date === today ? followers : null,
      followerReason: date === today ? followerReason : "Follower count is a point-in-time reading and was stored on today's snapshot only.",
    });
  });
  if (analyticsError) {
    for (const snapshot of snapshots) {
      snapshot.unavailable.push({ metric: "youtube_analytics", reason: analyticsError });
    }
  }

  const content = (channel.contentDetails ?? {}) as { relatedPlaylists?: { uploads?: string } };
  const uploads = content.relatedPlaylists?.uploads;
  const videoIds: string[] = [];
  if (uploads) {
    let pageToken = "";
    let quietPages = 0;
    for (let page = 0; page < 10 && quietPages < 2; page += 1) {
      const list = (await googleGet(
        input.request,
        `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}${pageToken ? `&pageToken=${pageToken}` : ""}`,
        input.accessToken,
        "YouTube"
      )) as {
        items?: { contentDetails?: { videoId?: string; videoPublishedAt?: string } }[];
        nextPageToken?: string;
      };
      let fresh = 0;
      for (const item of list.items ?? []) {
        const published = item.contentDetails?.videoPublishedAt;
        const id = item.contentDetails?.videoId;
        if (!id || !published || !withinHours(published, input.now, input.postRefreshDays)) continue;
        fresh += 1;
        videoIds.push(id);
      }
      quietPages = fresh === 0 ? quietPages + 1 : 0;
      if (!list.nextPageToken) break;
      pageToken = list.nextPageToken;
    }
  }

  const videos: Record<string, unknown>[] = [];
  for (let index = 0; index < videoIds.length; index += 50) {
    const ids = videoIds.slice(index, index + 50).join(",");
    const listed = (await googleGet(
      input.request,
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${ids}`,
      input.accessToken,
      "YouTube"
    )) as { items?: Record<string, unknown>[] };
    videos.push(...(listed.items ?? []));
  }

  const posts = [];
  for (const video of videos) {
    const id = typeof video.id === "string" ? video.id : "";
    let analytics: Record<string, number> | null = null;
    let videoAnalyticsError = analyticsError;
    if (!analyticsError && id) {
      const published = ((video.snippet ?? {}) as { publishedAt?: string }).publishedAt?.slice(0, 10);
      try {
        const report = await googleGet(
          input.request,
          `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==${channel.id}&startDate=${published ?? start}&endDate=${end}&filters=video==${id}&metrics=estimatedMinutesWatched,shares,subscribersGained,subscribersLost`,
          input.accessToken,
          "YouTube Analytics"
        );
        analytics = youtubeTotalRow(report);
      } catch (error) {
        videoAnalyticsError = error instanceof Error ? error.message : "YouTube Analytics video query failed.";
      }
    }
    const post = parseYouTubeVideo({ video, analytics, analyticsError: videoAnalyticsError });
    if (post?.publishedAt && withinHours(post.publishedAt, input.now, input.postRefreshDays)) posts.push(post);
  }

  return {
    handle: customUrl,
    displayName: typeof snippet.title === "string" ? snippet.title : null,
    profileUrl: customUrl
      ? `https://www.youtube.com/${customUrl.startsWith("@") ? customUrl : `@${customUrl}`}`
      : `https://www.youtube.com/channel/${channel.id}`,
    snapshots,
    posts,
    missingPermissions: analyticsError ? ["yt-analytics.readonly"] : [],
    syncNotes: [
      "YouTube Data API and YouTube Analytics API.",
      "Shorts are ingested as videos. Format is blank because the API does not label Shorts.",
    ],
  };
}
