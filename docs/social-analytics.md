# Social Tracker sync

Private sync of authorized Instagram, TikTok, and YouTube analytics into the existing Notion Social Tracker. The app reads the editorial calendar and may set a post relation when a post ID or canonical URL matches. It does not edit calendar rows, captions, pillars, or other editorial fields.

No account is connected and no analytics are syncing until the steps below succeed against a real authorization. A dry run does not prove that a platform accepted the token.

## Architecture

The existing Next.js app on Vercel owns the job.

- OAuth callbacks at `/api/social/oauth/{instagram|youtube|tiktok}/{start|callback}` exchange official codes on the server.
- Tokens are encrypted with AES-256-GCM and stored in Supabase. The browser, Notion, and git never receive them.
- A daily Vercel cron calls `GET /api/social/sync` at 12:00 UTC. It returns without writing while `SOCIAL_SYNC_ENABLED` is not `true`.
- Notion writes go through the official API, version `2025-09-03`, to the existing data sources. The first live sync adds only the sync properties listed below.
- Stable post identity is platform + external account ID + post ID. Running the job again updates that row.
- Posts published within `SOCIAL_POST_REFRESH_DAYS` (default 30) are refreshed. Snapshot days default to the last 7 completed days, plus a point-in-time follower count for today when the API provides one.

LUU GÍA A is on hold. The job records that status and does not request posts for it.

## Cost and approval

No Metricool or Make subscription is required.

| Piece | Cost | Gate |
| --- | --- | --- |
| Notion API | Included with an internal integration | Share the Social Tracker page with the integration |
| Supabase | Existing project; four private tables | Apply migration 018 |
| Vercel cron | Included on the current project | Hobby function timeouts can cut a long sync short. Use `scripts/social-sync.mts` or a plan with a longer timeout if a run is killed |
| Meta Instagram | Free Graph API | Professional account linked to a Facebook Page, plus app review for `instagram_manage_insights` if the app is in Live mode |
| YouTube | Free Data API and Analytics API | OAuth consent and the default 10,000 unit daily quota |
| TikTok | Free Display API after approval | Login Kit review. Until then the integration is explicitly pending and accepts an export file |

TikTok Display API returns follower count and public video views, likes, comments, and shares. It does not return daily follows, unfollows, reach, impressions, saves, or watch time. Those cells stay blank. The job does not invent them from snapshot deltas.

YouTube thumbnail impressions live on the Reporting API bulk files, which this job does not download. Reach and impressions stay blank. Watch time is `estimatedMinutesWatched` converted to seconds. `subscribersGained` on a video is stored as new followers attributed because YouTube reports it for that video. A channel's daily subscriber change is never split across posts.

Instagram impressions were deprecated. Views are stored when Meta returns `views`. Media `follows` is stored as new followers attributed. Average Reel watch time is not copied into total watch time, because that would be a different metric and Meta does not document the total-time unit.

## Notion properties added on the first live sync

These are added only when missing. Nothing is deleted.

Accounts, posts, and snapshots:

- External Account ID
- Sync Status
- Unavailable Metrics
- Sync Notes

Posts also receive Calendar Match (`Linked`, `Needs Review`, `Unmatched`).

`Notes` and `Content Pillar` are never written. An existing calendar relation is kept. A same-day brand and platform match is flagged for review and is not linked. Manual rows (`Source = Manual`) are not overwritten.

## Setup

1. In Notion, create an internal integration and share the Social Tracker page with it. Copy the token into `NOTION_API_KEY`. Do not paste it into a Notion page.

2. Generate an encryption key and put it only in `.env.local` and the Vercel project:

   ```bash
   openssl rand -base64 32
   ```

   Set `SOCIAL_TOKEN_ENCRYPTION_KEY` to that value. Optionally set a separate `SOCIAL_OAUTH_STATE_SECRET`.

3. Apply `supabase/migrations/018_social_analytics.sql` to the existing Supabase project. The service role is the only reader. Do not add a policy for `anon` or `authenticated`.

