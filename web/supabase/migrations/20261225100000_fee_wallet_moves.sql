-- Moves of USDC out of Salapi's own fee wallets, made from the admin panel (25 Dec 2026, owner request). Testnet only.
--
-- One row is one move an admin prepared (`review`), and it moves money at most once. web/lib/server/feeWalletMoves.ts holds
-- the rules, and the trigger below refuses any other step for every role, the table owner included:
--   review -> sending (the hash is saved in the same update, before the payment leaves) -> done | failed
--
--   actor_id            the admin who prepared it. Only that admin can confirm it. No foreign key on purpose: this is a record
--                       of who moved money, and it outlives the account.
--   destination_name    the @username the admin typed, when it was one; `destination` is the wallet it named.
--   amount_units        seven decimals (one USDC is 10000000).
--   payment_xdr         the exact unsigned payment that was reviewed; payment_inner_hash is its hash. No key is stored.
--   payment_max_time    unix seconds: after it the payment is no longer valid, so it is the review's expiry too.
--   transaction_hash    the hash the network knows it by (the sponsor's fee-bump). With `done` this becomes the hash Stellar
--                       keeps the landed transaction under.
--   failure             fee: the fee sponsor refused, not_sent: it never left Salapi, not_landed: it left and did not land.
--                       In all three the money did not move.
--
-- A move stays `sending` while nobody can say what became of it, and its wallet makes no other move until then. The app never
-- sends again on a guess. Once Horizon answers 404 for BOTH transaction_hash and payment_inner_hash, and its newest ledger
-- closed more than 30 seconds after payment_max_time, it can never land; the owner may then close it:
--   update public.fee_wallet_moves set status = 'failed', failure = 'not_landed', completed_at = now()
--     where id = '<id>' and status = 'sending';
--
-- Additive only: no existing row, table or constraint is read or changed. While the table is missing the panel shows balances
-- and fees, and offers no move.
--
-- Rollback (down). Only while nothing was moved; check first, read-only:
--   select count(*) from public.fee_wallet_moves where status <> 'review';      -- must be 0
-- then:
--   drop table if exists public.fee_wallet_moves;
--   drop function if exists public.fee_wallet_moves_guard();

begin;

create table if not exists public.fee_wallet_moves (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  wallet_address text not null constraint fee_wallet_moves_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  destination text not null constraint fee_wallet_moves_destination_check check (destination ~ '^(G[A-Z2-7]{55}|M[A-Z2-7]{68})$'),
  destination_name text constraint fee_wallet_moves_name_check check (destination_name ~ '^[a-z0-9_]{3,32}$'),
  memo text not null default '' constraint fee_wallet_moves_memo_check check (octet_length(memo) <= 28),
  amount_units bigint not null constraint fee_wallet_moves_amount_check check (amount_units > 0),
  status text not null default 'review' constraint fee_wallet_moves_status_check check (status in ('review', 'sending', 'done', 'failed')),
  failure text constraint fee_wallet_moves_failure_check check (failure in ('fee', 'not_sent', 'not_landed')),
  payment_xdr text not null constraint fee_wallet_moves_xdr_check check (length(payment_xdr) <= 4096),
  payment_inner_hash text not null constraint fee_wallet_moves_inner_check check (payment_inner_hash ~ '^[a-f0-9]{64}$'),
  payment_sequence bigint not null,
  payment_max_time bigint not null,
  transaction_hash text constraint fee_wallet_moves_hash_check check (transaction_hash ~ '^[a-f0-9]{64}$'),
  sent_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fee_wallet_moves_other_wallet_check check (destination <> wallet_address),
  constraint fee_wallet_moves_sent_check check ((status = 'review') = (transaction_hash is null) and (status = 'review') = (sent_at is null)),
  constraint fee_wallet_moves_closed_check check ((status in ('done', 'failed')) = (completed_at is not null)
    and (status = 'failed') = (failure is not null))
);

-- One payment under way per wallet, so two moves never use the same sequence number.
create unique index if not exists fee_wallet_moves_one_sending on public.fee_wallet_moves (wallet_address) where status = 'sending';
create index if not exists fee_wallet_moves_newest on public.fee_wallet_moves (created_at desc);

-- A trigger function cannot be called directly, so it needs no execute grant or revoke.
create or replace function public.fee_wallet_moves_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.actor_id, new.wallet_address, new.destination, new.destination_name, new.memo, new.amount_units, new.payment_xdr,
      new.payment_inner_hash, new.payment_sequence, new.payment_max_time, new.created_at)
    is distinct from
     (old.id, old.actor_id, old.wallet_address, old.destination, old.destination_name, old.memo, old.amount_units, old.payment_xdr,
      old.payment_inner_hash, old.payment_sequence, old.payment_max_time, old.created_at)
  then
    raise exception 'fee_wallet_moves: a reviewed move never changes';
  end if;
  if not (old.status = 'review' and new.status = 'sending' or old.status = 'sending' and new.status in ('done', 'failed')) then
    raise exception 'fee_wallet_moves: % cannot become %', old.status, new.status;
  end if;
  -- Only as it lands is Stellar's own answer kept: the hash the landed transaction is stored under.
  if old.status = 'sending' and (new.sent_at is distinct from old.sent_at
    or new.status = 'failed' and new.transaction_hash is distinct from old.transaction_hash)
  then
    raise exception 'fee_wallet_moves: a sent payment never changes its hash';
  end if;
  return new;
end;
$$;

drop trigger if exists fee_wallet_moves_guard on public.fee_wallet_moves;
create trigger fee_wallet_moves_guard before update on public.fee_wallet_moves
  for each row execute function public.fee_wallet_moves_guard();

alter table public.fee_wallet_moves enable row level security;
revoke all on public.fee_wallet_moves from public, anon, authenticated, service_role;
grant select, insert, update (status, failure, transaction_hash, sent_at, completed_at) on public.fee_wallet_moves to service_role;
drop policy if exists "fee_wallet_moves_no_client_access" on public.fee_wallet_moves;
create policy "fee_wallet_moves_no_client_access" on public.fee_wallet_moves as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
