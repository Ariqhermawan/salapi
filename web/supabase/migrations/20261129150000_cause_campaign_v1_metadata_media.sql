-- Cause v1 drafts and publish metadata are server-only. Campaign photos/videos
-- are intentionally public after upload; beneficiary proof stays private until
-- its confirmed cause publication is verified.
begin;

create table if not exists public.cause_campaign_v1_drafts (
  draft_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contract_id text not null check (contract_id = 'CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD'),
  creator_wallet text not null check (creator_wallet ~ '^G[A-Z2-7]{55}$'),
  beneficiary_wallet text check (beneficiary_wallet is null or beneficiary_wallet ~ '^G[A-Z2-7]{55}$'),
  campaign_id text check (campaign_id is null or (campaign_id ~ '^[1-9][0-9]{0,19}$'
    and campaign_id::numeric <= 18446744073709551615)),
  status text not null default 'draft' check (status in ('draft', 'media_uploaded', 'prepared', 'submitted', 'published', 'failed')),
  form_data jsonb not null check (jsonb_typeof(form_data) = 'object' and octet_length(form_data::text) <= 24000),
  public_media jsonb not null default '[]'::jsonb check (jsonb_typeof(public_media) = 'array'
    and jsonb_array_length(public_media) <= 7 and octet_length(public_media::text) <= 16000),
  beneficiary_proofs jsonb not null default '[]'::jsonb check (jsonb_typeof(beneficiary_proofs) = 'array'
    and jsonb_array_length(beneficiary_proofs) <= 5 and octet_length(beneficiary_proofs::text) <= 12000),
  metadata_json text check (metadata_json is null or octet_length(metadata_json) <= 24000),
  metadata_hash text check (metadata_hash is null or metadata_hash ~ '^[a-f0-9]{64}$'),
  transaction_hash text check (transaction_hash is null or transaction_hash ~ '^[a-f0-9]{64}$'),
  public_acknowledged boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  unique (contract_id, campaign_id)
);

create index if not exists cause_campaign_v1_drafts_owner_recent_idx
  on public.cause_campaign_v1_drafts (owner_id, updated_at desc);

create index if not exists cause_campaign_v1_drafts_published_idx
  on public.cause_campaign_v1_drafts (contract_id, campaign_id)
  where status = 'published';

alter table public.cause_campaign_v1_drafts enable row level security;
revoke all on public.cause_campaign_v1_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.cause_campaign_v1_drafts to service_role;
drop policy if exists "cause_campaign_v1_drafts_no_client_access" on public.cause_campaign_v1_drafts;
create policy "cause_campaign_v1_drafts_no_client_access" on public.cause_campaign_v1_drafts as restrictive
for all to anon, authenticated using (false) with check (false);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cause-campaign-v1-media', 'cause-campaign-v1-media', true, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do nothing;

do $$ begin
  if exists (select 1 from storage.buckets where id = 'cause-campaign-v1-media' and not public) then
    raise exception 'cause-campaign-v1-media must be a new public bucket; do not change a private bucket silently.';
  end if;
end $$;

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
where id = 'cause-campaign-v1-media' and public;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cause-campaign-v1-beneficiary-proof', 'cause-campaign-v1-beneficiary-proof', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

do $$ begin
  if exists (select 1 from storage.buckets where id = 'cause-campaign-v1-beneficiary-proof' and public) then
    raise exception 'cause-campaign-v1-beneficiary-proof must remain private.';
  end if;
end $$;

update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
where id = 'cause-campaign-v1-beneficiary-proof' and not public;

-- Signed upload tickets are issued by the server after checking ownership.
-- No browser role may upload, replace, delete, or list either bucket.
drop policy if exists "cause_v1_public_media_no_client_insert" on storage.objects;
create policy "cause_v1_public_media_no_client_insert" on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'cause-campaign-v1-media');
drop policy if exists "cause_v1_public_media_no_client_update" on storage.objects;
create policy "cause_v1_public_media_no_client_update" on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'cause-campaign-v1-media') with check (bucket_id <> 'cause-campaign-v1-media');
drop policy if exists "cause_v1_public_media_no_client_delete" on storage.objects;
create policy "cause_v1_public_media_no_client_delete" on storage.objects as restrictive
for delete to anon, authenticated using (bucket_id <> 'cause-campaign-v1-media');
drop policy if exists "cause_v1_public_media_no_client_list" on storage.objects;
create policy "cause_v1_public_media_no_client_list" on storage.objects as restrictive
for select to anon, authenticated using (bucket_id <> 'cause-campaign-v1-media');

drop policy if exists "cause_v1_private_proof_no_client_insert" on storage.objects;
create policy "cause_v1_private_proof_no_client_insert" on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'cause-campaign-v1-beneficiary-proof');
drop policy if exists "cause_v1_private_proof_no_client_update" on storage.objects;
create policy "cause_v1_private_proof_no_client_update" on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'cause-campaign-v1-beneficiary-proof') with check (bucket_id <> 'cause-campaign-v1-beneficiary-proof');
drop policy if exists "cause_v1_private_proof_no_client_delete" on storage.objects;
create policy "cause_v1_private_proof_no_client_delete" on storage.objects as restrictive
for delete to anon, authenticated using (bucket_id <> 'cause-campaign-v1-beneficiary-proof');
drop policy if exists "cause_v1_private_proof_no_client_list" on storage.objects;
create policy "cause_v1_private_proof_no_client_list" on storage.objects as restrictive
for select to anon, authenticated using (bucket_id <> 'cause-campaign-v1-beneficiary-proof');

commit;
