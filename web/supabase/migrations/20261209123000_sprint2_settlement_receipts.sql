create table public.sprint2_settlement_receipts (
  intent_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  network text not null default 'testnet' check (network = 'testnet'),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  action text not null check (action in ('create', 'donate', 'submit_proof', 'approve', 'release', 'refund')),
  request jsonb not null check (jsonb_typeof(request) = 'object' and octet_length(request::text) <= 8192),
  review text[] not null,
  transaction_xdr text not null check (length(transaction_xdr) between 1 and 128000),
  fee_stroops text not null check (fee_stroops ~ '^[1-9][0-9]{0,15}$'),
  expires_at timestamptz not null,
  transaction_hash text unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
  status text not null default 'review' check (status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed')),
  receipt jsonb check (receipt is null or jsonb_typeof(receipt) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status in ('review', 'cancelled')) = (transaction_hash is null))
);

create unique index sprint2_settlement_one_unresolved_wallet
  on public.sprint2_settlement_receipts (wallet_address)
  where status in ('submitting', 'pending');

create index sprint2_settlement_receipts_owner_recent
  on public.sprint2_settlement_receipts (owner_id, wallet_address, updated_at desc)
  where transaction_hash is not null;

alter table public.sprint2_settlement_receipts enable row level security;
revoke all on public.sprint2_settlement_receipts from public, anon, authenticated;
grant select, insert, update on public.sprint2_settlement_receipts to service_role;
