-- Cause v2 Activity tab (owner decision, 2 Dec 2026): a per-cause donor list in which every donor reads
-- "Anonymous" unless they opted in to show their @username, and Updates posted by the organizer.
--
-- Additive only: two new tables, their indexes and the same no-client-access RLS as the other Cause v2
-- tables. No existing row is read, changed or removed. All reads and writes go through server code with
-- the service role; anon and authenticated clients get nothing.
--
-- cause_v2_donor_display: one row per Salapi donation transaction, written when the donor confirms on
--   Review (checkbox "Show my @username", default off). No row, or show_username = false, means the donor
--   is listed as Anonymous. The amount shown always comes from the confirmed operation, never from here.
-- cause_v2_updates: the organizer's posts. The writer must check that the signed-in owner's wallet is the
--   cause's on-chain creator; the reader also drops rows whose author_wallet is not the creator.

begin;

create table if not exists public.cause_v2_donor_display (
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  transaction_hash text not null check (transaction_hash ~ '^[a-f0-9]{64}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  owner_id uuid not null references auth.users(id) on delete cascade,
  show_username boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (contract_id, transaction_hash),
  foreign key (contract_id, transaction_hash)
    references public.cause_campaign_v2_operations (contract_id, transaction_hash) on delete cascade
);
create index if not exists cause_v2_donor_display_campaign_idx
  on public.cause_v2_donor_display (contract_id, campaign_id) where show_username;
alter table public.cause_v2_donor_display enable row level security;
revoke all on public.cause_v2_donor_display from public, anon, authenticated;
grant select, insert, update, delete on public.cause_v2_donor_display to service_role;
drop policy if exists "cause_v2_donor_display_no_client_access" on public.cause_v2_donor_display;
create policy "cause_v2_donor_display_no_client_access" on public.cause_v2_donor_display as restrictive
for all to anon, authenticated using (false) with check (false);

create table if not exists public.cause_v2_updates (
  update_id uuid primary key default gen_random_uuid(),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  owner_id uuid not null references auth.users(id) on delete cascade,
  author_wallet text not null check (author_wallet ~ '^G[A-Z2-7]{55}$'),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  media jsonb not null default '[]'::jsonb check (jsonb_typeof(media) = 'array'
    and jsonb_array_length(media) <= 4 and octet_length(media::text) <= 8000),
  status text not null default 'published' check (status in ('published', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cause_v2_updates_campaign_recent_idx
  on public.cause_v2_updates (contract_id, campaign_id, created_at desc) where status = 'published';
create index if not exists cause_v2_updates_owner_recent_idx
  on public.cause_v2_updates (owner_id, created_at desc);
alter table public.cause_v2_updates enable row level security;
revoke all on public.cause_v2_updates from public, anon, authenticated;
grant select, insert, update, delete on public.cause_v2_updates to service_role;
drop policy if exists "cause_v2_updates_no_client_access" on public.cause_v2_updates;
create policy "cause_v2_updates_no_client_access" on public.cause_v2_updates as restrictive
for all to anon, authenticated using (false) with check (false);

commit;