4. Set the remaining non-secret defaults:

   ```bash
   SOCIAL_SYNC_ENABLED=false
   SOCIAL_TIMEZONE=America/New_York
   SOCIAL_POST_REFRESH_DAYS=30
   SOCIAL_SNAPSHOT_LOOKBACK_DAYS=7
   CRON_SECRET=long-random-string
   NEXT_PUBLIC_SITE_URL=https://www.ivarahous.com
   ```

   Keep `SOCIAL_SYNC_ENABLED=false` until a live preview looks right.

5. Meta app:

   - Product: Facebook Login.
   - Valid OAuth redirect URI: `https://www.ivarahous.com/api/social/oauth/instagram/callback`
   - Also add `http://localhost:3000/api/social/oauth/instagram/callback` for local checks.
   - Permissions: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`.
   - Each Instagram account must be professional and linked to a Facebook Page that the authorizing user manages.
   - Set `META_APP_ID` and `META_APP_SECRET`.

6. Google Cloud:

   - Enable YouTube Data API v3 and YouTube Analytics API.
   - OAuth client, redirect URI: `https://www.ivarahous.com/api/social/oauth/youtube/callback`
   - Scopes: `youtube.readonly` and `yt-analytics.readonly`.
   - Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

7. TikTok, when you want the API rather than the file fallback:

   - Create an app and request Login Kit plus the Display API.
   - Scopes: `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`.
   - Redirect URI: `https://www.ivarahous.com/api/social/oauth/tiktok/callback`
   - Set `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` only after those products are approved.
   - Until then, leave the TikTok keys empty. `/admin/social` shows the pending state.

8. Restart the app. Open `/admin/social` with the existing admin PIN.

9. Connect Instagram and YouTube. The callback stores encrypted tokens and lists discovered accounts. Bind each discovered account to the matching brand. Do not bind LUU GÍA A.

10. Run **Preview plan**, then **Preview live data**. Preview live calls the APIs and does not write Notion.

11. Set `SOCIAL_SYNC_ENABLED=true` and run **Sync now**. Confirm rows in Social Accounts, Social Posts, and Social Growth. Unavailable metrics should be named in Unavailable Metrics, not filled with guesses.

12. The cron then runs daily. It sends `Authorization: Bearer $CRON_SECRET`. A manual check:

    ```bash
    curl -H "Authorization: Bearer $CRON_SECRET" "https://www.ivarahous.com/api/social/sync?dryRun=1"
    curl -H "Authorization: Bearer $CRON_SECRET" "https://www.ivarahous.com/api/social/sync?dryRun=live"
    ```

    Local equivalent, after `.env.local` is filled:

    ```bash
    npx tsx scripts/social-sync.mts --dry-run
    npx tsx scripts/social-sync.mts --live-preview
    npx tsx scripts/social-sync.mts
    ```

## TikTok file fallback

Preview stays on by default. A live import also requires `SOCIAL_SYNC_ENABLED=true`.

Documented JSON:

```json
{
  "exportedAt": "2026-11-23T12:00:00.000Z",
  "account": { "handle": "name", "followers": 100 },
  "videos": [
    {
      "id": "123",
      "description": "Caption",
      "publishedAt": "2026-11-20T15:00:00.000Z",
      "url": "https://www.tiktok.com/@name/video/123",
      "views": 10,
      "likes": 2,
      "comments": 0,
      "shares": 1
    }
  ]
}
```

A TikTok data-download object with `Video.Videos.VideoList` is also accepted. Dates in that export have no timezone and are read as UTC. Omitted metrics stay blank. Rows older than the refresh window are skipped. Source is `Imported`.

CSV headers: `id,description,published_at,url,views,likes,comments,shares,saves,watch_time_seconds,new_followers_attributed`.

## Tests

```bash
npm run test:social
```

The tests use synthetic API payloads. They do not call Meta, Google, TikTok, Notion, or Supabase.

## What this does not do

- It does not ask for social passwords or call private, undocumented endpoints.
- It does not recreate the Notion databases or change the 322 editorial calendar rows.
- It does not mark an account connected because the code exists. Connection status changes after a successful pull.
