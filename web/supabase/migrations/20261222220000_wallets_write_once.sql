-- One wallet row per address, and a row's owner and address never change (owner decision 5, 22 Dec 2026). Sign-in, Send,
-- the username cache and the passkey move only insert a row or write its other columns, so nothing changes for people.
-- secret_cipher stays writable: a rotation of WALLET_ENC_KEY has to rewrite it, and a key that does not match the row's
-- address is refused when it is read (lib/server/userWallet.ts).
--
-- Check first, read-only, must return no row:
--   select public_key, count(*) from public.wallets group by 1 having count(*) > 1;
-- Rollback (down):
--   drop trigger if exists wallets_write_once on public.wallets;
--   drop function if exists public.wallets_write_once();
--   drop index if exists public.wallets_public_key_key;
-- An address that is there twice stops this migration as a whole; nothing is changed or deleted then.
begin;

create unique index if not exists wallets_public_key_key on public.wallets (public_key);

create or replace function public.wallets_write_once() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id or new.public_key is distinct from old.public_key then
    raise exception 'wallets rows keep their owner and address';
  end if;
  return new;
end;
$$;

drop trigger if exists wallets_write_once on public.wallets;
create trigger wallets_write_once before update on public.wallets
  for each row execute function public.wallets_write_once();

commit;
