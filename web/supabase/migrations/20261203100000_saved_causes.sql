-- Saved causes (the bookmark on a Cause card or page) are a private account preference,
-- not a pledge, donation record or public listing. Additive: one new table, no existing data
-- is read, changed or deleted. Rows are written only by the server after it verifies the
-- signed-in, confirmed Supabase user (lib/server/savedCauses.ts); clients have no direct access.
begin;

create table if not exists public.saved_causes (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Catalog ids: "12" for a Cause v1 campaign, "v2-12" for a Cause v2 campaign (u64 campaign id).
  cause_id text not null check (
    cause_id ~ '^(v2-)?[1-9][0-9]{0,19}$'
    and regexp_replace(cause_id, '^v2-', '')::numeric <= 18446744073709551615
  ),
  created_at timestamptz not null default now(),
  primary key (user_id, cause_id)
);

create index if not exists saved_causes_recent_idx
  on public.saved_causes (user_id, created_at desc);

alter table public.saved_causes enable row level security;
revoke all on public.saved_causes from public, anon, authenticated, service_role;
grant select, insert, delete on public.saved_causes to service_role;
drop policy if exists "saved_causes_no_client_access" on public.saved_causes;
create policy "saved_causes_no_client_access" on public.saved_causes as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
