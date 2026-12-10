-- The landing's live figures, one row (owner, 11 Dec 2026: "bikin jadi instan aja angkanya"). The server writes the
-- latest count after a write the app confirmed (and on its 30 s read); open landings follow the row over Supabase
-- Realtime, so a gift rolls the numbers within seconds. Aggregate figures only (the same as /api/public/landing-stats):
-- no wallet, user id or amount of any one gift. Additive: a new table and function, no existing data touched.

create table if not exists public.landing_stats_snapshot (
  id smallint primary key default 1 check (id = 1),
  stats jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  as_of timestamptz not null default 'epoch'
);

alter table public.landing_stats_snapshot enable row level security;

-- Anyone may read the figures (they are already public); only the server writes them.
drop policy if exists "Landing figures are public" on public.landing_stats_snapshot;
create policy "Landing figures are public" on public.landing_stats_snapshot for select to anon, authenticated using (true);
revoke all on public.landing_stats_snapshot from anon, authenticated;
grant select on public.landing_stats_snapshot to anon, authenticated;
grant select, insert, update on public.landing_stats_snapshot to service_role;

insert into public.landing_stats_snapshot (id) values (1) on conflict (id) do nothing;

-- Realtime sends each change of the row to the landings that follow it.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'landing_stats_snapshot') then
    alter publication supabase_realtime add table public.landing_stats_snapshot;
  end if;
end $$;

-- A count only moves the row forward: it must be newer than the row, and it must change a figure. A figure the count
-- could not read (null) keeps the row's last value. Returns whether the row changed.
create or replace function public.publish_landing_stats(p_stats jsonb, p_as_of timestamptz)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  with merged as (
    select s.stats || jsonb_strip_nulls(p_stats) as stats from public.landing_stats_snapshot s where s.id = 1
  ), changed as (
    update public.landing_stats_snapshot s set stats = merged.stats, as_of = p_as_of
    from merged
    where s.id = 1 and jsonb_typeof(p_stats) = 'object' and s.as_of < p_as_of and s.stats is distinct from merged.stats
    returning 1
  )
  select exists (select 1 from changed);
$$;

revoke all on function public.publish_landing_stats(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.publish_landing_stats(jsonb, timestamptz) to service_role;
