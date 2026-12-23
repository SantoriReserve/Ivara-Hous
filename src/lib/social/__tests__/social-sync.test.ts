import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { SOCIAL_ACCOUNT_MAP } from "@/lib/social/accounts";
import { matchCalendarEntry } from "@/lib/social/calendar-match";
import { decryptSecret, encryptSecret, signOAuthState, verifyOAuthState } from "@/lib/social/crypto";
import { SocialHttpError, withRetry } from "@/lib/social/http";
import { parseFollowsAndUnfollows, parseInstagramMedia } from "@/lib/social/instagram-parse";
import { assertWritableProperties, planAccountSync } from "@/lib/social/plan";
import { executeSocialSync } from "@/lib/social/sync";
import { parseTikTokExport } from "@/lib/social/tiktok-export";
import { parseTikTokVideo, tiktokFollowerSnapshot } from "@/lib/social/tiktok-parse";
import { formatZonedDay, zonedStartUtc } from "@/lib/social/time";
import type { AccountMapEntry, ExistingBundle, PlatformPull, PostDraft } from "@/lib/social/types";
import { parseYouTubeVideo } from "@/lib/social/youtube-parse";

const NOW = new Date("2026-11-23T18:00:00.000Z");
const ZONE = "America/New_York";
const EMPTY: ExistingBundle = { account: null, duplicateAccounts: 0, posts: [], snapshots: [] };

function entry(id: string): AccountMapEntry {
  const found = SOCIAL_ACCOUNT_MAP.find((item) => item.id === id);
  if (!found) throw new Error(id);
  return found;
}

function post(overrides: Partial<PostDraft> = {}): PostDraft {
  return {
    postId: "17890000000000001",
    title: "Launch film",
    permalink: "https://www.instagram.com/reel/ABC123xyz/?igsh=tracking",
    publishedAt: "2026-11-22T18:00:00.000Z",
    format: "Reel",
    views: 20,
    reach: 11,
    impressions: null,
    likes: 4,
    comments: 1,
    shares: 0,
    saves: 2,
    watchTimeSeconds: null,
    newFollowersAttributed: null,
    unavailable: [{ metric: "impressions", reason: "not provided" }],
    syncNotes: [],
    ...overrides,
  };
}

function pull(posts: PostDraft[]): PlatformPull {
  return {
    handle: "@any",
    displayName: "Any",
    profileUrl: "https://www.instagram.com/any/",
    snapshots: [
      {
        ...tiktokFollowerSnapshot("2026-11-23", 100),
        views: null,
        newFollowers: null,
        unfollows: null,
        netGrowth: null,
      },
    ],
    posts,
    missingPermissions: [],
    syncNotes: [],
  };
}

describe("social time and tokens", () => {
  const previous = process.env.SOCIAL_TOKEN_ENCRYPTION_KEY;
  const previousState = process.env.SOCIAL_OAUTH_STATE_SECRET;

  beforeEach(() => {
    process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = Buffer.from("12345678901234567890123456789012").toString("base64");
    process.env.SOCIAL_OAUTH_STATE_SECRET = "state-secret";
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.SOCIAL_TOKEN_ENCRYPTION_KEY;
    else process.env.SOCIAL_TOKEN_ENCRYPTION_KEY = previous;
    if (previousState === undefined) delete process.env.SOCIAL_OAUTH_STATE_SECRET;
    else process.env.SOCIAL_OAUTH_STATE_SECRET = previousState;
  });

  it("keeps local midnight in America/New_York", () => {
    assert.equal(zonedStartUtc("2026-11-23", ZONE).toISOString(), "2026-11-23T05:00:00.000Z");
    assert.equal(zonedStartUtc("2026-07-15", ZONE).toISOString(), "2026-07-15T04:00:00.000Z");
    assert.equal(formatZonedDay(new Date("2026-11-23T04:30:00.000Z"), ZONE), "2026-11-22");
  });

  it("round-trips token ciphertext and rejects tampering", () => {
    const encrypted = encryptSecret("page-token");
    assert.equal(decryptSecret(encrypted), "page-token");
    assert.notEqual(encrypted, "page-token");
    assert.throws(() => decryptSecret(`${encrypted.slice(0, -2)}aa`), /authentication/);
  });

  it("rejects a tampered OAuth state", () => {
    const state = signOAuthState({ provider: "instagram" });
    assert.equal(verifyOAuthState(state)?.provider, "instagram");
    assert.equal(verifyOAuthState(`${state.slice(0, -3)}aaa`), null);
    assert.equal(verifyOAuthState(state, Date.now() + 60 * 60 * 1000), null);
  });
});

