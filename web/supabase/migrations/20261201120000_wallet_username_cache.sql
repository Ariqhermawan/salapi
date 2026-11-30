-- Keep the Send username index current when an account claims or refreshes its
-- registry name. Review still resolves the exact username on Stellar Testnet.
begin;

alter table public.wallets
  add column username text check (username is null or username ~ '^[a-z0-9_]{3,32}$');

create index wallets_username_prefix
  on public.wallets (username text_pattern_ops)
  where username is not null;

with latest as (
  select distinct on (user_id) user_id, wallet, username
  from public.admin_account_snapshots
  where wallet is not null and username is not null
  order by user_id, day desc, captured_at desc
)
update public.wallets w
set username = latest.username
from latest
where w.user_id = latest.user_id and w.public_key = latest.wallet;

commit;
