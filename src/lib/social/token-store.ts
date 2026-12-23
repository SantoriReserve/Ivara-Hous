import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { decryptSecret, encryptSecret } from "@/lib/social/crypto";
import type { AccountBinding, SocialProvider } from "@/lib/social/types";

export type StoredCredential = {
  id: string;
  provider: SocialProvider;
  providerUserId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  scopes: string | null;
  status: string;
  lastError: string | null;
};

export type PublicCredential = {
  id: string;
  provider: SocialProvider;
  providerUserId: string;
  expiresAt: string | null;
  scopes: string | null;
  status: string;
  lastError: string | null;
  updatedAt: string;
};

export type PublicDiscoveredAccount = {
  provider: SocialProvider;
  externalAccountId: string;
  handle: string | null;
  displayName: string | null;
  profileUrl: string | null;
  hasAccessToken: boolean;
  credentialId: string;
  updatedAt: string;
};

export type { AccountBinding };

type CredentialRow = {
  id: string;
  provider: SocialProvider;
  provider_user_id: string;
  access_token_ciphertext: string;
  refresh_token_ciphertext: string | null;
  expires_at: string | null;
  scopes: string | null;
  status: string;
  last_error: string | null;
  updated_at: string;
};

function client() {
  return getSupabaseAdmin();
}

export async function upsertCredential(input: {
  provider: SocialProvider;
  providerUserId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: string | null;
  scopes?: string | null;
}): Promise<string> {
  const { data, error } = await client()
    .from("social_oauth_credentials")
    .upsert(
      {
        provider: input.provider,
        provider_user_id: input.providerUserId,
        access_token_ciphertext: encryptSecret(input.accessToken),
        refresh_token_ciphertext: input.refreshToken ? encryptSecret(input.refreshToken) : null,
        expires_at: input.expiresAt ?? null,
        scopes: input.scopes ?? null,
        status: "connected",
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "provider,provider_user_id" }
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not store the platform credential.");
  return data.id as string;
}

export async function updateCredentialTokens(input: {
  id: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: string | null;
  status?: string;
  lastError?: string | null;
}): Promise<void> {
  const patch: Record<string, unknown> = {
    access_token_ciphertext: encryptSecret(input.accessToken),
    expires_at: input.expiresAt ?? null,
    status: input.status ?? "connected",
    last_error: input.lastError ?? null,
    updated_at: new Date().toISOString(),
  };
  if (input.refreshToken) patch.refresh_token_ciphertext = encryptSecret(input.refreshToken);
  const { error } = await client().from("social_oauth_credentials").update(patch).eq("id", input.id);
  if (error) throw new Error(error.message);
}

export async function upsertDiscoveredAccount(input: {
  credentialId: string;
  provider: SocialProvider;
  externalAccountId: string;
  handle?: string | null;
  displayName?: string | null;
  profileUrl?: string | null;
  accessToken?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const row: Record<string, unknown> = {
    credential_id: input.credentialId,
    provider: input.provider,
    external_account_id: input.externalAccountId,
    handle: input.handle ?? null,
    display_name: input.displayName ?? null,
    profile_url: input.profileUrl ?? null,
    metadata: input.metadata ?? {},
    updated_at: new Date().toISOString(),
  };
  if (input.accessToken) row.access_token_ciphertext = encryptSecret(input.accessToken);
  const { error } = await client()
    .from("social_discovered_accounts")
    .upsert(row, { onConflict: "provider,external_account_id" });
  if (error) throw new Error(error.message);
}

export async function listPublicCredentials(): Promise<PublicCredential[]> {
  const { data, error } = await client()
    .from("social_oauth_credentials")
    .select("id, provider, provider_user_id, expires_at, scopes, status, last_error, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as CredentialRow[]).map((row) => ({
    id: row.id,
    provider: row.provider,
    providerUserId: row.provider_user_id,
    expiresAt: row.expires_at,
    scopes: row.scopes,
    status: row.status,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  }));
}