describe("retries", () => {
  it("retries a 429 and does not retry a 401", async () => {
    let calls = 0;
    const slept: number[] = [];
    const value = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new SocialHttpError("slow", 429, 25);
        return "ok";
      },
      { sleep: async (ms) => { slept.push(ms); } }
    );
    assert.equal(value, "ok");
    assert.deepEqual(slept, [25, 25]);

    await assert.rejects(
      () => withRetry(async () => { throw new SocialHttpError("no", 401); }, { sleep: async () => {} }),
      /no/
    );
  });
});

describe("calendar matching", () => {
  const published = post();

  it("links one exact canonical URL and only reviews a same-day guess", () => {
    const linked = matchCalendarEntry({
      brand: "Personal Brand",
      platform: "Instagram",
      post: published,
      publishedDay: "2026-11-22",
      candidates: [
        {
          pageId: "cal-1",
          title: "Film",
          project: "Personal Brand",
          platforms: ["Instagram"],
          date: "2026-11-22",
          notes: "Live: https://www.instagram.com/reel/ABC123xyz/",
          status: "Posted",
        },
      ],
    });
    assert.equal(linked.status, "linked");

    const review = matchCalendarEntry({
      brand: "Personal Brand",
      platform: "YouTube",
      post: post({ postId: "abcdefghijk", permalink: "https://www.youtube.com/watch?v=abcdefghijk" }),
      publishedDay: "2026-11-22",
      candidates: [
        {
          pageId: "cal-2",
          title: "Long video",
          project: "Personal Brand",
          platforms: ["Youtube"],
          date: "2026-11-22",
          notes: "",
          status: "Posted",
        },
      ],
    });
    assert.equal(review.status, "review");
    if (review.status === "review") assert.deepEqual(review.candidateIds, ["cal-2"]);
  });

  it("does not link a conflicting project or several same-day rows", () => {
    const conflict = matchCalendarEntry({
      brand: "IVARA HOUS",
      platform: "Instagram",
      post: published,
      publishedDay: "2026-11-22",
      candidates: [
        {
          pageId: "cal-3",
          title: "Film",
          project: "Personal Brand",
          platforms: ["Instagram"],
          date: "2026-11-22",
          notes: published.permalink ?? "",
          status: "Posted",
        },
      ],
    });
    assert.equal(conflict.status, "review");

    const several = matchCalendarEntry({
      brand: "Personal Brand",
      platform: "Instagram",
      post: post({ permalink: null, postId: "17890000000000999" }),
      publishedDay: "2026-11-22",
      candidates: [
        { pageId: "a", title: "One", project: "Personal Brand", platforms: ["Instagram"], date: "2026-11-22", notes: "", status: "Idea" },
        { pageId: "b", title: "Two", project: "Personal Brand", platforms: ["Instagram"], date: "2026-11-22", notes: "", status: "Idea" },
      ],
    });
    assert.equal(several.status, "review");
    if (several.status === "review") assert.equal(several.candidateIds.length, 2);
  });
});

