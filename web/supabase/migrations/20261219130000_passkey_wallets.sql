-- Passkey wallets (Turnkey), allowlist only (docs/noncustodial-wallet/DESIGN.md §7 and §9). This migration only adds:
-- new nullable columns, a new table and a wider check. No existing row changes, and every wallet stays custody 'server'
-- until its owner moves it on wallet.salapi.app. Idempotent, so it can be run once from the SQL editor or the CLI.
--
--   wallets.custody            'server' (the key held encrypted by Salapi, as today) or 'turnkey' (the account's only
--                              signer with weight is the owner's Turnkey key; the server key's weight is 0 on chain).
--   wallets.signer_public_key  that Turnkey key (K). The account address stays public_key (G).
--   wallets.turnkey_sub_org_id the owner's Turnkey sub-organization, whose only root is the owner's passkey.
--   wallet_confirmation_intents.user_signature / user_signer
--                              the owner's signature over the reviewed transaction's hash, made on wallet.salapi.app,
--                              and the key that made it. Confirm uses it in place of a server key.
--   passkey_wallet_setups      one row per owner moving a wallet: the link challenge and the two on-chain steps.
--   network_fee_sponsorships   kind 'signer': the sponsor takes on the reserve of the signer it adds.
--
-- Rollback (down), only while no wallet has custody 'turnkey':
--   alter table public.wallets drop constraint if exists wallets_custody_check, drop constraint if exists wallets_passkey_fields_check;
--   alter table public.wallets drop column if exists custody, drop column if exists signer_public_key, drop column if exists turnkey_sub_org_id;
--   alter table public.wallet_confirmation_intents drop column if exists user_signature, drop column if exists user_signer;
--   drop table if exists public.passkey_wallet_setups;
--   (and the sponsorship function and check back to their 20261207130000 form)

begin;

alter table public.wallets add column if not exists custody text not null default 'server';
alter table public.wallets add column if not exists signer_public_key text;
alter table public.wallets add column if not exists turnkey_sub_org_id text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'wallets_custody_check' and conrelid = 'public.wallets'::regclass) then
    alter table public.wallets add constraint wallets_custody_check check (custody in ('server', 'turnkey'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wallets_passkey_fields_check' and conrelid = 'public.wallets'::regclass) then
    alter table public.wallets add constraint wallets_passkey_fields_check check (
      custody = 'server'
      or (signer_public_key ~ '^G[A-Z2-7]{55}$' and signer_public_key <> public_key
          and turnkey_sub_org_id ~ '^[A-Za-z0-9-]{8,64}$'));
  end if;
end $$;

alter table public.wallet_confirmation_intents add column if not exists user_signature text;
alter table public.wallet_confirmation_intents add column if not exists user_signer text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'wallet_confirmation_intents_user_signature_check'
                 and conrelid = 'public.wallet_confirmation_intents'::regclass) then
    alter table public.wallet_confirmation_intents add constraint wallet_confirmation_intents_user_signature_check check (
      (user_signature is null and user_signer is null)
      or (user_signature ~ '^[A-Za-z0-9+/]{86}==$' and user_signer ~ '^G[A-Z2-7]{55}$'));
  end if;
end $$;

create table if not exists public.passkey_wallet_setups (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  link_nonce text not null check (link_nonce ~ '^[a-f0-9]{64}$'),
  link_expires_at timestamptz not null,
  signer_public_key text check (signer_public_key is null or signer_public_key ~ '^G[A-Z2-7]{55}$'),
  turnkey_sub_org_id text check (turnkey_sub_org_id is null or turnkey_sub_org_id ~ '^[A-Za-z0-9-]{8,64}$'),
  stage text not null default 'started' check (stage in ('started', 'linked', 'signer_added', 'done')),
  signer_transaction_hash text check (signer_transaction_hash is null or signer_transaction_hash ~ '^[a-f0-9]{64}$'),
  master_transaction_hash text check (master_transaction_hash is null or master_transaction_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (stage = 'started' or (signer_public_key is not null and turnkey_sub_org_id is not null))
);

alter table public.passkey_wallet_setups enable row level security;
revoke all on public.passkey_wallet_setups from public, anon, authenticated;
grant select, insert, update, delete on public.passkey_wallet_setups to service_role;

-- The sponsor may also take on the reserve of a signer it adds to a wallet moving to a passkey (one per wallet).
alter table public.network_fee_sponsorships drop constraint if exists network_fee_sponsorships_kind_check;
alter table public.network_fee_sponsorships add constraint network_fee_sponsorships_kind_check
  check (kind in ('fee_bump', 'account', 'trustline', 'signer'));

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
    or p_kind is null or p_kind not in ('fee_bump', 'account', 'trustline', 'signer')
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
