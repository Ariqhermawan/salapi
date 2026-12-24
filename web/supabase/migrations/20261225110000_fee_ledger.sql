-- The fees Salapi collected and the network fees it paid, one row per move (25 Dec 2026, owner request). Testnet only.
--
-- The admin panel shows where every fee came from and for whom every network fee was paid. Reading that from Horizon at each
-- view grows with every gift, and stopped at 30 days or 1,000 transactions. The cron (app/api/cron/fee-ledger, every hour) and
-- the panel itself copy what is new here (web/lib/server/feeLedger.ts), oldest first, so the newest event_id of an account is
-- also where the next read starts.
--
-- Every move of a wallet is a row, fee or not: sum(units) of an account must equal the balance Horizon reports, to the last
-- unit. That is the proof nothing is missing, and the panel says so by how much when it does not.
--
--   account       a fee wallet (its USDC) or the fee sponsor (its XLM); units is what the move did to that balance.
--   event_id      Horizon's operation id (fee wallet) or transaction paging token (sponsor). Larger than 2^53: read it as text.
--   action        network_fee only: what the person did (donate, send, claim_username, ...).
--   amount_units  what the act moved, tip_units the tip given in the same donate call. Null when not known, never guessed.
--   other         in the balance but not a fee: a personal transfer, a top-up, money moved out.
--
-- Additive only: one new table and its index. No existing row is read, changed or removed. Public on-chain facts only: whose
-- wallet it is gets joined when read. Server code reads and adds with the service role, nobody changes or removes a row, and
-- anon and authenticated get nothing. Apply before the code that uses it: without the table the money
-- pages name this file and show no figure, and every other admin page opens.
--
-- kind and action are what the app's rules said when the row was copied. After a change to those rules (PAYERS in
-- web/lib/server/adminFeeWallets.ts says which) the owner empties the table, and the next cron fills it again from Horizon:
--   truncate public.fee_ledger;
--
-- Rollback (down). Everything in it can be read from Horizon again:
--   drop table if exists public.fee_ledger;

begin;

create table if not exists public.fee_ledger (
  account      text     not null check (account ~ '^G[A-Z2-7]{55}$'),
  event_id     bigint   not null check (event_id > 0),
  leg          smallint not null default 0 check (leg >= 0),                -- 2nd transfer to the same wallet in one operation
  kind         text     not null check (kind in ('cause_withdrawal', 'cause_refund', 'gift_tip', 'tip', 'withdrawal_fee', 'network_fee', 'other')),
  action       text,
  units        bigint   not null check (units <> 0),                        -- signed: + in, - out
  amount_units bigint   check (amount_units > 0),
  tip_units    bigint   check (tip_units > 0),
  payer_wallet text,
  to_wallet    text,
  contract_id  text,
  campaign_id  bigint,
  tx_hash      text     not null check (tx_hash ~ '^[a-f0-9]{64}$'),
  occurred_at  timestamptz not null,                                        -- ledger time
  created_at   timestamptz not null default now(),
  primary key (account, event_id, leg)
);
create index if not exists fee_ledger_newest_idx on public.fee_ledger (occurred_at desc);

alter table public.fee_ledger enable row level security;
revoke all on public.fee_ledger from public, anon, authenticated, service_role;
grant select, insert on public.fee_ledger to service_role;

commit;
