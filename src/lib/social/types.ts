export const SOCIAL_PLATFORMS = ["Instagram", "TikTok", "YouTube"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_BRANDS = [
  "Personal Brand",
  "IVARA HOUS",
  "Society for Her",
  "IVANI MEDIA",
  "LUU GÍA A",
] as const;
export type SocialBrand = (typeof SOCIAL_BRANDS)[number];

export const SOCIAL_PROVIDERS = ["instagram", "youtube", "tiktok"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export type PostingState = "active" | "on_hold";

export type AccountMapEntry = {
  id: string;
  brand: SocialBrand;
  platform: SocialPlatform;
  posting: PostingState;
};

export type SyncMode = "plan" | "live-preview" | "write";

export type AccountBinding = {
  mapId: string;
  provider: SocialProvider;
  externalAccountId: string;
};

export type UnavailableMetric = {
  metric: string;
  reason: string;
};

export type AccountSnapshotDraft = {
  /** Civil day the API actually described, YYYY-MM-DD in the sync timezone. */
  date: string;
  followers: number | null;
  newFollowers: number | null;
  unfollows: number | null;
  /** Set only when the API returned both new followers and unfollows. */
  netGrowth: number | null;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  profileViews: number | null;
  unavailable: UnavailableMetric[];
};

export type PostFormat = "Reel" | "Carousel" | "Photo" | "Video" | "Short" | "Long Form" | "Story";

export type PostDraft = {
  postId: string;
  title: string;
  permalink: string | null;
  publishedAt: string;
  format: PostFormat | null;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  watchTimeSeconds: number | null;
  /** Official per-post follower metric only. Never a share of the daily account delta. */
  newFollowersAttributed: number | null;
  unavailable: UnavailableMetric[];
  syncNotes: string[];
};

export type PlatformPull = {
  handle: string | null;
  displayName: string | null;
  profileUrl: string | null;
  snapshots: AccountSnapshotDraft[];
  posts: PostDraft[];
  missingPermissions: string[];
  syncNotes: string[];
};

export type CalendarCandidate = {
  pageId: string;
  title: string;
  project: string | null;
  platforms: string[];
  /** YYYY-MM-DD or null. */
  date: string | null;
  notes: string;
  status: string | null;
};

export type CalendarMatch =
  | { status: "linked"; pageId: string; reason: string }
  | { status: "review"; candidateIds: string[]; reason: string }
  | { status: "unmatched"; reason: string };

export type ExistingAccount = {
  pageId: string;
  connectionStatus: string | null;
};

export type ExistingPost = {
  pageId: string;
  postId: string;
  externalAccountId: string;
  source: string | null;
  format: string | null;
  calendarEntryIds: string[];
};

export type ExistingSnapshot = {
  pageId: string;
  date: string;
  source: string | null;
};

export type ExistingBundle = {
  account: ExistingAccount | null;
  duplicateAccounts: number;
  posts: ExistingPost[];
  snapshots: ExistingSnapshot[];
};

export type NotionWrite = {
  kind: "account" | "post" | "snapshot";
  action: "create" | "update";
  pageId?: string;
  properties: Record<string, unknown>;
};

export type AccountSyncSummary = {
  mapId: string;
  brand: SocialBrand;
  platform: SocialPlatform;
  posting: PostingState;
  externalAccountId: string | null;
  outcome: "skipped" | "unbound" | "planned" | "previewed" | "synced" | "error";
  message: string;
  posts: number;
  snapshots: number;
  calendarLinks: number;
  calendarReviews: number;
  missingPermissions: string[];
};

export type SyncReport = {
  mode: SyncMode;
  startedAt: string;
  finishedAt: string;
  accounts: AccountSyncSummary[];
  writes: number;
  wrote: boolean;
};
