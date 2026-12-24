-- Cause v5: money of a stopped cause goes back to its donors (24 Dec 2026, owner decisions of 23 and 24 Dec 2026).
--
-- When Salapi stops a cause, a withdrawal whose money is still in the cause's own wallet no longer goes to the exchange. It
-- belongs to the donors whose money it was, in proportion to their shares just before that withdrawal; later donors have no
-- part. lib/cause-v5-returns.ts works the parts out, and each donor takes theirs from the cause's page.
--
--   cause_v5_withdrawals.status 'returning'   held -> returning, once and for good: nothing else can follow.
--   cause_v5_returns                          one row per donor of that withdrawal, all saved in one statement. The trigger
--                                             refuses a set that does not add up to exactly what waits in the cause wallet.
--
--   status    waiting -> paying (its hashes are saved BEFORE the payment is submitted) -> paid, or waiting again once that
--             payment provably did not land. One payment at a time per withdrawal: they share one wallet's numbers.
--   wallet_address    who is paid, and it never changes. Null: gifts the contract knows and Salapi has no record of. No one
--                     can take that part in the app; it stays in the cause wallet.
--   payment_sequence  while waiting: the number the next payment out of that wallet must use, as in cause_v5_withdrawals.
--
-- Two records the parts are worked out from:
--   cause_v5_withdrawals.donated_units        all the cause had been given when this withdrawal was seen to land. Money that
--                                             came later has no part of it. Null on rows from before this migration.
--   cause_v5_left_gifts                       gifts to a Cause v5 whose donor deleted their account. Their own rows go with
--                                             the account; without this copy that money would count as nobody's and lower
--                                             the other donors' parts. No account id: a wallet, a hash and an amount, which
--                                             Stellar shows to everybody. Written by a trigger only.
--
-- A payment stays `paying` when its number was used and nobody can say by what: the app never sends again on a guess. Once
-- Horizon answers 404 for BOTH payment_hash and payment_inner_hash, and its newest ledger closed more than 30 seconds after
-- payment_max_time, it can never land; the owner may then free it (the trigger allows this step):
--   update public.cause_v5_returns set status = 'waiting', payment_sequence = payment_sequence + 1 where id = '<id>' and status = 'paying';
--
-- No existing row is changed or removed. Postgres checks the existing rows against the new status list, so it stops without
-- changing anything if one holds another value. Apply after 20261224100000 and BEFORE the code that uses it. That code is
-- safe without it: the parts can't be read, the donor's page says so, and the refund from the contract works as before.
-- The code already live does not know 'returning'. It writes none, so none can exist before the new code is live.
-- Compare first, read-only, and stop if the live function is not 20261224100000's, or the list is not the five old values:
--   select pg_get_functiondef('public.cause_v5_withdrawals_guard()'::regprocedure);
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'cause_v5_withdrawals_status_check';
--
-- Donors who deleted their account before this ran left no row to copy. Their gifts count as money nobody has a record of.
--
-- Rollback (down). Only while nothing goes back to anyone; check first, read-only:
--   select count(*) from public.cause_v5_withdrawals where status = 'returning';      -- must be 0
--   select count(*) from public.cause_v5_returns;                                     -- must be 0
--   select count(*) from public.cause_v5_left_gifts;                                  -- keep a copy when it is not 0
-- then:
--   drop trigger if exists cause_v5_keep_left_gift on public.cause_campaign_v2_operations;
--   drop function if exists public.cause_v5_keep_left_gift();
--   drop table if exists public.cause_v5_left_gifts;
--   drop table if exists public.cause_v5_returns;
--   drop function if exists public.cause_v5_returns_guard();
--   drop function if exists public.cause_v5_returns_whole();
--   re-run the `create or replace function public.cause_v5_withdrawals_guard()` of 20261224100000
--   alter table public.cause_v5_withdrawals drop column if exists donated_units;
--   alter table public.cause_v5_withdrawals drop constraint cause_v5_withdrawals_status_check, add constraint
--     cause_v5_withdrawals_status_check check (status in ('withdrawing', 'not_withdrawn', 'held', 'forwarding', 'forwarded'));

begin;

alter table public.cause_v5_withdrawals drop constraint if exists cause_v5_withdrawals_status_check;
alter table public.cause_v5_withdrawals add constraint cause_v5_withdrawals_status_check
  check (status in ('withdrawing', 'not_withdrawn', 'held', 'forwarding', 'forwarded', 'returning'));

alter table public.cause_v5_withdrawals add column if not exists donated_units bigint
  constraint cause_v5_withdrawals_donated_check check (donated_units >= gross_units);
grant update (donated_units) on public.cause_v5_withdrawals to service_role;

