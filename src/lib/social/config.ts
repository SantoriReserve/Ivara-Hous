export const NOTION_DATA_SOURCES = {
  accounts: "4213907b-4745-8112-bf2d-000b9041befb",
  posts: "4213907b-4745-8165-a9d7-000b611df9c2",
  snapshots: "4213907b-4745-81db-9a64-000b0f9270e7",
  calendar: "29b3907b-4745-805a-9a0c-000b8173f9b1",
} as const;

export const NOTION_VERSION = "2025-09-03";
export const GRAPH_VERSION = "v21.0";

export function envFlag(name: string): boolean {
  return process.env[name]?.trim().toLowerCase() === "true";
}

export function optionalEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function requireEnv(name: string): string {
  const value = optionalEnv(name);
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }
  return value;
}

export function siteUrl(): string {
  const raw = optionalEnv("NEXT_PUBLIC_SITE_URL") ?? "http://localhost:3000";
  return raw.replace(/\/$/, "");
}

export function socialTimeZone(): string {
  return optionalEnv("SOCIAL_TIMEZONE") ?? "America/New_York";
}

export function postRefreshDays(): number {
  return positiveInt("SOCIAL_POST_REFRESH_DAYS", 30);
}

export function snapshotLookbackDays(): number {
  return positiveInt("SOCIAL_SNAPSHOT_LOOKBACK_DAYS", 7);
}

function positiveInt(name: string, fallback: number): number {
  const raw = optionalEnv(name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
    throw new Error(`${name} must be an integer from 1 to 90.`);
  }
  return parsed;
}

export function socialSyncEnabled(): boolean {
  return envFlag("SOCIAL_SYNC_ENABLED");
}

export type IntegrationConfig = {
  notion: boolean;
  encryption: boolean;
  supabase: boolean;
  cron: boolean;
  syncEnabled: boolean;
  meta: boolean;
  google: boolean;
  tiktok: boolean;
};

/** Booleans only. Never returns secret values. */
export function integrationConfig(): IntegrationConfig {
  return {
    notion: Boolean(optionalEnv("NOTION_API_KEY")),
    encryption: Boolean(optionalEnv("SOCIAL_TOKEN_ENCRYPTION_KEY")),
    supabase: Boolean(optionalEnv("NEXT_PUBLIC_SUPABASE_URL") && optionalEnv("SUPABASE_SERVICE_ROLE_KEY")),
    cron: Boolean(optionalEnv("CRON_SECRET")),
    syncEnabled: socialSyncEnabled(),
    meta: Boolean(optionalEnv("META_APP_ID") && optionalEnv("META_APP_SECRET")),
    google: Boolean(optionalEnv("GOOGLE_CLIENT_ID") && optionalEnv("GOOGLE_CLIENT_SECRET")),
    tiktok: Boolean(optionalEnv("TIKTOK_CLIENT_KEY") && optionalEnv("TIKTOK_CLIENT_SECRET")),
  };
}

export function oauthRedirectUri(provider: "instagram" | "youtube" | "tiktok"): string {
  return `${siteUrl()}/api/social/oauth/${provider}/callback`;
}
