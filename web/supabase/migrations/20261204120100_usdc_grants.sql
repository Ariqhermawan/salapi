-- USDC migration PR-02: server-only state for the 100 Testnet USDC grant (DESIGN §1.6).
--
-- One row per user and Testnet network epoch. The row drives the grant state machine
-- (pending -> preparing -> submitted -> paid, or failed / skipped) that PR-14 copies from the referral
-- payout flow: the signed envelope's hash and XDR are saved as "submitted" before submission and are
-- only ever resubmitted unchanged, then reconciled by hash. A confirmed failure moves the hash into
-- previous_hashes and returns the row to pending.
--
-- network_epoch is part of the key [C7]: after a Testnet reset the owner bumps USDC_GRANT_EPOCH, the
-- re-grant is a new row with the next epoch, and the paid row of the old epoch stays as the audit trail.
-- One grant per user and one per wallet in each epoch (R8). It has no default, so every insert must name
-- the epoch: an insert that left it out after a bump would hit the old epoch's paid row (23505) and the
-- re-grant would be skipped silently.
--
-- user_id has no foreign key to auth.users, like cause_reports.reporter_id: deleting an auth user (an admin
-- script does) must not cascade away a paid row, the only record of a treasury payment, or shrink the [C5]
-- daily cap count.
--
-- Every hash moved to previous_hashes costs one attempt, a confirmed failure and a [C5] rebuild of a missing
-- envelope alike, so cardinality(previous_hashes) <= attempt and both stay within the attempt bound.
-- submitted_at is set each time an envelope is saved as submitted; the [C5] daily cap counts it, not
-- created_at, so a pending backlog older than 24 h still counts when the sweep submits it.
--
-- No new lock table: grants take the existing referral_reward_treasury_lock row (lock_id = 1), which
-- already grants service_role select/update, because grants and referral payouts share one treasury
-- sequence number (R6).
--
-- Additive only: one new table, one index and the same no-client-access RLS as referral_reward_payouts.
-- Nothing reads or writes this table until PR-14 ships and USDC_GRANT_MODE is set, so the app is unchanged.
--
-- Rollback (down). Only while the table is empty; check first, read-only:
--   select count(*) from public.usdc_grants;   -- must be 0
-- then:
--   drop table if exists public.usdc_grants;
-- Once any row exists, never drop or truncate it: a paid row is the only record of a 100 USDC treasury
-- payment, and no data is deleted. Stop new grants with USDC_GRANT_MODE=off instead (submitted rows keep
-- reconciling, [C5]).

begin;

create table if not exists public.usdc_grants (
  user_id uuid not null,
  network_epoch smallint not null check (network_epoch between 1 and 100),
  wallet_public_key text not null check (wallet_public_key ~ '^G[A-Z2-7]{55}$'),
  network text not null default 'testnet' check (network = 'testnet'),
  -- Circle Testnet USDC (lib/wallet-activity.ts USDC_TESTNET_ISSUER).
  asset_issuer text not null default 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
    check (asset_issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
  -- 100 USDC in seven-decimal units.
  amount_units text not null default '1000000000' check (amount_units = '1000000000'),
  origin text not null check (origin in ('signup', 'sweep', 'backfill', 'manual')),
  status text not null default 'pending'
    check (status in ('pending', 'preparing', 'submitted', 'paid', 'failed', 'skipped')),
  skip_reason text check (skip_reason is null or skip_reason in
    ('trustline_unauthorized', 'line_full', 'ineligible_user', 'wallet_invalid')),
  with_trustline boolean,
  attempt smallint not null default 0 check (attempt between 0 and 10),
  treasury_public_key text check (treasury_public_key is null or treasury_public_key ~ '^G[A-Z2-7]{55}$'),
  transaction_hash text unique check (transaction_hash is null or transaction_hash ~ '^[a-f0-9]{64}$'),
  transaction_xdr text check (transaction_xdr is null or octet_length(transaction_xdr) between 1 and 8192),
  previous_hashes text[] not null default '{}' check (cardinality(previous_hashes) <= 10),
  lease_token uuid,
  lease_until timestamptz,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint usdc_grants_pkey primary key (user_id, network_epoch),
  constraint usdc_grants_wallet_epoch unique (wallet_public_key, network_epoch),
  constraint usdc_grants_lease check ((lease_token is null) = (lease_until is null)),
  constraint usdc_grants_tx_state check (
    (status in ('pending', 'preparing', 'skipped') and transaction_hash is null and transaction_xdr is null
      and treasury_public_key is null)
    or (status in ('submitted', 'paid', 'failed') and transaction_hash is not null and transaction_xdr is not null
      and treasury_public_key is not null)
  ),
  constraint usdc_grants_skip check ((status = 'skipped') = (skip_reason is not null)),
  constraint usdc_grants_hashes_per_attempt check (cardinality(previous_hashes) <= attempt),
  constraint usdc_grants_submitted_at check (status not in ('submitted', 'paid', 'failed') or submitted_at is not null)
);

-- The sweep cron picks up open rows, oldest first.
create index if not exists usdc_grants_open_idx on public.usdc_grants (status, updated_at)
  where status in ('pending', 'preparing', 'submitted');

alter table public.usdc_grants enable row level security;
revoke all on public.usdc_grants from public, anon, authenticated, service_role;
grant select, insert, update on public.usdc_grants to service_role;
drop policy if exists "usdc_grants_no_client_access" on public.usdc_grants;
create policy "usdc_grants_no_client_access" on public.usdc_grants as restrictive
for all to anon, authenticated using (false) with check (false);

commit;
