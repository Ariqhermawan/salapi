-- Transaction receipts (Instawards Sprint 2 D4, 17 Dec 2026): a confirmed @username Send keeps a server-side receipt,
-- and every status a receipt passes through is kept in an audit trail. Today a Send's hash reaches only the browser:
-- if the tab closes while the transfer is unresolved, nothing on the server knows which envelope was submitted.
--
-- Additive only: two new tables, their indexes and row level security. No existing row is read, changed or removed,
-- and no existing column, constraint or grant changes. Nothing reads or writes these tables until the Confirm and
-- reconcile code that uses them is live (apply this migration first, deploy that code after).
--
-- wallet_send_receipts: one row per reviewed Send that reached submission.
--   * Written by the server only (service role), inside Confirm (app/actions.ts confirmUsernameSend), after the
--     reviewed intent is consumed and the signed envelope's hash is known, and BEFORE the envelope is submitted. If
--     the row cannot be written, nothing is submitted. Its intent_id is the consumed confirmation intent's id.
--   * transaction_hash is the hash the network knows the confirmed envelope by (the sponsor's fee-bump hash while
--     network fees are sponsored). It is never replaced: a retry offers the same envelope again, and a new spend needs
--     a new review. inner_hash is the participant-signed inner transaction's hash when the fee was sponsored.
--   * max_time is the envelope's upper time bound. A receipt becomes 'expired' only when RPC no longer finds the
--     hash and a closed ledger is already past max_time, so the envelope can never be included.
--   * receipt is the snapshot of the confirmed result (ledger, transfer events, fee charged), kept so the record
--     outlives the RPC history window. A 'confirmed' row always carries it.
--   * There is deliberately no "one unresolved receipt per wallet" index: Send keeps working while the expired-envelope
--     recovery is proven in the Sprint 2 settlement pilot first.
--   * amount_units and fee_stroops are seven-decimal integers as text (USDC units or XLM stroops); no float.
--
-- transaction_receipt_events: the audit trail, one row per observed status change or RPC observation, for Send
--   receipts and for the Sprint 2 settlement pilot's receipts. Append-only by privilege: the service role may select
--   and insert, never update or delete.
--
-- sprint2_settlement_receipts (Sprint 2 settlement pilot, only where 20261209123000 was applied): its status check
--   also allows 'expired', so an envelope that can no longer be included releases the pilot's one-unresolved-per-wallet
--   lock. The change only widens a check; it runs only if that table exists, so this file applies to Production too.
--
-- Clients read and write neither table: every privilege is revoked from anon and authenticated, and a restrictive
-- policy refuses them even if a grant is added later. Owners see their receipts through server actions.
--
-- Rollback (down). Safe while no deployed code writes these tables; afterwards it removes Send receipts and the
-- audit trail, so ask the owner first.
--   drop table if exists public.transaction_receipt_events;
--   drop table if exists public.wallet_send_receipts;
--   (pilot only, once no row is 'expired') restore sprint2_settlement_receipts_status_check without 'expired'.

begin;

create table if not exists public.wallet_send_receipts (
  intent_id uuid primary key references public.wallet_confirmation_intents (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  network text not null default 'testnet' check (network = 'testnet'),
  asset text not null check (asset in ('XLM', 'USDC')),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  method text not null check (method in ('transfer', 'tip')),
  recipient text not null check (recipient ~ '^G[A-Z2-7]{55}$'),
  amount_units text not null check (amount_units ~ '^[1-9][0-9]{0,38}$'),
  fee_stroops text not null check (fee_stroops ~ '^[1-9][0-9]{0,15}$'),
  transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
  inner_hash text unique check (inner_hash ~ '^[a-f0-9]{64}$'),
  max_time timestamptz not null,
  status text not null default 'submitting' check (status in ('submitting', 'pending', 'confirmed', 'failed', 'expired')),
  receipt jsonb check (receipt is null or (jsonb_typeof(receipt) = 'object' and octet_length(receipt::text) <= 16384)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (wallet_address <> recipient),
  check (inner_hash is null or inner_hash <> transaction_hash),
  check (status <> 'confirmed' or receipt is not null)
);
create index if not exists wallet_send_receipts_owner_recent_idx
  on public.wallet_send_receipts (owner_id, wallet_address, updated_at desc);
create index if not exists wallet_send_receipts_unresolved_idx
  on public.wallet_send_receipts (max_time) where status in ('submitting', 'pending');

create table if not exists public.transaction_receipt_events (
  id bigint generated always as identity primary key,
  source text not null check (source in ('send', 'settlement')),
  intent_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  transaction_hash text check (transaction_hash ~ '^[a-f0-9]{64}$'),
  from_status text check (from_status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired')),
  to_status text not null check (to_status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired')),
  rpc_status text check (rpc_status in ('SUCCESS', 'FAILED', 'NOT_FOUND', 'PENDING', 'DUPLICATE', 'TRY_AGAIN_LATER', 'ERROR', 'UNREACHABLE')),
  ledger bigint check (ledger > 0),
  detail jsonb check (detail is null or (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 4096)),
  observed_at timestamptz not null default now()
);
create index if not exists transaction_receipt_events_intent_idx
  on public.transaction_receipt_events (source, intent_id, id);

alter table public.wallet_send_receipts enable row level security;
revoke all on public.wallet_send_receipts from public, anon, authenticated, service_role;
grant select, insert, update on public.wallet_send_receipts to service_role;
drop policy if exists "wallet_send_receipts_no_client_access" on public.wallet_send_receipts;
create policy "wallet_send_receipts_no_client_access" on public.wallet_send_receipts as restrictive
  for all to anon, authenticated using (false) with check (false);

alter table public.transaction_receipt_events enable row level security;
revoke all on public.transaction_receipt_events from public, anon, authenticated, service_role;
grant select, insert on public.transaction_receipt_events to service_role;
drop policy if exists "transaction_receipt_events_no_client_access" on public.transaction_receipt_events;
create policy "transaction_receipt_events_no_client_access" on public.transaction_receipt_events as restrictive
  for all to anon, authenticated using (false) with check (false);

do $$
begin
  if to_regclass('public.sprint2_settlement_receipts') is not null then
    alter table public.sprint2_settlement_receipts drop constraint if exists sprint2_settlement_receipts_status_check;
    alter table public.sprint2_settlement_receipts add constraint sprint2_settlement_receipts_status_check
      check (status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired'));
  end if;
end
$$;

commit;
