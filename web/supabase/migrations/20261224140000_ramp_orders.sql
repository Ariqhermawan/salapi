-- Add money and Withdraw with local money (24 Dec 2026, owner decision of 24 Dec 2026). Testnet only.
--
-- One row is one order with a payment partner, today the Stellar test anchor: USDC in (`deposit`) or out (`withdraw`). The
-- USDC side is a real Testnet transaction, the bank side is simulated by the partner. web/lib/ramp.ts holds the stages
-- (`status` here), web/lib/server/rampOrders.ts the rules, and the trigger below refuses any other step for every role, the
-- table owner included:
--   deposit:   started -> processing -> done
--   withdraw:  started -> review -> sending -> sent -> done, and sending -> review when the payment provably did not land
--   any stage before money moves -> cancelled | expired, and a partner's refusal or a payment that never landed -> failed
--
--   id                  the id its screen asked with (a random UUID made there), so asking again after a lost answer finds this
--                       order instead of making a second one.
--   pay_units, fee_units, get_units  what goes in, the partner's fee, what comes out; seven decimals (one USDC is 10000000).
--                       For a finished deposit get_units is what Stellar credited, not what the partner said.
--   partner_order_id    the partner's own id, saved before its form is filled in: until then an order can never move money.
--   memo                deposit: our own random number, given to the partner; withdraw: the number it wants with the payment.
--   partner_account     withdraw: the account to pay; deposit: the account the USDC came from, read from Stellar.
--   pay_by              withdraw: no payment is made after it (the partner stops waiting five minutes later).
--   transaction_hash    withdraw: the hash the network knows our payment by (the sponsor's fee-bump while fees are
--                       sponsored), saved BEFORE it is submitted; payment_inner_hash is the wallet's own transaction in it.
--                       The payment landed when either one did, and only when both are gone it did not. With `sent` this
--                       becomes the hash Stellar keeps the landed transaction under.
--                       deposit: the partner's transaction, saved with `done`.
--
-- No bank account, name, email or sign-in token is stored: the partner is sent made-up details only.
-- owner_id has no foreign key on purpose, as in 20261222110000: this is a record of where money went.
--
-- A withdrawal stays `sending` when its sequence number was used and nobody can say by what: the app never sends again on a
-- guess. Once Horizon answers 404 for BOTH transaction_hash and payment_inner_hash, and its newest ledger closed more than
-- 30 seconds after payment_max_time, that payment can never land; the owner may then close it (the trigger allows this step):
--   update public.ramp_orders set status = 'failed' where id = '<id>' and status = 'sending';
--
-- Additive only: no existing row, table or constraint is read or changed. Apply before the code that uses it: while the table
-- is missing the app answers that the feature is off.
--
-- Rollback (down). Only while the table is empty; check first, read-only:
--   select count(*) from public.ramp_orders;      -- must be 0
-- then:
--   drop table if exists public.ramp_orders;
--   drop function if exists public.ramp_orders_guard();

begin;

create table if not exists public.ramp_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  wallet_address text not null constraint ramp_orders_wallet_check check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  kind text not null constraint ramp_orders_kind_check check (kind in ('deposit', 'withdraw')),
  partner text not null constraint ramp_orders_partner_check check (partner ~ '^[a-z0-9-]{1,32}$'),
  partner_order_id text constraint ramp_orders_partner_order_check check (partner_order_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  currency text not null constraint ramp_orders_currency_check check (currency ~ '^[A-Z]{3}$'),
  method text not null constraint ramp_orders_method_check check (method ~ '^[a-z0-9-]{1,20}$'),
  pay_units bigint not null constraint ramp_orders_pay_check check (pay_units > 0),
  fee_units bigint constraint ramp_orders_fee_check check (fee_units >= 0),
  get_units bigint constraint ramp_orders_get_check check (get_units > 0),
  status text not null default 'started' constraint ramp_orders_status_check
    check (status in ('started', 'processing', 'review', 'sending', 'sent', 'done', 'cancelled', 'expired', 'failed')),
  memo text constraint ramp_orders_memo_check check (memo ~ '^[0-9]{1,20}$'),
  partner_account text constraint ramp_orders_partner_account_check check (partner_account ~ '^[GC][A-Z2-7]{55}$'),
  pay_by timestamptz,
  transaction_hash text unique constraint ramp_orders_hash_check check (transaction_hash ~ '^[a-f0-9]{64}$'),
  payment_inner_hash text constraint ramp_orders_inner_check check (payment_inner_hash ~ '^[a-f0-9]{64}$'),
  payment_sequence bigint,
  payment_max_time bigint,
  payment_attempts integer not null default 0 constraint ramp_orders_attempts_check check (payment_attempts >= 0),
  sent_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ramp_orders_partner_order_unique unique (partner, partner_order_id),
  constraint ramp_orders_kind_status_check check (
    case when status = 'processing' then kind = 'deposit' when status in ('review', 'sending', 'sent') then kind = 'withdraw' else true end),
  -- Money is only ever on its way for an order the partner knows.
  constraint ramp_orders_partner_known_check check (
    status not in ('processing', 'review', 'sending', 'sent', 'done') or partner_order_id is not null),
  constraint ramp_orders_review_check check (status not in ('review', 'sending', 'sent')
    or (fee_units is not null and get_units is not null and memo is not null and partner_account is not null and pay_by is not null)),
  constraint ramp_orders_payment_check check (status not in ('sending', 'sent')
    or (payment_attempts > 0 and transaction_hash is not null and payment_inner_hash is not null
      and payment_sequence is not null and payment_max_time is not null)),
  constraint ramp_orders_done_check check ((status = 'done') = (completed_at is not null)
    and (status <> 'done' or (get_units is not null and transaction_hash is not null))),
  constraint ramp_orders_sent_check check (status <> 'sent' or sent_at is not null)
);

