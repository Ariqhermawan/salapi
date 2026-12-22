-- Cause v5 withdrawals (22 Dec 2026): one row per withdrawal, from the organizer's Confirm to the money at the exchange.
--
-- A withdrawal is two Stellar payments: the contract pays the cause wallet, then the cause wallet pays the organizer's
-- exchange with its memo. Each payment's hashes are saved here BEFORE it is submitted, so an outcome nobody saw is
-- looked up again and never paid twice. lib/cause-v5-withdrawal.ts holds the rules; the trigger below refuses any other
-- step for every role, the table owner included:
--   withdrawing -> held | not_withdrawn, held -> forwarding, forwarding -> forwarded | held
--
--   *_hash         the hash the network knows the envelope by (the sponsor's fee-bump while fees are sponsored).
--   *_inner_hash   the organizer's or the cause wallet's own transaction inside it (the same hash without a sponsor).
--   forward_sequence  while `held`: the only sequence number a rebuilt payment may use, or null for the next free one.
--   destination, memo, exchange  private to the organizer: no public route reads these columns.
--   seen_at        the organizer said the first small withdrawal arrived: that address and memo are verified for them.
--
-- owner_id has no foreign key on purpose: this is the record of where donation money went, and an account with a cause
-- wallet cannot be deleted from the app.
--
-- Money held in a cause wallet is only ever paid to the address the organizer reviewed. If that account can no longer be
-- paid (merged, its USDC line gone, or it now asks for a memo), "Send again" keeps refusing and the cause takes no other
-- withdrawal. Only the owner can then name another address, by hand, as the table's owner and on a `held` row alone:
--   begin;
--   alter table public.cause_v5_withdrawals disable trigger cause_v5_withdrawals_guard;
--   update public.cause_v5_withdrawals set destination = '<G...>', memo = '<memo>' where id = '<id>' and status = 'held';
--   alter table public.cause_v5_withdrawals enable trigger cause_v5_withdrawals_guard;
--   commit;
--
-- A payment stays `forwarding` when its sequence number was used and nobody can say by what: the app never sends again on a
-- guess. Once Horizon answers 404 for BOTH forward_hash and forward_inner_hash, and its newest ledger closed more than 30
-- seconds after forward_max_time, that payment can never land; the owner may then free it (the trigger allows this step):
--   update public.cause_v5_withdrawals set status = 'held', forward_sequence = null where id = '<id>' and status = 'forwarding';
-- A `held` row whose recorded number was used by something else needs the same check, then the trigger disabled as above:
--   update public.cause_v5_withdrawals set forward_sequence = null where id = '<id>' and status = 'held';
--
-- wallet_confirmation_intents gains the Cause v5 actions; its list is otherwise exactly 20261220130000's. Before applying,
-- compare the live definition (read-only) and stop if it holds any other value:
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'wallet_confirmation_intents_action_check';
--
-- Additive only: no existing row is read, changed or removed. Nothing here is used while SALAPI_CAUSE_V5 is off. Apply
-- after 20261220130000 and 20261220140000, before that switch moves.
--
-- Rollback (down). Only while the table is empty and no intent uses the new values; check first, read-only:
--   select count(*) from public.cause_v5_withdrawals;                                              -- must be 0
--   select count(*) from public.wallet_confirmation_intents where action like 'cause_v5_%';        -- must be 0
-- then:
--   drop table if exists public.cause_v5_withdrawals;
--   drop function if exists public.cause_v5_withdrawals_guard();
-- and re-run 20261220130000_cause_v4_claim_fee.sql.

begin;

create table if not exists public.cause_v5_withdrawals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  wallet_address text not null constraint cause_v5_withdrawals_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  contract_id text not null constraint cause_v5_withdrawals_contract_check check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id bigint not null constraint cause_v5_withdrawals_campaign_check check (campaign_id > 0),
  withdrawal_index integer not null constraint cause_v5_withdrawals_index_check check (withdrawal_index >= 0),
  gross_units bigint not null,
  arrive_units bigint not null,
  vault_units bigint not null,
  salapi_units bigint not null,
  organizer_units bigint not null,
  note text not null constraint cause_v5_withdrawals_note_check check (char_length(note) between 1 and 140),
  first_to_address boolean not null,
  practice boolean not null default false,
  exchange text not null constraint cause_v5_withdrawals_exchange_check check (exchange in ('binance', 'other')),
  destination text not null
    constraint cause_v5_withdrawals_destination_check check (destination ~ '^(G[A-Z2-7]{55}|M[A-Z2-7]{68})$'),
  memo text not null default '' constraint cause_v5_withdrawals_memo_check check (octet_length(memo) <= 28),
  status text not null default 'withdrawing' constraint cause_v5_withdrawals_status_check
    check (status in ('withdrawing', 'not_withdrawn', 'held', 'forwarding', 'forwarded')),
  withdraw_hash text not null unique constraint cause_v5_withdrawals_hash_check check (withdraw_hash ~ '^[a-f0-9]{64}$'),
  withdraw_inner_hash text not null constraint cause_v5_withdrawals_inner_check check (withdraw_inner_hash ~ '^[a-f0-9]{64}$'),
  withdraw_max_time bigint not null constraint cause_v5_withdrawals_max_time_check check (withdraw_max_time > 0),
  withdrawn_at timestamptz,
  forward_attempts integer not null default 0 constraint cause_v5_withdrawals_attempts_check check (forward_attempts >= 0),
  forward_hash text unique constraint cause_v5_withdrawals_forward_hash_check check (forward_hash ~ '^[a-f0-9]{64}$'),
  forward_inner_hash text constraint cause_v5_withdrawals_forward_inner_check check (forward_inner_hash ~ '^[a-f0-9]{64}$'),
  forward_sequence bigint,
  forward_max_time bigint,
  forwarded_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cause_v5_withdrawals_split_check check (arrive_units > 0 and vault_units >= 0 and salapi_units >= 0
    and organizer_units >= 0 and gross_units = arrive_units + vault_units + salapi_units + organizer_units),
  constraint cause_v5_withdrawals_forward_check check (status not in ('forwarding', 'forwarded')
    or (forward_attempts > 0 and forward_hash is not null and forward_inner_hash is not null
      and forward_sequence is not null and forward_max_time is not null)),
  constraint cause_v5_withdrawals_seen_check check (seen_at is null or status = 'forwarded')
);