describe("metric planning", () => {
  it("keeps unavailable metrics blank and preserves manual editorial data", () => {
    const planned = planAccountSync({
      entry: entry("personal-instagram"),
      externalAccountId: "ig-1",
      pull: pull([
        post(),
        post({
          postId: "manual-post",
          newFollowersAttributed: 9,
        }),
      ]),
      pullError: null,
      existing: {
        account: { pageId: "account-1", connectionStatus: "Connected" },
        duplicateAccounts: 0,
        posts: [
          {
            pageId: "manual-page",
            postId: "manual-post",
            externalAccountId: "ig-1",
            source: "Manual",
            format: "Photo",
            calendarEntryIds: ["kept"],
          },
        ],
        snapshots: [{ pageId: "snap-1", date: "2026-11-23", source: "Manual" }],
      },
      calendar: [
        {
          pageId: "cal-1",
          title: "Film",
          project: "Personal Brand",
          platforms: ["Instagram"],
          date: "2026-11-22",
          notes: "https://www.instagram.com/reel/ABC123xyz/",
          status: "Posted",
        },
      ],
      now: NOW,
      timeZone: ZONE,
      source: "API",
      mode: "write",
    });

    const posts = planned.writes.filter((write) => write.kind === "post");
    assert.equal(posts.length, 1);
    assert.equal(posts[0].action, "create");
    assert.equal(posts[0].properties["New Followers Attributed"], undefined);
    assert.equal(posts[0].properties["Watch Time Seconds"], undefined);
    assert.equal(posts[0].properties.Impressions, undefined);
    assert.equal(posts[0].properties.Notes, undefined);
    assert.equal(posts[0].properties["Content Pillar"], undefined);
    assert.deepEqual(posts[0].properties["Calendar Entry"], { relation: [{ id: "cal-1" }] });
    const snapshots = planned.writes.filter((write) => write.kind === "snapshot");
    assert.equal(snapshots.length, 0);
    assert.equal(planned.writes.some((write) => write.kind === "account"), true);
    for (const write of planned.writes) assertWritableProperties(write.properties);
  });

  it("does not infer follower changes and updates the same post on the next run", () => {
    const youtube = parseYouTubeVideo({
      video: {
        id: "abcdefghijk",
        snippet: { title: "A film", publishedAt: "2026-11-21T15:00:00.000Z" },
        statistics: { viewCount: "15", likeCount: "3", commentCount: "1" },
      },
      analytics: { estimatedMinutesWatched: 1.5, shares: 2, subscribersGained: 4 },
      analyticsError: null,
    });
    assert.ok(youtube);
    assert.equal(youtube?.format, null);
    assert.equal(youtube?.watchTimeSeconds, 90);
    assert.equal(youtube?.newFollowersAttributed, 4);
    assert.equal(youtube?.impressions, null);

    const unattributed = parseYouTubeVideo({
      video: {
        id: "zzzzzzzzzzz",
        snippet: { title: "Other", publishedAt: "2026-11-21T15:00:00.000Z" },
        statistics: { viewCount: "1", likeCount: "0", commentCount: "0" },
      },
      analytics: null,
      analyticsError: null,
    });
    assert.equal(unattributed?.newFollowersAttributed, null);
    assert.match(unattributed?.unavailable.find((item) => item.metric === "new_followers_attributed")?.reason ?? "", /not allocated/);

    const first = planAccountSync({
      entry: entry("personal-youtube"),
      externalAccountId: "channel-1",
      pull: {
        handle: "@any",
        displayName: "Any",
        profileUrl: "https://www.youtube.com/@any",
        snapshots: [{ ...tiktokFollowerSnapshot("2026-11-22", 50), followers: 50 }],
        posts: [youtube!],
        missingPermissions: [],
        syncNotes: [],
      },
      pullError: null,
      existing: EMPTY,
      calendar: [],
      now: NOW,
      timeZone: ZONE,
      source: "API",
      mode: "write",
    });
    const created = first.writes.find((write) => write.kind === "post");
    assert.equal(created?.action, "create");
    assert.deepEqual(created?.properties["New Followers Attributed"], { number: 4 });
    assert.equal(first.writes.find((write) => write.kind === "snapshot")?.properties["New Followers"], undefined);

    const second = planAccountSync({
      entry: entry("personal-youtube"),
      externalAccountId: "channel-1",
      pull: {
        handle: "@any",
        displayName: "Any",
        profileUrl: "https://www.youtube.com/@any",
        snapshots: [],
        posts: [youtube!],
        missingPermissions: [],
        syncNotes: [],
      },
      pullError: null,
      existing: {
        ...EMPTY,
        posts: [
          {
            pageId: "post-page",
            postId: "abcdefghijk",
            externalAccountId: "channel-1",
            source: "API",
            format: "Long Form",
            calendarEntryIds: ["human-link"],
          },
        ],
      },
      calendar: [],
      now: NOW,
      timeZone: ZONE,
      source: "API",
      mode: "write",
    });
    const updated = second.writes.find((write) => write.kind === "post");
    assert.equal(updated?.action, "update");
    assert.equal(updated?.pageId, "post-page");
    assert.equal(updated?.properties.Format, undefined);
    assert.equal(updated?.properties["Calendar Entry"], undefined);
    assert.equal((updated?.properties["Calendar Match"] as { select: { name: string } }).select.name, "Linked");
  });

  it("records LUU GÍA A as on hold without posts", () => {
    const planned = planAccountSync({
      entry: entry("luu-gia-a-instagram"),
      externalAccountId: "should-not-be-used",
      pull: pull([post()]),
      pullError: null,
      existing: EMPTY,
      calendar: [],
      now: NOW,
      timeZone: ZONE,
      source: "API",
      mode: "write",
    });
    assert.equal(planned.writes.some((write) => write.kind === "post"), false);
    assert.equal(planned.summary.externalAccountId, null);
    const account = planned.writes[0];
    assert.equal((account.properties["Connection Status"] as { select: { name: string } }).select.name, "Not Connected");
    assert.equal((account.properties["Sync Status"] as { select: { name: string } }).select.name, "Skipped");
  });

  it("refuses editorial fields", () => {
    assert.throws(() => assertWritableProperties({ Notes: { rich_text: [] } }), /editorial/);
  });
});

