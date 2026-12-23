import { GRAPH_VERSION, oauthRedirectUri, optionalEnv, requireEnv } from "@/lib/social/config";
import { signOAuthState } from "@/lib/social/crypto";
import { assertOk, SocialHttpError, type SocialRequest, createSocialRequest } from "@/lib/social/http";
import {
  updateCredentialTokens,
  upsertCredential,
  upsertDiscoveredAccount,
} from "@/lib/social/token-store";
import type { SocialProvider } from "@/lib/social/types";

function requestOrDefault(request?: SocialRequest): SocialRequest {
  return request ?? createSocialRequest();
}

export function instagramAuthUrl(): string {
  const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", requireEnv("META_APP_ID"));
  url.searchParams.set("redirect_uri", oauthRedirectUri("instagram"));
  url.searchParams.set(
    "scope",
    optionalEnv("META_SCOPES") ??
      "instagram_basic,instagram_manage_insights,pages_show_list,pages_read_engagement,business_management"
  );
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", signOAuthState({ provider: "instagram" }));
  return url.toString();
}

export function youtubeAuthUrl(): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", requireEnv("GOOGLE_CLIENT_ID"));
  url.searchParams.set("redirect_uri", oauthRedirectUri("youtube"));
  url.searchParams.set(
    "scope",
    optionalEnv("GOOGLE_SCOPES") ??
      "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly"
  );
  url.searchParams.set("response_type", "code");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", signOAuthState({ provider: "youtube" }));
  return url.toString();
}

export function tiktokAuthUrl(): string {
  const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
  url.searchParams.set("client_key", requireEnv("TIKTOK_CLIENT_KEY"));
  url.searchParams.set("redirect_uri", oauthRedirectUri("tiktok"));
  url.searchParams.set(
    "scope",
    optionalEnv("TIKTOK_SCOPES") ?? "user.info.basic,user.info.profile,user.info.stats,video.list"
  );
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", signOAuthState({ provider: "tiktok" }));
  return url.toString();
}

function expiresAt(seconds: number | null): string | null {
  if (!seconds || !Number.isFinite(seconds)) return null;
  return new Date(Date.now() + seconds * 1000).toISOString();
}

async function readJson(request: SocialRequest, url: string, init?: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string }) {
  const response = await request({ url, method: init?.method, headers: init?.headers, body: init?.body });
  return assertOk(response, "OAuth");
}

export async function completeInstagramOAuth(code: string, request?: SocialRequest): Promise<number> {
  const http = requestOrDefault(request);
  const redirectUri = oauthRedirectUri("instagram");
  const shortLivedUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  shortLivedUrl.searchParams.set("client_id", requireEnv("META_APP_ID"));
  shortLivedUrl.searchParams.set("client_secret", requireEnv("META_APP_SECRET"));
  shortLivedUrl.searchParams.set("redirect_uri", redirectUri);
  shortLivedUrl.searchParams.set("code", code);
  const shortLived = (await readJson(http, shortLivedUrl.toString())) as { access_token?: string };
  if (!shortLived.access_token) throw new SocialHttpError("Meta did not return an access token.", 502);

  const longLivedUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  longLivedUrl.searchParams.set("grant_type", "fb_exchange_token");
  longLivedUrl.searchParams.set("client_id", requireEnv("META_APP_ID"));
  longLivedUrl.searchParams.set("client_secret", requireEnv("META_APP_SECRET"));
  longLivedUrl.searchParams.set("fb_exchange_token", shortLived.access_token);
  const longLived = (await readJson(http, longLivedUrl.toString())) as { access_token?: string; expires_in?: number };
  if (!longLived.access_token) throw new SocialHttpError("Meta did not return a long-lived token.", 502);

  const me = (await readJson(
    http,
    `https://graph.facebook.com/${GRAPH_VERSION}/me?fields=id`,
    { headers: { Authorization: `Bearer ${longLived.access_token}` } }
  )) as { id?: string };
  if (!me.id) throw new SocialHttpError("Meta did not return a user ID.", 502);
  const credentialId = await upsertCredential({
    provider: "instagram",
    providerUserId: me.id,
    accessToken: longLived.access_token,
    expiresAt: expiresAt(longLived.expires_in ?? 60 * 24 * 60 * 60),
    scopes: optionalEnv("META_SCOPES"),
  });

  let discovered = 0;
  let next: string | null =
    `https://graph.facebook.com/${GRAPH_VERSION}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,name}&limit=50`;
  while (next) {
    const page = (await readJson(http, next, { headers: { Authorization: `Bearer ${longLived.access_token}` } })) as {
      data?: {
        id?: string;
        access_token?: string;
        instagram_business_account?: { id?: string; username?: string; name?: string };
      }[];
      paging?: { next?: string };
    };
    for (const item of page.data ?? []) {
      const ig = item.instagram_business_account;
      if (!ig?.id) continue;
      discovered += 1;
      await upsertDiscoveredAccount({
        credentialId,
        provider: "instagram",
        externalAccountId: ig.id,
        handle: ig.username ? `@${ig.username}` : null,
        displayName: ig.name ?? null,
        profileUrl: ig.username ? `https://www.instagram.com/${ig.username}/` : null,
        accessToken: item.access_token ?? null,
        metadata: { pageId: item.id ?? null },
      });
    }
    next = page.paging?.next ?? null;
  }
  return discovered;
}