export async function listDiscoveredAccounts(): Promise<PublicDiscoveredAccount[]> {
  const { data, error } = await client()
    .from("social_discovered_accounts")
    .select("provider, external_account_id, handle, display_name, profile_url, access_token_ciphertext, credential_id, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    provider: row.provider as SocialProvider,
    externalAccountId: row.external_account_id as string,
    handle: (row.handle as string | null) ?? null,
    displayName: (row.display_name as string | null) ?? null,
    profileUrl: (row.profile_url as string | null) ?? null,
    hasAccessToken: Boolean(row.access_token_ciphertext),
    credentialId: row.credential_id as string,
    updatedAt: row.updated_at as string,
  }));
}

export async function listBindings(): Promise<AccountBinding[]> {
  const { data, error } = await client().from("social_account_bindings").select("map_id, provider, external_account_id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    mapId: row.map_id as string,
    provider: row.provider as SocialProvider,
    externalAccountId: row.external_account_id as string,
  }));
}

export async function saveBinding(binding: AccountBinding): Promise<void> {
  const { error } = await client().from("social_account_bindings").upsert(
    {
      map_id: binding.mapId,
      provider: binding.provider,
      external_account_id: binding.externalAccountId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "map_id" }
  );
  if (error) throw new Error(error.message);
}

export async function deleteBinding(mapId: string): Promise<void> {
  const { error } = await client().from("social_account_bindings").delete().eq("map_id", mapId);
  if (error) throw new Error(error.message);
}

export async function loadAccessToken(input: {
  provider: SocialProvider;
  externalAccountId: string;
}): Promise<{ credential: StoredCredential; token: string } | null> {
  const { data: discovered, error } = await client()
    .from("social_discovered_accounts")
    .select("credential_id, access_token_ciphertext")
    .eq("provider", input.provider)
    .eq("external_account_id", input.externalAccountId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!discovered) return null;
  const { data: credential, error: credentialError } = await client()
    .from("social_oauth_credentials")
    .select("id, provider, provider_user_id, access_token_ciphertext, refresh_token_ciphertext, expires_at, scopes, status, last_error, updated_at")
    .eq("id", discovered.credential_id)
    .single();
  if (credentialError || !credential) throw new Error(credentialError?.message ?? "Missing platform credential.");
  const row = credential as CredentialRow;
  const accountToken = discovered.access_token_ciphertext as string | null;
  return {
    token: decryptSecret(accountToken || row.access_token_ciphertext),
    credential: {
      id: row.id,
      provider: row.provider,
      providerUserId: row.provider_user_id,
      accessToken: decryptSecret(row.access_token_ciphertext),
      refreshToken: row.refresh_token_ciphertext ? decryptSecret(row.refresh_token_ciphertext) : null,
      expiresAt: row.expires_at,
      scopes: row.scopes,
      status: row.status,
      lastError: row.last_error,
    },
  };
}

export async function recordSyncRun(input: {
  dryRun: boolean;
  status: string;
  summary: unknown;
  error?: string | null;
}): Promise<string> {
  const { data, error } = await client()
    .from("social_sync_runs")
    .insert({
      dry_run: input.dryRun,
      status: input.status,
      summary: input.summary,
      error: input.error ?? null,
      finished_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not record the sync run.");
  return data.id as string;
}

export async function latestSyncRuns(limit = 5): Promise<
  { id: string; startedAt: string; finishedAt: string | null; dryRun: boolean; status: string; summary: unknown; error: string | null }[]
> {
  const { data, error } = await client()
    .from("social_sync_runs")
    .select("id, started_at, finished_at, dry_run, status, summary, error")
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    startedAt: row.started_at as string,
    finishedAt: (row.finished_at as string | null) ?? null,
    dryRun: Boolean(row.dry_run),
    status: row.status as string,
    summary: row.summary,
    error: (row.error as string | null) ?? null,
  }));
}
