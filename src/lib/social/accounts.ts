import type { AccountMapEntry, SocialPlatform, SocialProvider } from "@/lib/social/types";

/**
 * Catalog of brand accounts. External platform IDs are not stored here.
 * A row becomes syncable only after OAuth discovery and an admin binding.
 * LUU GÍA A stays on hold: the sync records that state and does not pull posts.
 */
export const SOCIAL_ACCOUNT_MAP: readonly AccountMapEntry[] = [
  { id: "personal-instagram", brand: "Personal Brand", platform: "Instagram", posting: "active" },
  { id: "personal-tiktok", brand: "Personal Brand", platform: "TikTok", posting: "active" },
  { id: "personal-youtube", brand: "Personal Brand", platform: "YouTube", posting: "active" },
  { id: "ivara-hous-instagram", brand: "IVARA HOUS", platform: "Instagram", posting: "active" },
  { id: "ivara-hous-tiktok", brand: "IVARA HOUS", platform: "TikTok", posting: "active" },
  { id: "society-for-her-instagram", brand: "Society for Her", platform: "Instagram", posting: "active" },
  { id: "ivani-media-instagram", brand: "IVANI MEDIA", platform: "Instagram", posting: "active" },
  { id: "ivani-media-tiktok", brand: "IVANI MEDIA", platform: "TikTok", posting: "active" },
  { id: "luu-gia-a-instagram", brand: "LUU GÍA A", platform: "Instagram", posting: "on_hold" },
];

export function accountById(id: string): AccountMapEntry | null {
  return SOCIAL_ACCOUNT_MAP.find((entry) => entry.id === id) ?? null;
}

export function providerForPlatform(platform: SocialPlatform): SocialProvider {
  switch (platform) {
    case "Instagram":
      return "instagram";
    case "TikTok":
      return "tiktok";
    case "YouTube":
      return "youtube";
  }
}

export function platformForProvider(provider: SocialProvider): SocialPlatform {
  switch (provider) {
    case "instagram":
      return "Instagram";
    case "tiktok":
      return "TikTok";
    case "youtube":
      return "YouTube";
  }
}
