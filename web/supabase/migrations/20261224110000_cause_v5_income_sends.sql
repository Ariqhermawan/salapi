-- Cause v5: the organizer's fee and tips sent on to their exchange (24 Dec 2026, owner decision of 24 Dec 2026).
--
-- The contract pays the fee and tips only to the organizer's Personal wallet, and only after a proof. Sending them to an
-- exchange is therefore two Stellar payments under one approval: the claim into Personal, then one classic USDC payment
-- with a memo from Personal, of exactly what the contract said it paid. One row here is one such approval.
--
-- Each payment's hashes are saved BEFORE it is submitted, so an outcome nobody saw is looked up again and never paid twice.
-- lib/cause-v5-income.ts holds the rules; the trigger below refuses any other step for every role, the table owner included:
--   claiming -> held | not_claimed | kept, held -> sending | kept, sending -> sent | held
--
--   amount_units         what the contract returned for the claim, written once when it landed. Never what a screen showed.
--   claimed_before_units the contract's own total just before the claim: higher now means a claim landed.
--   *_hash               the hash the network knows the envelope by (the sponsor's fee-bump while fees are sponsored).
--   *_inner_hash         the Personal wallet's own transaction inside it (the same hash without a sponsor).
--   kept                 the money stays in the Personal wallet: the organizer said so, or the claim landed and nobody can
--                        say any more what it paid.
--   destination, memo, exchange  private to the organizer: no public route reads these columns.
--
-- owner_id has no foreign key on purpose, as in 20261222110000: this is a record of where money went.
--
-- A payment stays `sending` when its sequence number was used and nobody can say by what: the app never sends again on a
-- guess. "Move to Personal" keeps working meanwhile. Once Horizon answers 404 for BOTH forward_hash and forward_inner_hash,
-- and its newest ledger closed more than 30 seconds after forward_max_time, that payment can never land; the owner may then
-- free it (the trigger allows this step):
--   update public.cause_v5_income_sends set status = 'held' where id = '<id>' and status = 'sending';
--
-- Additive only: no existing row, table or constraint is read or changed. wallet_confirmation_intents already allows
-- 'cause_v5_claim', which is the review these rows come from. Apply after 20261224100000, before or after the code that uses
-- it: while the table is missing the app hides "Send to exchange" and "Move to Personal" works as before.
--
-- Rollback (down). Only while the table is empty; check first, read-only:
--   select count(*) from public.cause_v5_income_sends;      -- must be 0
-- then:
--   drop table if exists public.cause_v5_income_sends;
--   drop function if exists public.cause_v5_income_sends_guard();

begin;

create table if not exists public.cause_v5_income_sends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  wallet_address text not null constraint cause_v5_income_sends_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null constraint cause_v5_income_sends_contract_check check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id bigint not null constraint cause_v5_income_sends_campaign_check check (campaign_id > 0),
  practice boolean not null default false,
  exchange text not null constraint cause_v5_income_sends_exchange_check check (exchange in ('binance', 'other')),
  destination text not null
    constraint cause_v5_income_sends_destination_check check (destination ~ '^(G[A-Z2-7]{55}|M[A-Z2-7]{68})$'),
  memo text not null default '' constraint cause_v5_income_sends_memo_check check (octet_length(memo) <= 28),
  status text not null default 'claiming' constraint cause_v5_income_sends_status_check
    check (status in ('claiming', 'not_claimed', 'held', 'sending', 'sent', 'kept')),
  claim_hash text not null unique constraint cause_v5_income_sends_hash_check check (claim_hash ~ '^[a-f0-9]{64}$'),
  claim_inner_hash text not null constraint cause_v5_income_sends_inner_check check (claim_inner_hash ~ '^[a-f0-9]{64}$'),
  claim_max_time bigint not null constraint cause_v5_income_sends_max_time_check check (claim_max_time > 0),
  claimed_before_units bigint not null constraint cause_v5_income_sends_before_check check (claimed_before_units >= 0),
  claimed_at timestamptz,
  amount_units bigint constraint cause_v5_income_sends_amount_check check (amount_units > 0),
  forward_attempts integer not null default 0 constraint cause_v5_income_sends_attempts_check check (forward_attempts >= 0),
  forward_hash text unique constraint cause_v5_income_sends_forward_hash_check check (forward_hash ~ '^[a-f0-9]{64}$'),
  forward_inner_hash text constraint cause_v5_income_sends_forward_inner_check check (forward_inner_hash ~ '^[a-f0-9]{64}$'),
  forward_sequence bigint,
  forward_max_time bigint,
  forwarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cause_v5_income_sends_known_check check (
    case when status in ('claiming', 'not_claimed') then amount_units is null
      when status in ('held', 'sending', 'sent') then amount_units is not null else true end),
  constraint cause_v5_income_sends_forward_check check (status not in ('sending', 'sent')
    or (forward_attempts > 0 and forward_hash is not null and forward_inner_hash is not null
      and forward_sequence is not null and forward_max_time is not null))
);

