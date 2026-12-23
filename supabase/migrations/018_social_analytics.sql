-- Private social analytics token storage.
-- Tokens are encrypted by the application before insert. This migration does not
-- grant anon or authenticated roles access. The editorial calendar is not touched.

create table if not exists public.social_oauth_credentials (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  provider_user_id text not null,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  expires_at timestamptz,
  scopes text,
  status text not null default 'connected',
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_user_id)
);

create table if not exists public.social_discovered_accounts (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references public.social_oauth_credentials (id) on delete cascade,
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  external_account_id text not null,
  handle text,
  display_name text,
  profile_url text,
  access_token_ciphertext text,
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique (provider, external_account_id)
);

create table if not exists public.social_account_bindings (
  map_id text primary key,
  provider text not null check (provider in ('instagram', 'youtube', 'tiktok')),
  external_account_id text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.social_sync_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  dry_run boolean not null default false,
  status text not null,
  summary jsonb not null default '{}'::jsonb,
  error text
);

create index if not exists social_sync_runs_started_at_idx
  on public.social_sync_runs (started_at desc);

alter table public.social_oauth_credentials enable row level security;
alter table public.social_discovered_accounts enable row level security;
alter table public.social_account_bindings enable row level security;
alter table public.social_sync_runs enable row level security;

revoke all on table public.social_oauth_credentials from anon, authenticated;
revoke all on table public.social_discovered_accounts from anon, authenticated;
revoke all on table public.social_account_bindings from anon, authenticated;
revoke all on table public.social_sync_runs from anon, authenticated;