-- One open order per person and kind.
create unique index if not exists ramp_orders_one_open on public.ramp_orders (owner_id, kind)
  where status in ('started', 'processing', 'review', 'sending', 'sent');
create index if not exists ramp_orders_by_owner on public.ramp_orders (owner_id, created_at desc);
create index if not exists ramp_orders_open on public.ramp_orders (updated_at)
  where status in ('started', 'processing', 'review', 'sending', 'sent');

-- A trigger function cannot be called directly, so it needs no execute grant or revoke.
create or replace function public.ramp_orders_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (new.id, new.owner_id, new.wallet_address, new.kind, new.partner, new.currency, new.method, new.pay_units, new.created_at)
    is distinct from
     (old.id, old.owner_id, old.wallet_address, old.kind, old.partner, old.currency, old.method, old.pay_units, old.created_at)
  then
    raise exception 'ramp_orders: a saved order never changes its owner, kind, currency or amount';
  end if;
  if new.status is distinct from old.status and not (
    old.status = 'started' and new.status in ('processing', 'review', 'cancelled', 'expired', 'failed')
    or old.status = 'processing' and new.status in ('done', 'failed')
    or old.status = 'review' and new.status in ('sending', 'cancelled', 'expired', 'failed')
    or old.status = 'sending' and new.status in ('sent', 'review', 'failed')
    or old.status = 'sent' and new.status in ('done', 'failed'))
  then
    raise exception 'ramp_orders: % cannot become %', old.status, new.status;
  end if;
  -- A deposit the partner knows may already be paying out, so nobody can take it back.
  if new.status = 'cancelled' and old.status = 'started' and old.kind = 'deposit' and old.partner_order_id is not null then
    raise exception 'ramp_orders: this deposit is with the partner already';
  end if;
  if old.partner_order_id is not null and new.partner_order_id is distinct from old.partner_order_id
    or old.memo is not null and new.memo is distinct from old.memo
    or old.partner_account is not null and new.partner_account is distinct from old.partner_account
    or old.pay_by is not null and new.pay_by is distinct from old.pay_by
    or old.fee_units is not null and new.fee_units is distinct from old.fee_units
    or old.sent_at is not null and new.sent_at is distinct from old.sent_at
  then
    raise exception 'ramp_orders: what the partner answered is recorded once';
  end if;
  -- Only Stellar's own figure replaces the partner's, once, as a deposit finishes.
  if old.get_units is not null and new.get_units is distinct from old.get_units
    and not (old.kind = 'deposit' and old.status = 'processing' and new.status = 'done')
  then
    raise exception 'ramp_orders: what the partner answered is recorded once';
  end if;
  if old.status = 'review' and new.status = 'sending' then
    if new.payment_attempts <> old.payment_attempts + 1 or new.transaction_hash is not distinct from old.transaction_hash then
      raise exception 'ramp_orders: a payment is made again only as a new attempt';
    end if;
  elsif (new.payment_attempts, new.payment_inner_hash, new.payment_sequence, new.payment_max_time)
    is distinct from (old.payment_attempts, old.payment_inner_hash, old.payment_sequence, old.payment_max_time)
    or new.transaction_hash is distinct from old.transaction_hash
      -- As the money lands, Stellar's own answer is kept.
      and not (old.kind = 'deposit' and old.status = 'processing' and new.status = 'done')
      and not (old.status = 'sending' and new.status = 'sent')
  then
    raise exception 'ramp_orders: a sent payment never changes its hash or sequence number';
  end if;
  return new;
end;
$$;

drop trigger if exists ramp_orders_guard on public.ramp_orders;
create trigger ramp_orders_guard before update on public.ramp_orders
  for each row execute function public.ramp_orders_guard();

alter table public.ramp_orders enable row level security;
revoke all on public.ramp_orders from public, anon, authenticated, service_role;
grant select, insert, update (partner_order_id, fee_units, get_units, status, memo, partner_account, pay_by, transaction_hash,
  payment_inner_hash, payment_sequence, payment_max_time, payment_attempts, sent_at, completed_at, updated_at)
  on public.ramp_orders to service_role;
drop policy if exists "ramp_orders_no_client_access" on public.ramp_orders;
create policy "ramp_orders_no_client_access" on public.ramp_orders as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