-- One open send per cause.
create unique index if not exists cause_v5_income_sends_one_open on public.cause_v5_income_sends (contract_id, campaign_id)
  where status in ('claiming', 'held', 'sending');
create index if not exists cause_v5_income_sends_by_cause
  on public.cause_v5_income_sends (owner_id, contract_id, campaign_id, created_at desc);

-- A trigger function cannot be called directly, so it needs no execute grant or revoke.
create or replace function public.cause_v5_income_sends_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.owner_id, new.wallet_address, new.contract_id, new.campaign_id, new.practice, new.exchange, new.destination,
      new.memo, new.claim_hash, new.claim_inner_hash, new.claim_max_time, new.claimed_before_units, new.created_at)
    is distinct from
     (old.id, old.owner_id, old.wallet_address, old.contract_id, old.campaign_id, old.practice, old.exchange, old.destination,
      old.memo, old.claim_hash, old.claim_inner_hash, old.claim_max_time, old.claimed_before_units, old.created_at)
  then
    raise exception 'cause_v5_income_sends: a saved send never changes its cause, claim or destination';
  end if;
  if new.status is distinct from old.status and not (
    old.status = 'claiming' and new.status in ('held', 'not_claimed', 'kept')
    or old.status = 'held' and new.status in ('sending', 'kept')
    or old.status = 'sending' and new.status in ('sent', 'held'))
  then
    raise exception 'cause_v5_income_sends: % cannot become %', old.status, new.status;
  end if;
  if (new.amount_units is distinct from old.amount_units or new.claimed_at is distinct from old.claimed_at)
    and old.status <> 'claiming'
  then
    raise exception 'cause_v5_income_sends: what the claim paid is recorded once';
  end if;
  if old.status = 'held' and new.status = 'sending' then
    if new.forward_attempts <> old.forward_attempts + 1 or new.forward_hash is not distinct from old.forward_hash then
      raise exception 'cause_v5_income_sends: a payment is made again only as a new attempt';
    end if;
  elsif (new.forward_attempts, new.forward_hash, new.forward_inner_hash, new.forward_sequence, new.forward_max_time)
    is distinct from (old.forward_attempts, old.forward_hash, old.forward_inner_hash, old.forward_sequence, old.forward_max_time)
  then
    raise exception 'cause_v5_income_sends: a sent payment never changes its hash or sequence number';
  end if;
  return new;
end;
$$;

drop trigger if exists cause_v5_income_sends_guard on public.cause_v5_income_sends;
create trigger cause_v5_income_sends_guard before update on public.cause_v5_income_sends
  for each row execute function public.cause_v5_income_sends_guard();

alter table public.cause_v5_income_sends enable row level security;
revoke all on public.cause_v5_income_sends from public, anon, authenticated, service_role;
grant select, insert, update (status, claimed_at, amount_units, forward_attempts, forward_hash, forward_inner_hash,
  forward_sequence, forward_max_time, forwarded_at, updated_at) on public.cause_v5_income_sends to service_role;
drop policy if exists "cause_v5_income_sends_no_client_access" on public.cause_v5_income_sends;
create policy "cause_v5_income_sends_no_client_access" on public.cause_v5_income_sends as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
