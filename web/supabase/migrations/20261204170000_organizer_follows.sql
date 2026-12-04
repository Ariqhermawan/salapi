-- Organizer follows (lead decision, 4 Dec 2026): a signed-in, non-anonymous Salapi account follows an organizer's
-- public wallet, and the organizer profile shows how many accounts follow it. Off chain on purpose: a follow moves
-- no money and is not a Stellar record. Only the total per organizer is public, read by the server; who follows
-- whom is never exposed.
--
-- Additive only: two new tables, one index, one function and their row level security. No existing row is read,
-- changed or removed (set_organizer_follow reads public.wallets only to refuse a follow of your own wallet).
--
-- organizer_follows: one row per (follower account, organizer wallet).
--   * A signed-in user can read only their own rows (RLS select policy on auth.uid()).
--   * Clients write nothing: insert, update and delete are not granted to anon or authenticated, and restrictive
--     policies refuse them even if a grant is added later. Every follow and unfollow runs set_organizer_follow,
--     which the server calls (service role) for the signed-in account only (lib/server/organizerFollows.ts).
-- organizer_follow_rate_limits: one change counter per account for a 10 minute window. Only the function uses it.
-- set_organizer_follow(follower, organizer wallet, follow): refuses your own wallet, changes nothing (and counts
--   nothing) when the follow is already in the asked state, allows 30 changes per account per 10 minutes and at
--   most 500 followed organizers, then returns { ok, following, followers } or { ok: false, code }.
--
-- Rollback (down). Safe at any time: the profile hides the follower line when it cannot be read.
--   drop function if exists public.set_organizer_follow(uuid, text, boolean);
--   drop table if exists public.organizer_follow_rate_limits;
--   drop table if exists public.organizer_follows;

begin;

create table if not exists public.organizer_follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  organizer_wallet text not null check (organizer_wallet ~ '^G[A-Z2-7]{55}$'),
  created_at timestamptz not null default now(),
  primary key (follower_id, organizer_wallet)
);
create index if not exists organizer_follows_organizer_idx on public.organizer_follows (organizer_wallet);

alter table public.organizer_follows enable row level security;
revoke all on public.organizer_follows from public, anon, authenticated, service_role;
grant select on public.organizer_follows to authenticated;
grant select on public.organizer_follows to service_role;
drop policy if exists "organizer_follows_select_own" on public.organizer_follows;
create policy "organizer_follows_select_own" on public.organizer_follows
  for select to authenticated using (follower_id = (select auth.uid()));
drop policy if exists "organizer_follows_no_client_insert" on public.organizer_follows;
create policy "organizer_follows_no_client_insert" on public.organizer_follows as restrictive
  for insert to anon, authenticated with check (false);
drop policy if exists "organizer_follows_no_client_update" on public.organizer_follows;
create policy "organizer_follows_no_client_update" on public.organizer_follows as restrictive
  for update to anon, authenticated using (false) with check (false);
drop policy if exists "organizer_follows_no_client_delete" on public.organizer_follows;
create policy "organizer_follows_no_client_delete" on public.organizer_follows as restrictive
  for delete to anon, authenticated using (false);

create table if not exists public.organizer_follow_rate_limits (
  follower_id uuid primary key references auth.users (id) on delete cascade,
  window_started_at timestamptz not null,
  change_count integer not null check (change_count between 1 and 31)
);
alter table public.organizer_follow_rate_limits enable row level security;
revoke all on public.organizer_follow_rate_limits from public, anon, authenticated, service_role;
drop policy if exists "organizer_follow_rate_limits_no_client_access" on public.organizer_follow_rate_limits;
create policy "organizer_follow_rate_limits_no_client_access" on public.organizer_follow_rate_limits as restrictive
  for all to anon, authenticated using (false) with check (false);

create or replace function public.set_organizer_follow(p_follower uuid, p_organizer text, p_follow boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_count integer;
begin
  if p_follower is null or p_follow is null or p_organizer is null or p_organizer !~ '^G[A-Z2-7]{55}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;
  if exists (select 1 from public.wallets where user_id = p_follower and public_key = p_organizer) then
    return jsonb_build_object('ok', false, 'code', 'self');
  end if;

  if p_follow = exists (
    select 1 from public.organizer_follows where follower_id = p_follower and organizer_wallet = p_organizer
  ) then
    return jsonb_build_object('ok', true, 'following', p_follow, 'followers',
      (select count(*)::integer from public.organizer_follows where organizer_wallet = p_organizer));
  end if;

  insert into public.organizer_follow_rate_limits (follower_id, window_started_at, change_count)
  values (p_follower, v_now, 1)
  on conflict (follower_id) do update set
    window_started_at = case
      when public.organizer_follow_rate_limits.window_started_at <= v_now - interval '10 minutes' then v_now
      else public.organizer_follow_rate_limits.window_started_at
    end,
    change_count = case
      when public.organizer_follow_rate_limits.window_started_at <= v_now - interval '10 minutes' then 1
      else least(public.organizer_follow_rate_limits.change_count + 1, 31)
    end
  returning change_count into v_count;
  if v_count > 30 then return jsonb_build_object('ok', false, 'code', 'rate_limited'); end if;

  if p_follow then
    if (select count(*) from public.organizer_follows where follower_id = p_follower) >= 500 then
      return jsonb_build_object('ok', false, 'code', 'limit');
    end if;
    insert into public.organizer_follows (follower_id, organizer_wallet) values (p_follower, p_organizer)
    on conflict (follower_id, organizer_wallet) do nothing;
  else
    delete from public.organizer_follows where follower_id = p_follower and organizer_wallet = p_organizer;
  end if;

  return jsonb_build_object('ok', true, 'following', p_follow, 'followers',
    (select count(*)::integer from public.organizer_follows where organizer_wallet = p_organizer));
end;
$$;

revoke all on function public.set_organizer_follow(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_organizer_follow(uuid, text, boolean) to service_role;

commit;
