begin;

-- Preserve the first GREEN timestamp independently from the latest Sumsub
-- review status. A delayed retry/rejection must not erase a pass received
-- before the 30-day donor-refund cutoff.
alter table public.sumsub_applicants add column if not exists approved_at timestamptz;
create index if not exists sumsub_applicants_wallet_approval_idx
  on public.sumsub_applicants (wallet_address, approved_at desc) where approved_at is not null;

create or replace function public.sumsub_apply_review_event(
  p_external_user_id text,
  p_applicant_id text,
  p_applicant_type text,
  p_status text,
  p_event_at timestamptz,
  p_event_key text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_external_user_id is null or p_applicant_id is null or p_applicant_type is null or p_status is null
    or p_event_at is null or p_event_key is null
    or p_applicant_type not in ('individual', 'company')
    or p_status not in ('pending', 'approved', 'retry', 'rejected')
    or p_event_key !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  -- Keep a valid GREEN timestamp even if Sumsub delivers a newer retry/reject
  -- first. The latest status remains ordered below; this column is a durable
  -- record that KYC passed at least once.
  if p_status = 'approved' then
    update public.sumsub_applicants
    set applicant_id = coalesce(applicant_id, p_applicant_id),
        approved_at = case when approved_at is null or p_event_at < approved_at then p_event_at else approved_at end,
        updated_at = now()
    where external_user_id = p_external_user_id
      and applicant_type = p_applicant_type
      and (applicant_id is null or applicant_id = p_applicant_id);
  end if;

  update public.sumsub_applicants
  set applicant_id = coalesce(applicant_id, p_applicant_id),
      status = p_status,
      last_event_at = p_event_at,
      last_event_key = p_event_key,
      updated_at = now()
  where external_user_id = p_external_user_id
    and applicant_type = p_applicant_type
    and (applicant_id is null or applicant_id = p_applicant_id)
    and last_event_key is distinct from p_event_key
    and (
      last_event_at is null
      or p_event_at > last_event_at
      or (p_event_at = last_event_at and p_status = 'rejected' and status <> 'rejected')
      or (p_event_at = last_event_at and p_status = 'retry' and status in ('approved', 'pending'))
      or (p_event_at = last_event_at and p_status = 'approved' and status = 'pending')
    );
  return found;
end;
$$;

revoke all on function public.sumsub_apply_review_event(text, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.sumsub_apply_review_event(text, text, text, text, timestamptz, text) to service_role;

alter table public.wallet_confirmation_intents
  drop constraint if exists wallet_confirmation_intents_action_check;
alter table public.wallet_confirmation_intents
  add constraint wallet_confirmation_intents_action_check check (action in (
    'username_send', 'wallet_withdrawal',
    'campaign_create', 'campaign_donate', 'campaign_submit_proof', 'campaign_approve',
    'campaign_release', 'campaign_refund', 'campaign_close_empty',
    'recurring_campaign_create', 'recurring_campaign_donate', 'recurring_campaign_submit_proof',
    'recurring_campaign_approve', 'recurring_campaign_release', 'recurring_campaign_refund',
    'recurring_campaign_close_empty',
    'cause_v1_create', 'cause_v1_donate', 'cause_v1_submit_proof', 'cause_v1_rate',
    'cause_v1_release', 'cause_v1_refund', 'cause_v1_close_empty', 'cause_v1_edit_metadata',
    'cause_v1_update_goal', 'cause_v1_set_paused', 'cause_v1_set_unlisted', 'cause_v1_end',
    'cause_v2_create', 'cause_v2_donate', 'cause_v2_submit_proof', 'cause_v2_rate', 'cause_v2_release', 'cause_v2_refund'
  ));

-- v2 creation state is isolated from the legacy v1 draft table. Public campaign
-- media uses the existing acknowledged cause media bucket; payout proof remains
-- in the private v2 receipt bucket below.
create table if not exists public.cause_campaign_v2_drafts (
  draft_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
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
create index if not exists cause_campaign_v2_drafts_owner_recent_idx
  on public.cause_campaign_v2_drafts (owner_id, updated_at desc);
create index if not exists cause_campaign_v2_drafts_published_idx
  on public.cause_campaign_v2_drafts (contract_id, campaign_id) where status = 'published';
alter table public.cause_campaign_v2_drafts enable row level security;
revoke all on public.cause_campaign_v2_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.cause_campaign_v2_drafts to service_role;
drop policy if exists "cause_campaign_v2_drafts_no_client_access" on public.cause_campaign_v2_drafts;
create policy "cause_campaign_v2_drafts_no_client_access" on public.cause_campaign_v2_drafts as restrictive
for all to anon, authenticated using (false) with check (false);

create table if not exists public.cause_campaign_v2_operations (
  operation_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  action text not null check (action in ('donate', 'submit_proof', 'rate', 'release', 'refund')),
  status text not null default 'submitting' check (status in ('submitting', 'pending', 'confirmed', 'failed')),
  transaction_hash text not null check (transaction_hash ~ '^[a-f0-9]{64}$'),
  transaction_xdr text not null check (length(transaction_xdr) between 1 and 128000),
  fee_stroops text not null check (fee_stroops ~ '^[1-9][0-9]{0,15}$'),
  amount_stroops text check (amount_stroops is null or amount_stroops ~ '^(0|[1-9][0-9]{0,38})$'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 24000),
  receipt jsonb check (receipt is null or (jsonb_typeof(receipt) = 'object' and octet_length(receipt::text) <= 12000)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unique (contract_id, transaction_hash)
);
create index if not exists cause_campaign_v2_operations_owner_recent_idx
  on public.cause_campaign_v2_operations (owner_id, created_at desc);
create index if not exists cause_campaign_v2_operations_pending_idx
  on public.cause_campaign_v2_operations (owner_id, updated_at desc)
  where status in ('submitting', 'pending');
alter table public.cause_campaign_v2_operations enable row level security;
revoke all on public.cause_campaign_v2_operations from public, anon, authenticated;
grant select, insert, update, delete on public.cause_campaign_v2_operations to service_role;
drop policy if exists "cause_campaign_v2_operations_no_client_access" on public.cause_campaign_v2_operations;
create policy "cause_campaign_v2_operations_no_client_access" on public.cause_campaign_v2_operations as restrictive
for all to anon, authenticated using (false) with check (false);

create table if not exists public.cause_campaign_v2_proofs (
  proof_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  stage_index integer not null check (stage_index between 0 and 5),
  proof_hash text not null check (proof_hash ~ '^[a-f0-9]{64}$'),
  proof_uri text not null check (length(proof_uri) between 1 and 512),
  storage_path text not null check (length(storage_path) between 1 and 512),
  metadata_json text not null check (octet_length(metadata_json) <= 24000),
  status text not null default 'prepared' check (status in ('prepared', 'confirmed', 'failed')),
  transaction_hash text check (transaction_hash is null or transaction_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  unique (contract_id, campaign_id, stage_index, proof_hash)
);
create index if not exists cause_campaign_v2_proofs_campaign_stage_idx
  on public.cause_campaign_v2_proofs (contract_id, campaign_id, stage_index, status);
alter table public.cause_campaign_v2_proofs enable row level security;
revoke all on public.cause_campaign_v2_proofs from public, anon, authenticated;
grant select, insert, update, delete on public.cause_campaign_v2_proofs to service_role;
drop policy if exists "cause_campaign_v2_proofs_no_client_access" on public.cause_campaign_v2_proofs;
create policy "cause_campaign_v2_proofs_no_client_access" on public.cause_campaign_v2_proofs as restrictive
for all to anon, authenticated using (false) with check (false);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cause-campaign-v2-proof', 'cause-campaign-v2-proof', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
update storage.buckets set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'cause-campaign-v2-proof';

drop policy if exists "cause_v2_proof_no_client_insert" on storage.objects;
create policy "cause_v2_proof_no_client_insert" on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'cause-campaign-v2-proof');
drop policy if exists "cause_v2_proof_no_client_update" on storage.objects;
create policy "cause_v2_proof_no_client_update" on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'cause-campaign-v2-proof') with check (bucket_id <> 'cause-campaign-v2-proof');
drop policy if exists "cause_v2_proof_no_client_delete" on storage.objects;
create policy "cause_v2_proof_no_client_delete" on storage.objects as restrictive
for delete to anon, authenticated using (bucket_id <> 'cause-campaign-v2-proof');
drop policy if exists "cause_v2_proof_no_client_list" on storage.objects;
create policy "cause_v2_proof_no_client_list" on storage.objects as restrictive
for select to anon, authenticated using (bucket_id <> 'cause-campaign-v2-proof');

commit;