export async function completeYouTubeOAuth(code: string, request?: SocialRequest): Promise<number> {
  const http = requestOrDefault(request);
  const body = new URLSearchParams({
    code,
    client_id: requireEnv("GOOGLE_CLIENT_ID"),
    client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
    redirect_uri: oauthRedirectUri("youtube"),
    grant_type: "authorization_code",
  });
  const token = (await readJson(http, "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  })) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!token.access_token) throw new SocialHttpError("Google did not return an access token.", 502);
  const channels = (await readJson(
    http,
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${token.access_token}` } }
  )) as { items?: { id?: string; snippet?: { title?: string; customUrl?: string } }[] };
  const channel = channels.items?.[0];
  if (!channel?.id) throw new SocialHttpError("YouTube did not return a channel.", 404);
  const credentialId = await upsertCredential({
    provider: "youtube",
    providerUserId: channel.id,
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    expiresAt: expiresAt(token.expires_in ?? 3600),
    scopes: token.scope ?? null,
  });
  const handle = channel.snippet?.customUrl ?? null;
  await upsertDiscoveredAccount({
    credentialId,
    provider: "youtube",
    externalAccountId: channel.id,
    handle,
    displayName: channel.snippet?.title ?? null,
    profileUrl: handle
      ? `https://www.youtube.com/${handle.startsWith("@") ? handle : `@${handle}`}`
      : `https://www.youtube.com/channel/${channel.id}`,
  });
  return 1;
}

export async function completeTikTokOAuth(code: string, request?: SocialRequest): Promise<number> {
  const http = requestOrDefault(request);
  const body = new URLSearchParams({
    client_key: requireEnv("TIKTOK_CLIENT_KEY"),
    client_secret: requireEnv("TIKTOK_CLIENT_SECRET"),
    code,
    grant_type: "authorization_code",
    redirect_uri: oauthRedirectUri("tiktok"),
  });
  const raw = (await readJson(http, "https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  })) as Record<string, unknown>;
  const token = (raw.data && typeof raw.data === "object" ? raw.data : raw) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    open_id?: string;
    scope?: string;
  };
  if (!token.access_token || !token.open_id) throw new SocialHttpError("TikTok did not return an access token.", 502);
  const credentialId = await upsertCredential({
    provider: "tiktok",
    providerUserId: token.open_id,
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    expiresAt: expiresAt(token.expires_in ?? 86400),
    scopes: token.scope ?? null,
  });
  const info = (await readJson(http, "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username", {
    headers: { Authorization: `Bearer ${token.access_token}` },
  })) as { data?: { user?: { username?: string; display_name?: string } } };
  const username = info.data?.user?.username;
  await upsertDiscoveredAccount({
    credentialId,
    provider: "tiktok",
    externalAccountId: token.open_id,
    handle: username ? `@${username}` : null,
    displayName: info.data?.user?.display_name ?? null,
    profileUrl: username ? `https://www.tiktok.com/@${username}` : null,
  });
  return 1;
}

export async function refreshProviderToken(input: {
  provider: SocialProvider;
  refreshToken: string | null;
  accessToken: string;
  credentialId: string;
  request?: SocialRequest;
}): Promise<string> {
  const http = requestOrDefault(input.request);
  if (input.provider === "youtube") {
    if (!input.refreshToken) throw new SocialHttpError("YouTube has no refresh token. Reconnect the channel.", 401);
    const body = new URLSearchParams({
      client_id: requireEnv("GOOGLE_CLIENT_ID"),
      client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
      refresh_token: input.refreshToken,
      grant_type: "refresh_token",
    });
    const token = (await readJson(http, "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    })) as { access_token?: string; expires_in?: number };
    if (!token.access_token) throw new SocialHttpError("Google refresh failed.", 401);
    await updateCredentialTokens({
      id: input.credentialId,
      accessToken: token.access_token,
      expiresAt: expiresAt(token.expires_in ?? 3600),
    });
    return token.access_token;
  }
  if (input.provider === "tiktok") {
    if (!input.refreshToken) throw new SocialHttpError("TikTok has no refresh token. Reconnect the account.", 401);
    const body = new URLSearchParams({
      client_key: requireEnv("TIKTOK_CLIENT_KEY"),
      client_secret: requireEnv("TIKTOK_CLIENT_SECRET"),
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
    });
    const raw = (await readJson(http, "https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    })) as Record<string, unknown>;
    const token = (raw.data && typeof raw.data === "object" ? raw.data : raw) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!token.access_token) throw new SocialHttpError("TikTok refresh failed.", 401);
    await updateCredentialTokens({
      id: input.credentialId,
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: expiresAt(token.expires_in ?? 86400),
    });
    return token.access_token;
  }
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", requireEnv("META_APP_ID"));
  url.searchParams.set("client_secret", requireEnv("META_APP_SECRET"));
  url.searchParams.set("fb_exchange_token", input.accessToken);
  const token = (await readJson(http, url.toString())) as { access_token?: string; expires_in?: number };
  if (!token.access_token) throw new SocialHttpError("Meta token refresh failed.", 401);
  await updateCredentialTokens({
    id: input.credentialId,
    accessToken: token.access_token,
    expiresAt: expiresAt(token.expires_in ?? 60 * 24 * 60 * 60),
  });
  return token.access_token;
}
