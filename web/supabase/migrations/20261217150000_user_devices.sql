-- Devices behind each account, for the admin panel's device report (admin.salapi.app, Users section; Ariq,
-- 17 Dec 2026: show that the sign-ups are real people on real phones). Additive only: one new table, two functions
-- for the service role, and a first copy from Supabase Auth's live sessions. No existing row changes.
--
-- One row per account and browser (User-Agent string): when it was first and last seen, and how it was learned.
-- No IP address is stored. Server-only: RLS on with no policies, and only service_role may read or write.
begin;

create table if not exists public.user_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_key text not null check (device_key ~ '^[0-9a-f]{64}$'),
  user_agent text not null check (char_length(user_agent) between 1 and 512 and user_agent !~ '[[:cntrl:]]'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- sign_in: the request that finished a sign-in; auth_session: copied from auth.sessions.
  source text not null default 'sign_in' check (source in ('sign_in', 'auth_session')),
  primary key (user_id, device_key)
);

alter table public.user_devices enable row level security;
revoke all on public.user_devices from public, anon, authenticated, service_role;
grant select on public.user_devices to service_role;

-- The browser that finished a sign-in (lib/server/userDevices.ts recordSignInDevice). The key is the SHA-256 of the
-- stored agent, so the same browser again only moves last_seen_at.
create or replace function public.record_user_device(p_user_id uuid, p_user_agent text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_agent text := left(btrim(p_user_agent), 512);
begin
  if p_user_id is null or v_agent is null or v_agent = '' or v_agent ~ '[[:cntrl:]]' then
    raise exception 'Invalid device';
  end if;
  insert into public.user_devices (user_id, device_key, user_agent, source)
  values (p_user_id, encode(sha256(convert_to(v_agent, 'UTF8')), 'hex'), v_agent, 'sign_in')
  on conflict (user_id, device_key) do update set last_seen_at = greatest(public.user_devices.last_seen_at, now());
end;
$$;

-- Browser agents from Supabase Auth's live sessions (accounts that signed up before this table, the email sign-in, and
-- sessions refreshed from another browser). Only agents that start with "Mozilla/" count: the server's own Auth calls
-- (for example the OAuth code exchange) carry a runtime agent such as "node", not the person's browser.
-- Returns the rows inserted or moved.
create or replace function public.capture_session_devices()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  insert into public.user_devices (user_id, device_key, user_agent, first_seen_at, last_seen_at, source)
  select s.user_id, encode(sha256(convert_to(s.agent, 'UTF8')), 'hex'), s.agent,
    min(s.created_at), max(greatest(s.created_at, coalesce(s.updated_at, s.created_at))), 'auth_session'
  from (
    select user_id, left(btrim(user_agent), 512) as agent, created_at, updated_at
    from auth.sessions
    where user_id is not null and created_at is not null and user_agent like 'Mozilla/%'
  ) s
  where s.agent !~ '[[:cntrl:]]'
  group by s.user_id, s.agent
  on conflict (user_id, device_key) do update set
    first_seen_at = least(public.user_devices.first_seen_at, excluded.first_seen_at),
    last_seen_at = greatest(public.user_devices.last_seen_at, excluded.last_seen_at)
  where excluded.first_seen_at < public.user_devices.first_seen_at
    or excluded.last_seen_at > public.user_devices.last_seen_at;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.record_user_device(uuid, text) from public, anon, authenticated;
revoke all on function public.capture_session_devices() from public, anon, authenticated;
grant execute on function public.record_user_device(uuid, text) to service_role;
grant execute on function public.capture_session_devices() to service_role;

-- The first copy, so accounts that already signed up show a device as soon as this is applied. Skipped (not failed)
-- on an Auth schema without the session user_agent column.
do $$
begin
  if exists (select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'sessions' and column_name = 'user_agent') then
    perform public.capture_session_devices();
  end if;
end;
$$;

commit;