-- One open withdrawal per cause, and one row per contract index that may have landed.
create unique index if not exists cause_v5_withdrawals_one_open on public.cause_v5_withdrawals (contract_id, campaign_id)
  where status in ('withdrawing', 'held', 'forwarding');
create unique index if not exists cause_v5_withdrawals_one_per_index
  on public.cause_v5_withdrawals (contract_id, campaign_id, withdrawal_index) where status <> 'not_withdrawn';
create index if not exists cause_v5_withdrawals_by_owner on public.cause_v5_withdrawals (owner_id, created_at desc);

-- A trigger function cannot be called directly, so it needs no execute grant or revoke.
create or replace function public.cause_v5_withdrawals_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.owner_id, new.wallet_address, new.contract_id, new.campaign_id, new.withdrawal_index, new.gross_units,
      new.arrive_units, new.vault_units, new.salapi_units, new.organizer_units, new.note, new.first_to_address, new.practice,
      new.exchange, new.destination, new.memo, new.withdraw_hash, new.withdraw_inner_hash, new.withdraw_max_time, new.created_at)
    is distinct from
     (old.id, old.owner_id, old.wallet_address, old.contract_id, old.campaign_id, old.withdrawal_index, old.gross_units,
      old.arrive_units, old.vault_units, old.salapi_units, old.organizer_units, old.note, old.first_to_address, old.practice,
      old.exchange, old.destination, old.memo, old.withdraw_hash, old.withdraw_inner_hash, old.withdraw_max_time, old.created_at)
  then
    raise exception 'cause_v5_withdrawals: a saved withdrawal never changes its cause, amounts or destination';
  end if;
  if old.status = 'held' and new.status = 'forwarding' then
    if new.forward_attempts <> old.forward_attempts + 1 or new.forward_hash is not distinct from old.forward_hash
      or (old.forward_sequence is not null and new.forward_sequence is distinct from old.forward_sequence)
    then
      raise exception 'cause_v5_withdrawals: a payment is made again only as a new attempt on the recorded sequence number';
    end if;
  elsif new.status is distinct from old.status and not (
    old.status = 'withdrawing' and new.status in ('held', 'not_withdrawn')
    or old.status = 'forwarding' and new.status in ('held', 'forwarded'))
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

drop trigger if exists cause_v5_withdrawals_guard on public.cause_v5_withdrawals;
create trigger cause_v5_withdrawals_guard before update on public.cause_v5_withdrawals
  for each row execute function public.cause_v5_withdrawals_guard();

alter table public.cause_v5_withdrawals enable row level security;
revoke all on public.cause_v5_withdrawals from public, anon, authenticated, service_role;
grant select, insert, update (status, withdrawn_at, forward_attempts, forward_hash, forward_inner_hash, forward_sequence,
  forward_max_time, forwarded_at, seen_at, updated_at) on public.cause_v5_withdrawals to service_role;
drop policy if exists "cause_v5_withdrawals_no_client_access" on public.cause_v5_withdrawals;
create policy "cause_v5_withdrawals_no_client_access" on public.cause_v5_withdrawals as restrictive
  for all to anon, authenticated using (false) with check (false);

alter table public.wallet_confirmation_intents
  drop constraint if exists wallet_confirmation_intents_action_check;
alter table public.wallet_confirmation_intents
  add constraint wallet_confirmation_intents_action_check check (action in (
    'username_send', 'wallet_withdrawal', 'wallet_usdc_withdrawal',
    'campaign_create', 'campaign_donate', 'campaign_submit_proof', 'campaign_approve',
    'campaign_release', 'campaign_refund', 'campaign_close_empty',
    'recurring_campaign_create', 'recurring_campaign_donate', 'recurring_campaign_submit_proof',
    'recurring_campaign_approve', 'recurring_campaign_release', 'recurring_campaign_refund',
    'recurring_campaign_close_empty',
    'cause_v1_create', 'cause_v1_donate', 'cause_v1_submit_proof', 'cause_v1_rate',
    'cause_v1_release', 'cause_v1_refund', 'cause_v1_close_empty', 'cause_v1_edit_metadata',
    'cause_v1_update_goal', 'cause_v1_set_paused', 'cause_v1_set_unlisted', 'cause_v1_end',
    'cause_v2_create', 'cause_v2_donate', 'cause_v2_submit_proof', 'cause_v2_rate',
    'cause_v2_release', 'cause_v2_refund',
    'cause_v2_set_paused', 'cause_v2_set_unlisted', 'cause_v2_end',
    'cause_v2_edit_metadata', 'cause_v2_update_goal',
    'cause_v2_claim_fee',
    'cause_v5_create', 'cause_v5_donate', 'cause_v5_withdraw', 'cause_v5_proof', 'cause_v5_claim'
  ));

commit;
