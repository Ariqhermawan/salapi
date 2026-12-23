-- Cause v5: another exchange address for money that waits in the cause wallet (24 Dec 2026, owner decisions of 23 and
-- 24 Dec 2026).
--
-- Only a `held` row can get another address, and it stays `held`: its amounts, hashes, attempts and sequence number do not
-- move, so the payment to the new address uses the number the last one would have used, and the two can never both land.
-- The address the money no longer goes to is kept in `earlier_addresses`, with the time. The trigger writes that list; no
-- role may write it itself. This replaces the by-hand repair in the header of 20261222110000 for a wrong address.
--
--   earlier_addresses  oldest first: [{"exchange", "destination", "memo", "practice", "first_to_address", "until"}]
--   first_to_address   after a change: nobody has seen money arrive at the new address, so the app asks the organizer.
--
-- The function below is 20261222110000's, with the address moved out of what never changes and into its own rule.
--
-- Apply BEFORE the code that uses it. That code is safe without it: the column grant is missing, so the change is refused
-- and nothing is sent. Until that code is live nothing here is used. No existing row is read, changed or removed.
-- Compare first, read-only, and stop if the live function is not 20261222110000's:
--   select pg_get_functiondef('public.cause_v5_withdrawals_guard()'::regprocedure);
--
-- Rollback (down). First, read-only, how many rows have a history the drop would lose:
--   select count(*) from public.cause_v5_withdrawals where earlier_addresses <> '[]'::jsonb;      -- must be 0
-- then:
--   revoke update (exchange, destination, memo, practice, first_to_address) on public.cause_v5_withdrawals from service_role;
--   re-run the `create or replace function public.cause_v5_withdrawals_guard()` of 20261222110000
--   alter table public.cause_v5_withdrawals drop column if exists earlier_addresses;

begin;

alter table public.cause_v5_withdrawals add column if not exists earlier_addresses jsonb not null default '[]'::jsonb;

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

-- Which rows may change is the trigger's answer; these are only the columns.
grant update (exchange, destination, memo, practice, first_to_address) on public.cause_v5_withdrawals to service_role;

commit;
