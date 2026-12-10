-- Ops monitoring after Catatu's digest guide (owner request, 10 Dec 2026). Additive only: two new tables, no existing
-- data changes. Both are read and written by the server (service role) alone; the browser reaches app_error_logs only
-- through POST /api/client-errors, which sets user_id from the session itself.
begin;

-- Uncaught errors from salapi.app pages (components/ErrorReporter.tsx). Kept 90 days (the daily digest deletes older rows).
create table if not exists public.app_error_logs (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  message text not null check (char_length(message) between 1 and 1000),
  stack text check (stack is null or char_length(stack) <= 4000),
  url text check (url is null or char_length(url) <= 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  context jsonb check (context is null or (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 2000)),
  app_build text check (app_build is null or char_length(app_build) <= 64),
  created_at timestamptz not null default now()
);
create index if not exists app_error_logs_created_idx on public.app_error_logs (created_at desc);

alter table public.app_error_logs enable row level security;
revoke all on public.app_error_logs from public, anon, authenticated, service_role;
grant select, insert, delete on public.app_error_logs to service_role;
grant usage on sequence public.app_error_logs_id_seq to service_role;

-- One row per daily digest: the figures as they were that morning (open counts, balances) and the message sent, so
-- days can be compared later and the next digest can say what changed.
create table if not exists public.monitoring_digests (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  window_hours integer not null check (window_hours between 1 and 168),
  stats jsonb not null,
  message text not null,
  telegram_ok boolean not null
);
create index if not exists monitoring_digests_created_idx on public.monitoring_digests (created_at desc);

alter table public.monitoring_digests enable row level security;
revoke all on public.monitoring_digests from public, anon, authenticated, service_role;
grant select, insert on public.monitoring_digests to service_role;
grant usage on sequence public.monitoring_digests_id_seq to service_role;

commit;
