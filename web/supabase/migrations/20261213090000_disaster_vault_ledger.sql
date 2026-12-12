-- Disaster Vault monthly ledger (owner decision, 13 Dec 2026): Activity shows "total collected in <month>", resetting at
-- 00:00 WIB on the 1st, with the past months to tap. The Stellar RPC keeps only 7 days of events on Testnet, so the cron
-- (app/api/cron/vault-ledger, every 6 hours) copies every gift, Cause fee arrival and payout here, once per event id.
-- One `opening` row per vault holds the money from before the ledger started, dated at the vault's deployment.
--
-- Additive only: one new table and its index. No existing row is read, changed or removed. Public on-chain facts only
-- (no user id, no wallet). Server code reads and writes it with the service role; anon and authenticated get nothing.
-- amount_units is the token's smallest unit (7 decimals), never a float.

begin;

create table if not exists public.disaster_vault_ledger (
  vault_key text not null check (vault_key ~ '^[a-z0-9-]{1,32}$'),
  event_id text not null check (event_id ~ '^[0-9]{19}-[0-9]{10}$' or event_id = 'opening'),
  kind text not null check (kind in ('gift', 'cause_fee', 'payout', 'opening')),
  amount_units numeric(39, 0) not null check (amount_units > 0),
  occurred_at timestamptz not null,
  ledger integer check (ledger > 0),
  tx_hash text check (tx_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  primary key (vault_key, event_id),
  check ((kind = 'opening') = (event_id = 'opening'))
);
create index if not exists disaster_vault_ledger_month_idx on public.disaster_vault_ledger (vault_key, occurred_at);

alter table public.disaster_vault_ledger enable row level security;
revoke all on public.disaster_vault_ledger from public, anon, authenticated;
grant select, insert on public.disaster_vault_ledger to service_role;

commit;