-- 20261224100000's function with one step more, held -> returning, and donated_units, which is saved as the money lands.
create or replace function public.cause_v5_withdrawals_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.owner_id, new.wallet_address, new.contract_id, new.campaign_id, new.withdrawal_index, new.gross_units,
      new.arrive_units, new.vault_units, new.salapi_units, new.organizer_units, new.note, new.withdraw_hash,
      new.withdraw_inner_hash, new.withdraw_max_time, new.created_at, new.earlier_addresses)
    is distinct from
     (old.id, old.owner_id, old.wallet_address, old.contract_id, old.campaign_id, old.withdrawal_index, old.gross_units,
      old.arrive_units, old.vault_units, old.salapi_units, old.organizer_units, old.note, old.withdraw_hash,
      old.withdraw_inner_hash, old.withdraw_max_time, old.created_at, old.earlier_addresses)
  then
    raise exception 'cause_v5_withdrawals: a saved withdrawal never changes its cause, amounts or earlier addresses';
  end if;
  if new.donated_units is distinct from old.donated_units and not (old.status = 'withdrawing' and new.status = 'held') then
    raise exception 'cause_v5_withdrawals: what donors had given is saved once, as the withdrawal lands';
  end if;
  if (new.exchange, new.destination, new.memo, new.practice, new.first_to_address)
    is distinct from (old.exchange, old.destination, old.memo, old.practice, old.first_to_address)
  then
    if old.status <> 'held' or new.status <> 'held' or new.withdrawn_at is distinct from old.withdrawn_at then
      raise exception 'cause_v5_withdrawals: an address changes only while the money waits in the cause wallet';
    end if;
    new.earlier_addresses := old.earlier_addresses || jsonb_build_array(jsonb_build_object('exchange', old.exchange,
      'destination', old.destination, 'memo', old.memo, 'practice', old.practice, 'first_to_address', old.first_to_address,
      'until', now()));
  end if;
  if old.status = 'held' and new.status = 'forwarding' then
    if new.forward_attempts <> old.forward_attempts + 1 or new.forward_hash is not distinct from old.forward_hash
      or (old.forward_sequence is not null and new.forward_sequence is distinct from old.forward_sequence)
    then
      raise exception 'cause_v5_withdrawals: a payment is made again only as a new attempt on the recorded sequence number';
    end if;
  elsif new.status is distinct from old.status and not (
    old.status = 'withdrawing' and new.status in ('held', 'not_withdrawn')
    or old.status = 'forwarding' and new.status in ('held', 'forwarded')
    or old.status = 'held' and new.status = 'returning')
  then
    raise exception 'cause_v5_withdrawals: % cannot become %', old.status, new.status;
  elsif new.forward_attempts <> old.forward_attempts or new.forward_hash is distinct from old.forward_hash
    or new.forward_inner_hash is distinct from old.forward_inner_hash or new.forward_max_time is distinct from old.forward_max_time
    or (new.forward_sequence is distinct from old.forward_sequence
      and not (old.status = 'forwarding' and new.status = 'held'
        and (new.forward_sequence is null or new.forward_sequence = old.forward_sequence + 1)))
  then
    raise exception 'cause_v5_withdrawals: a sent payment never changes its hash or sequence number';
  end if;
  if old.seen_at is not null and new.seen_at is distinct from old.seen_at then
    raise exception 'cause_v5_withdrawals: an arrival is confirmed once';
  end if;
  return new;
end;
$$;

create table if not exists public.cause_v5_returns (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null references public.cause_v5_withdrawals (id),
  wallet_address text constraint cause_v5_returns_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  units bigint not null constraint cause_v5_returns_units_check check (units > 0),
  status text not null default 'waiting' constraint cause_v5_returns_status_check check (status in ('waiting', 'paying', 'paid')),
  attempts integer not null default 0 constraint cause_v5_returns_attempts_check check (attempts >= 0),
  payment_hash text unique constraint cause_v5_returns_hash_check check (payment_hash ~ '^[a-f0-9]{64}$'),
  payment_inner_hash text constraint cause_v5_returns_inner_check check (payment_inner_hash ~ '^[a-f0-9]{64}$'),
  payment_sequence bigint,
  payment_max_time bigint,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cause_v5_returns_payment_check check (status = 'waiting'
    or (wallet_address is not null and attempts > 0 and payment_hash is not null and payment_inner_hash is not null
      and payment_sequence is not null and payment_max_time is not null)),
  constraint cause_v5_returns_paid_check check ((status = 'paid') = (paid_at is not null))
);

-- One part per donor and withdrawal, and one payment on its way per withdrawal.
create unique index if not exists cause_v5_returns_one_per_donor on public.cause_v5_returns (withdrawal_id, coalesce(wallet_address, ''));
create unique index if not exists cause_v5_returns_one_paying on public.cause_v5_returns (withdrawal_id) where status = 'paying';

-- Trigger functions cannot be called directly, so they need no execute grant or revoke.
-- After each insert: the parts of a withdrawal are what waits in its cause wallet, to the unit, and only once it goes back.
create or replace function public.cause_v5_returns_whole() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from (select distinct withdrawal_id from added) as one
    left join public.cause_v5_withdrawals as taken on taken.id = one.withdrawal_id
    where taken.status is distinct from 'returning'
      or taken.arrive_units is distinct from (select sum(part.units) from public.cause_v5_returns as part where part.withdrawal_id = one.withdrawal_id))
  then
    raise exception 'cause_v5_returns: the parts must add up to exactly the money that waits in the cause wallet';
  end if;
  return null;
end;
$$;

