-- Two functions only a trigger runs can no longer be called by a browser. Testnet only.
--
-- A new function may be run by everyone (public), and Supabase also names anon and authenticated, so all three are taken
-- away. Postgres asks for this right when a trigger is made, not when it fires: both go on working by themselves.
--
--   cause_v5_keep_left_gift   made by 20261224130000_cause_v5_returns.sql.
--   rls_auto_enable           turns row level security on for a new table. No migration here makes it, so a database
--                             without it is left as it is.
--
-- Applied in Production by hand on 1 Jan 2027, 18:14 WIB; its row in supabase_migrations.schema_migrations was added on
-- 2 Jan 2027. This file gives a new database the same, and running it again changes nothing. No data is read or changed.
--
-- Rollback (down):
--   grant execute on function public.cause_v5_keep_left_gift() to public;
--   grant execute on function public.rls_auto_enable() to public;

begin;

revoke execute on function public.cause_v5_keep_left_gift() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

commit;
