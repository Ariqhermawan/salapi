-- Cause v5 cause wallets (owner decisions 20 Dec 2026, docs/product/plan-v42.md): each v5 cause gets its own
-- server-held Stellar Testnet account. A withdrawal goes contract -> cause wallet -> one classic USDC payment with a memo
-- to the organizer's exchange, because exchanges credit classic payments with memos, not contract transfers.
--
-- Additive only: one new, empty table. No existing row, column, constraint or grant changes. Nothing reads or writes it
-- until the code that calls lib/server/causeWallet.ts ships: apply this migration first, deploy that code after.
--
--   draft_id       the Cause v2/v3/v4 draft row the cause is published from; one wallet per draft. `on delete restrict`:
--                  a draft (and so its owner's account, whose drafts cascade) cannot be deleted while its cause wallet
--                  exists, because the cipher is the only copy of a key that may hold donation money.
--   owner_id       the draft's owner when the wallet was made. Deliberately no foreign key to auth.users: deleting a user
--                  never removes a cause wallet.
--   secret_cipher  walletCrypto.encryptSecret(secret, 'cause-wallet:v5:' || public_key): AES-256-GCM bound to the
--                  public key. The format check refuses anything that is not iv:tag:cipher, so a raw S... secret can
--                  never be stored by mistake.
--   state          'pending' until the account exists on Testnet with a Circle USDC trustline and the contract and
--                  campaign it serves are recorded; then 'ready'.
--
-- Write-once (trigger cause_wallets_write_once): once contract_id or campaign_id is set it never changes, a 'ready' wallet
-- never goes back to 'pending', and draft_id, owner_id, public_key and secret_cipher never change, for every role,
-- the table owner included. A cause wallet serves exactly one campaign.
--
-- Clients read and write nothing: every privilege is revoked, row level security is on, and a restrictive policy refuses
-- anon and authenticated even if a grant is added later. The service role may select and insert, and may update only
-- the columns that record readiness: never public_key or secret_cipher, and it may not delete.
--
-- Rollback (down). Only while the table is empty; once a row exists its cipher is the only copy of a key that may hold
-- money, so ask the owner first. Check, read-only:
--   select count(*) from public.cause_wallets;  -- must be 0
-- then:
--   drop table if exists public.cause_wallets;
--   drop function if exists public.cause_wallets_write_once();

begin;

create table if not exists public.cause_wallets (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null unique references public.cause_campaign_v2_drafts (draft_id) on delete restrict,
  owner_id uuid not null,
  contract_id text constraint cause_wallets_contract_id_check check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id bigint constraint cause_wallets_campaign_id_check check (campaign_id > 0),
  public_key text not null unique constraint cause_wallets_public_key_check check (public_key ~ '^G[A-Z2-7]{55}$'),
  secret_cipher text not null
    constraint cause_wallets_cipher_check check (secret_cipher ~ '^[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'),
  state text not null default 'pending' constraint cause_wallets_state_check check (state in ('pending', 'ready')),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  constraint cause_wallets_ready_check
    check (state = 'pending' or (contract_id is not null and campaign_id is not null and ready_at is not null))
);

-- A trigger function cannot be called directly, so it needs no execute grant or revoke.
create or replace function public.cause_wallets_write_once() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.draft_id is distinct from old.draft_id or new.owner_id is distinct from old.owner_id
    or new.public_key is distinct from old.public_key or new.secret_cipher is distinct from old.secret_cipher
    or old.contract_id is not null and new.contract_id is distinct from old.contract_id
    or old.campaign_id is not null and new.campaign_id is distinct from old.campaign_id
    or old.state = 'ready' and new.state is distinct from 'ready'
  then
    raise exception 'cause_wallets rows are write-once: the key, the draft and the recorded cause never change';
  end if;
  return new;
end;
$$;

drop trigger if exists cause_wallets_write_once on public.cause_wallets;
create trigger cause_wallets_write_once before update on public.cause_wallets
  for each row execute function public.cause_wallets_write_once();

alter table public.cause_wallets enable row level security;
revoke all on public.cause_wallets from public, anon, authenticated, service_role;
grant select, insert, update (contract_id, campaign_id, state, ready_at) on public.cause_wallets to service_role;
drop policy if exists "cause_wallets_no_client_access" on public.cause_wallets;
create policy "cause_wallets_no_client_access" on public.cause_wallets as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
