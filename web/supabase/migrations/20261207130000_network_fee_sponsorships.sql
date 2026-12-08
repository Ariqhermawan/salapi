-- Network fee sponsorship (owner request, Farrel, 7 Dec 2026; docs/usdc-migration/FEE-SPONSORSHIP.md): with
-- NETWORK_FEE_SPONSOR_MODE=on, Salapi's fee-sponsor account pays the Stellar network fee of every user-signed write
-- through a fee-bump transaction (CAP-15), and the reserves of new wallets and Enable USDC trustlines through sponsored
-- reserves (CAP-33). This table is the app's record of each envelope the sponsor signed, and the per-wallet daily limit.
--
-- Additive only: one new table, its index, row level security and one function. No existing row, column or constraint
-- is read or changed. With the mode off (the default) nothing reads or writes this table.
--
-- network_fee_sponsorships: one row per envelope the sponsor is about to sign, written BEFORE it is submitted.
--   * outer_hash is the hash the network knows the transaction by (the fee-bump's own hash, or the sponsor-sourced
--     account creation). inner_hash is the user-signed transaction inside a fee-bump (equal to outer_hash otherwise).
--     Reconcile reads either: a saved outer hash goes to RPC as it is, and an inner hash maps to its outer one here
--     and on Horizon.
--   * A retry of the identical envelope finds its row ('existing') and is never counted twice. A different envelope of
--     the same inner transaction cannot land twice: the inner sequence number allows only one.
--   * fee_stroops is the outer fee the sponsor offered (its cap); the ledger charges at most that.
--   * kind: 'fee_bump' (a user write wrapped in a fee-bump), 'account' (a new wallet created with sponsored reserves),
--     'trustline' (an Enable USDC trustline with a sponsored reserve, inside a fee-bump).
--   * Written by the server only (service role) through reserve_network_fee_sponsorship. Clients read and write nothing.
--
-- reserve_network_fee_sponsorship: under a per-wallet advisory lock, counts the wallet's rows of the last 24 h and
--   inserts the new one when the count is below p_daily_limit. Answers 'reserved', 'existing' (same outer hash, same
--   wallet: a retry of the identical envelope) or 'limited'. Anything malformed raises.
--
-- Rollback (down). Safe whenever NETWORK_FEE_SPONSOR_MODE is not 'on': nothing else reads the table.
--   drop function if exists public.reserve_network_fee_sponsorship(text, text, text, bigint, text, integer);
--   drop table if exists public.network_fee_sponsorships;

begin;

create table if not exists public.network_fee_sponsorships (
  outer_hash text primary key check (outer_hash ~ '^[a-f0-9]{64}$'),
  inner_hash text not null unique check (inner_hash ~ '^[a-f0-9]{64}$'),
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  kind text not null check (kind in ('fee_bump', 'account', 'trustline')),
  fee_stroops bigint not null check (fee_stroops > 0 and fee_stroops <= 1000000000),
  created_at timestamptz not null default now()
);
create index if not exists network_fee_sponsorships_wallet_idx
  on public.network_fee_sponsorships (wallet_address, created_at desc);

alter table public.network_fee_sponsorships enable row level security;
revoke all on public.network_fee_sponsorships from public, anon, authenticated, service_role;
grant select, insert on public.network_fee_sponsorships to service_role;
drop policy if exists "network_fee_sponsorships_no_client_access" on public.network_fee_sponsorships;
create policy "network_fee_sponsorships_no_client_access" on public.network_fee_sponsorships as restrictive
  for all to anon, authenticated using (false) with check (false);

create or replace function public.reserve_network_fee_sponsorship(
  p_wallet_address text,
  p_outer_hash text,
  p_inner_hash text,
  p_fee_stroops bigint,
  p_kind text,
  p_daily_limit integer
) returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing text;
  v_count integer;
begin
  if p_wallet_address is null or p_wallet_address !~ '^G[A-Z2-7]{55}$'
    or p_outer_hash is null or p_outer_hash !~ '^[a-f0-9]{64}$'
    or p_inner_hash is null or p_inner_hash !~ '^[a-f0-9]{64}$'
    or p_fee_stroops is null or p_fee_stroops <= 0 or p_fee_stroops > 1000000000
    or p_kind is null or p_kind not in ('fee_bump', 'account', 'trustline')
    or p_daily_limit is null or p_daily_limit < 1 or p_daily_limit > 10000
  then
    raise exception 'Invalid network fee sponsorship';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('network_fee_sponsorship:' || p_wallet_address, 0));

  select wallet_address into v_existing from public.network_fee_sponsorships where outer_hash = p_outer_hash;
  if found then
    if v_existing <> p_wallet_address then
      raise exception 'Network fee sponsorship belongs to another wallet';
    end if;
    return 'existing';
  end if;

  select count(*) into v_count from public.network_fee_sponsorships
    where wallet_address = p_wallet_address and created_at > now() - interval '24 hours';
  if v_count >= p_daily_limit then
    return 'limited';
  end if;

  insert into public.network_fee_sponsorships (outer_hash, inner_hash, wallet_address, kind, fee_stroops)
  values (p_outer_hash, p_inner_hash, p_wallet_address, p_kind, p_fee_stroops);
  return 'reserved';
end;
$$;

revoke all on function public.reserve_network_fee_sponsorship(text, text, text, bigint, text, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_network_fee_sponsorship(text, text, text, bigint, text, integer) to service_role;

commit;
