import { SOCIAL_ACCOUNT_MAP, providerForPlatform } from "@/lib/social/accounts";
import { integrationConfig, oauthRedirectUri } from "@/lib/social/config";
import {
  latestSyncRuns,
  listBindings,
  listDiscoveredAccounts,
  listPublicCredentials,
  type AccountBinding,
  type PublicCredential,
  type PublicDiscoveredAccount,
} from "@/lib/social/token-store";

export type SocialAdminView = {
  config: ReturnType<typeof integrationConfig>;
  redirectUris: { instagram: string; youtube: string; tiktok: string };
  accounts: {
    id: string;
    brand: string;
    platform: string;
    posting: string;
    provider: string;
    binding: string | null;
  }[];
  credentials: PublicCredential[];
  discovered: PublicDiscoveredAccount[];
  runs: Awaited<ReturnType<typeof latestSyncRuns>>;
  storageError: string | null;
};

export async function loadSocialAdminView(): Promise<SocialAdminView> {
  const config = integrationConfig();
  let credentials: PublicCredential[] = [];
  let discovered: PublicDiscoveredAccount[] = [];
  let bindings: AccountBinding[] = [];
  let runs: SocialAdminView["runs"] = [];
  let storageError: string | null = null;
  if (config.supabase) {
    try {
      [credentials, discovered, bindings, runs] = await Promise.all([
        listPublicCredentials(),
        listDiscoveredAccounts(),
        listBindings(),
        latestSyncRuns(5),
      ]);
    } catch (error) {
      storageError = error instanceof Error ? error.message : "Token storage is unavailable.";
    }
  } else {
    storageError = "Supabase service role is not configured, so tokens cannot be stored yet.";
  }
  return {
    config,
    redirectUris: {
      instagram: oauthRedirectUri("instagram"),
      youtube: oauthRedirectUri("youtube"),
      tiktok: oauthRedirectUri("tiktok"),
    },
    accounts: SOCIAL_ACCOUNT_MAP.map((entry) => ({
      id: entry.id,
      brand: entry.brand,
      platform: entry.platform,
      posting: entry.posting,
      provider: providerForPlatform(entry.platform),
      binding: bindings.find((binding) => binding.mapId === entry.id)?.externalAccountId ?? null,
    })),
    credentials,
    discovered,
    runs,
    storageError,
  };
}