create or replace function public.cause_v5_returns_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.withdrawal_id, new.wallet_address, new.units, new.created_at)
    is distinct from (old.id, old.withdrawal_id, old.wallet_address, old.units, old.created_at)
  then
    raise exception 'cause_v5_returns: a donor''s part never changes its amount or wallet';
  end if;
  if old.status = 'waiting' and new.status = 'paying' then
    if new.attempts <> old.attempts + 1 or new.payment_hash is not distinct from old.payment_hash then
      raise exception 'cause_v5_returns: a part is paid again only as a new attempt';
    end if;
    -- The payments of one withdrawal share one wallet's numbers. Its row is locked first, so a payment that another request
    -- records at the same moment is seen here, and none is ever made on a number that was used.
    perform 1 from public.cause_v5_withdrawals where id = new.withdrawal_id for update;
    if exists (select 1 from public.cause_v5_returns as part where part.withdrawal_id = new.withdrawal_id
      and (part.status = 'paid' and part.payment_sequence >= new.payment_sequence
        or part.status = 'waiting' and part.payment_sequence > new.payment_sequence))
    then
      raise exception 'cause_v5_returns: another payment already used that number';
    end if;
  elsif new.status is distinct from old.status and not (old.status = 'paying' and new.status in ('waiting', 'paid')) then
    raise exception 'cause_v5_returns: % cannot become %', old.status, new.status;
  elsif new.attempts <> old.attempts or new.payment_hash is distinct from old.payment_hash
    or new.payment_inner_hash is distinct from old.payment_inner_hash or new.payment_max_time is distinct from old.payment_max_time
    or new.paid_at is distinct from old.paid_at and new.status = old.status
    or (new.payment_sequence is distinct from old.payment_sequence
      and not (old.status = 'paying' and new.status = 'waiting' and new.payment_sequence = old.payment_sequence + 1))
  then
    raise exception 'cause_v5_returns: a sent payment never changes its hash or number';
  end if;
  return new;
end;
$$;

drop trigger if exists cause_v5_returns_whole on public.cause_v5_returns;
create trigger cause_v5_returns_whole after insert on public.cause_v5_returns
  referencing new table as added for each statement execute function public.cause_v5_returns_whole();
drop trigger if exists cause_v5_returns_guard on public.cause_v5_returns;
create trigger cause_v5_returns_guard before update on public.cause_v5_returns
  for each row execute function public.cause_v5_returns_guard();

create table if not exists public.cause_v5_left_gifts (
  contract_id text not null constraint cause_v5_left_gifts_contract_check check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null constraint cause_v5_left_gifts_campaign_check check (campaign_id ~ '^[1-9][0-9]{0,19}$'),
  transaction_hash text not null constraint cause_v5_left_gifts_hash_check check (transaction_hash ~ '^[a-f0-9]{64}$'),
  wallet_address text not null constraint cause_v5_left_gifts_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  amount_stroops text not null constraint cause_v5_left_gifts_amount_check check (amount_stroops ~ '^[1-9][0-9]{0,18}$'),
  status text not null constraint cause_v5_left_gifts_status_check check (status in ('submitting', 'pending', 'confirmed')),
  primary key (contract_id, transaction_hash)
);

-- Runs for every deleted row, also when the account's deletion takes it along: that deletion is made by another role, so
-- the function runs as its owner. If the copy can't be written, the account is not deleted either.
create or replace function public.cause_v5_keep_left_gift() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.cause_v5_left_gifts (contract_id, campaign_id, transaction_hash, wallet_address, amount_stroops, status)
  values (old.contract_id, old.campaign_id, old.transaction_hash, old.wallet_address, old.amount_stroops, old.status)
  on conflict do nothing;
  return null;
end;
$$;

-- 'cause_v5_donate' is what lib/server/causeV5Gifts.ts saves with every gift to a Cause v5.
drop trigger if exists cause_v5_keep_left_gift on public.cause_campaign_v2_operations;
create trigger cause_v5_keep_left_gift after delete on public.cause_campaign_v2_operations
  for each row when (old.action = 'donate' and old.status <> 'failed' and old.payload ->> 'kind' = 'cause_v5_donate')
  execute function public.cause_v5_keep_left_gift();

alter table public.cause_v5_left_gifts enable row level security;
revoke all on public.cause_v5_left_gifts from public, anon, authenticated, service_role;
grant select on public.cause_v5_left_gifts to service_role;
drop policy if exists "cause_v5_left_gifts_no_client_access" on public.cause_v5_left_gifts;
create policy "cause_v5_left_gifts_no_client_access" on public.cause_v5_left_gifts as restrictive
  for all to anon, authenticated using (false) with check (false);

alter table public.cause_v5_returns enable row level security;
revoke all on public.cause_v5_returns from public, anon, authenticated, service_role;
grant select, insert, update (status, attempts, payment_hash, payment_inner_hash, payment_sequence, payment_max_time, paid_at,
  updated_at) on public.cause_v5_returns to service_role;
drop policy if exists "cause_v5_returns_no_client_access" on public.cause_v5_returns;
create policy "cause_v5_returns_no_client_access" on public.cause_v5_returns as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