describe("platform payloads", () => {
  it("does not treat Instagram audience breakdowns as follows or unfollows", () => {
    const ambiguous = parseFollowsAndUnfollows({
      data: [
        {
          name: "follows_and_unfollows",
          total_value: {
            breakdowns: [
              {
                results: [
                  { dimension_values: ["FOLLOWER"], value: 8 },
                  { dimension_values: ["NON_FOLLOWER"], value: 2 },
                ],
              },
            ],
          },
        },
      ],
    });
    assert.equal(ambiguous.newFollowers, null);
    assert.equal(ambiguous.unfollows, null);

    const split = parseFollowsAndUnfollows({
      data: [
        {
          name: "follows_and_unfollows",
          total_value: {
            breakdowns: [
              {
                results: [
                  { dimension_values: ["FOLLOW"], value: 4 },
                  { dimension_values: ["UNFOLLOW"], value: 1 },
                ],
              },
            ],
          },
        },
      ],
    });
    assert.equal(split.newFollowers, 4);
    assert.equal(split.unfollows, 1);
  });

  it("stores Instagram media follows and leaves watch time blank", () => {
    const parsed = parseInstagramMedia({
      media: {
        id: "17890000000000001",
        caption: "Hello",
        media_type: "VIDEO",
        media_product_type: "REELS",
        permalink: "https://www.instagram.com/reel/ABC123xyz/",
        timestamp: "2026-11-22T18:00:00+0000",
        like_count: 0,
        comments_count: 1,
      },
      insights: {
        data: [
          { name: "views", values: [{ value: 12 }] },
          { name: "reach", values: [{ value: 9 }] },
          { name: "saved", values: [{ value: 2 }] },
          { name: "follows", values: [{ value: 3 }] },
          { name: "ig_reels_avg_watch_time", values: [{ value: 1400 }] },
        ],
      },
      insightError: null,
    });
    assert.equal(parsed?.format, "Reel");
    assert.equal(parsed?.likes, 0);
    assert.equal(parsed?.views, 12);
    assert.equal(parsed?.newFollowersAttributed, 3);
    assert.equal(parsed?.watchTimeSeconds, null);
    assert.equal(parsed?.impressions, null);
  });

  it("keeps TikTok gaps blank and imports only supplied export fields", () => {
    const video = parseTikTokVideo({
      id: "1234567890123456789",
      video_description: "Clip",
      create_time: Math.floor(NOW.getTime() / 1000) - 86400,
      share_url: "https://www.tiktok.com/@name/video/1234567890123456789",
      view_count: 10,
      like_count: 1,
      comment_count: 0,
      share_count: 2,
    });
    assert.equal(video?.newFollowersAttributed, null);
    assert.equal(video?.reach, null);
    assert.equal(video?.saves, null);

    const imported = parseTikTokExport({
      now: NOW,
      timeZone: ZONE,
      postRefreshDays: 30,
      body: JSON.stringify({
        Video: {
          Videos: {
            VideoList: [
              { Date: "2026-11-20 15:04:05", Link: "https://www.tiktok.com/@name/video/1234567890123456789", Likes: "10" },
              { Date: "2026-01-01 00:00:00", Link: "https://www.tiktok.com/@name/video/999", Likes: "1" },
            ],
          },
        },
      }),
    });
    assert.equal(imported.pull.posts.length, 1);
    assert.equal(imported.pull.posts[0].likes, 10);
    assert.equal(imported.pull.posts[0].views, null);
    assert.equal(imported.skipped.length, 1);

    const zeros = parseTikTokExport({
      now: NOW,
      timeZone: ZONE,
      postRefreshDays: 30,
      body: JSON.stringify({
        exportedAt: "2026-11-23T12:00:00Z",
        account: { handle: "name", followers: 80 },
        videos: [{ id: "555", publishedAt: "2026-11-22T12:00:00Z", url: "https://www.tiktok.com/@name/video/555", views: 0, likes: 1, comments: 0, shares: 0 }],
      }),
    });
    assert.equal(zeros.pull.posts[0].views, 0);
    assert.equal(zeros.pull.snapshots[0].followers, 80);
    assert.equal(zeros.pull.snapshots[0].newFollowers, null);
    assert.equal(zeros.pull.snapshots[0].netGrowth, null);
  });
});

