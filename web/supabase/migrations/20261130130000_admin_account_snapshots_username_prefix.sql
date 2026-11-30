-- Prefix suggestions use only the current day's server-only on-chain snapshot.
-- Keep the lookup indexed without exposing snapshot rows through client roles.
create index admin_account_snapshots_username_prefix
  on public.admin_account_snapshots (day, username text_pattern_ops)
  where username is not null and wallet is not null;
