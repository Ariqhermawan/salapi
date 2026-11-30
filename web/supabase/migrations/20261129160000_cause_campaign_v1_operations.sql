-- Owner-bound recovery records for Cause v1 writes. The unsigned XDR and exact
-- intent payload let the server safely rebroadcast the same envelope after a
-- lost response; browser roles never read these records.
begin;

create table if not exists public.cause_campaign_v1_operations (
  operation_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null check (contract_id = 'CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  action text not null check (action in ('donate', 'submit_proof', 'rate', 'release', 'refund', 'close_empty', 'edit_metadata', 'update_goal', 'set_paused', 'set_unlisted', 'end')),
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

create index if not exists cause_campaign_v1_operations_owner_recent_idx
  on public.cause_campaign_v1_operations (owner_id, created_at desc);
create index if not exists cause_campaign_v1_operations_pending_idx
  on public.cause_campaign_v1_operations (owner_id, updated_at desc)
  where status in ('submitting', 'pending');

alter table public.cause_campaign_v1_operations enable row level security;
revoke all on public.cause_campaign_v1_operations from public, anon, authenticated;
grant select, insert, update, delete on public.cause_campaign_v1_operations to service_role;
drop policy if exists "cause_campaign_v1_operations_no_client_access" on public.cause_campaign_v1_operations;
create policy "cause_campaign_v1_operations_no_client_access" on public.cause_campaign_v1_operations as restrictive
for all to anon, authenticated using (false) with check (false);

commit;