describe("sync execution", () => {
  it("plans without fetching or writing, and isolates a later account failure", async () => {
    let pulls = 0;
    const plan = await executeSocialSync({
      mode: "plan",
      now: NOW,
      timeZone: ZONE,
      accounts: SOCIAL_ACCOUNT_MAP,
      bindings: [],
      loadPull: async () => {
        pulls += 1;
        throw new Error("should not pull");
      },
      loadExisting: async () => EMPTY,
      loadCalendar: async () => [],
      ensureSchema: async () => {
        throw new Error("should not alter schema");
      },
      write: async () => {
        throw new Error("should not write");
      },
    });
    assert.equal(pulls, 0);
    assert.equal(plan.wrote, false);
    assert.equal(plan.accounts.find((account) => account.mapId === "luu-gia-a-instagram")?.outcome, "skipped");
    assert.equal(plan.accounts.find((account) => account.mapId === "personal-instagram")?.outcome, "unbound");

    const writes: string[] = [];
    const report = await executeSocialSync({
      mode: "write",
      now: NOW,
      timeZone: ZONE,
      accounts: [entry("personal-instagram"), entry("ivara-hous-instagram")],
      bindings: [
        { mapId: "personal-instagram", provider: "instagram", externalAccountId: "ig-1" },
        { mapId: "ivara-hous-instagram", provider: "instagram", externalAccountId: "ig-2" },
      ],
      loadPull: async (account) => {
        if (account.id === "personal-instagram") throw new SocialHttpError("expired", 401);
        return pull([post({ postId: "ivara-post" })]);
      },
      loadExisting: async () => EMPTY,
      loadCalendar: async () => [],
      ensureSchema: async () => {
        writes.push("schema");
      },
      write: async () => {
        writes.push("write");
      },
    });
    assert.deepEqual(writes, ["schema", "write"]);
    assert.equal(report.accounts[0].outcome, "error");
    assert.equal(report.accounts[1].outcome, "synced");
    assert.equal(report.wrote, true);
  });

  it("does not write Notion during a live preview", async () => {
    let wrote = 0;
    const report = await executeSocialSync({
      mode: "live-preview",
      now: NOW,
      timeZone: ZONE,
      accounts: [entry("personal-instagram")],
      bindings: [{ mapId: "personal-instagram", provider: "instagram", externalAccountId: "ig-1" }],
      loadPull: async () => pull([post()]),
      loadExisting: async () => EMPTY,
      loadCalendar: async () => [],
      ensureSchema: async () => {
        throw new Error("preview must not change schema");
      },
      write: async () => {
        wrote += 1;
      },
    });
    assert.equal(wrote, 0);
    assert.equal(report.wrote, false);
    assert.ok(report.writes > 0);
  });
});
