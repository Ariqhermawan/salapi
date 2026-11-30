begin;

-- Cause reports are private moderation records. No browser role can read them;
-- reporter and moderator access goes through the authenticated server only.
create table if not exists public.cause_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null,
  cause_id text not null check (
    case when cause_id ~ '^[1-9][0-9]{0,19}$' then cause_id::numeric <= 18446744073709551615 else false end
  ),
  subject_type text not null check (subject_type in ('cause', 'ngo', 'organizer')),
  subject_id text not null check (char_length(btrim(subject_id)) between 1 and 128),
  reason text not null check (reason in ('fraud', 'scam', 'misleading_story', 'money_not_used', 'other')),
  details text not null check (char_length(btrim(details)) between 10 and 3000),
  status text not null default 'received' check (status in ('received', 'under_review', 'resolved', 'no_action')),
  evidence_paths text[] not null,
  status_updated_at timestamptz not null default clock_timestamp(),
  status_updated_by uuid,
  closed_at timestamptz,
  evidence_purge_after timestamptz,
  evidence_purged_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint cause_reports_subject_scope check (subject_type <> 'cause' or subject_id = cause_id),
  constraint cause_reports_evidence_scope check (
    (evidence_purged_at is null and cardinality(evidence_paths) between 1 and 5)
    or (evidence_purged_at is not null and cardinality(evidence_paths) = 0)
  ),
  constraint cause_reports_terminal_retention check (
    (status in ('received', 'under_review') and closed_at is null and evidence_purge_after is null)
    or (status in ('resolved', 'no_action') and closed_at is not null
      and evidence_purge_after = closed_at + interval '90 days')
  ),
  constraint cause_reports_purge_scope check (
    evidence_purged_at is null or (status in ('resolved', 'no_action') and evidence_purge_after <= evidence_purged_at and cardinality(evidence_paths) = 0)
  )
);

create index if not exists cause_reports_reporter_recent_idx on public.cause_reports (reporter_id, created_at desc);
create index if not exists cause_reports_moderation_queue_idx on public.cause_reports (status, created_at asc);
create index if not exists cause_reports_evidence_retention_idx on public.cause_reports (evidence_purge_after asc)
  where status in ('resolved', 'no_action') and evidence_purged_at is null;

create table if not exists public.cause_report_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.cause_reports(id) on delete cascade,
  event_type text not null check (event_type in ('submitted', 'status_changed', 'evidence_purged')),
  from_status text check (from_status is null or from_status in ('received', 'under_review', 'resolved', 'no_action')),
  to_status text not null check (to_status in ('received', 'under_review', 'resolved', 'no_action')),
  actor_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint cause_report_events_shape check (
    (event_type = 'submitted' and from_status is null and to_status = 'received')
    or (event_type = 'status_changed' and from_status is not null and from_status <> to_status)
    or (event_type = 'evidence_purged' and from_status = to_status and to_status in ('resolved', 'no_action'))
  )
);
create index if not exists cause_report_events_history_idx on public.cause_report_events (report_id, created_at asc);

create table if not exists public.cause_report_rate_limits (
  reporter_id uuid primary key,
  window_started_at timestamptz not null,
  submission_count integer not null check (submission_count between 1 and 4)
);

-- Reuse the existing Supabase private-image storage service. The runtime also
-- checks this exact configuration before accepting uploads or signing URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('campaign-report-evidence', 'campaign-report-evidence', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

do $$ begin
  if not exists (
    select 1 from storage.buckets where id = 'campaign-report-evidence'
      and name = 'campaign-report-evidence' and public = false and file_size_limit = 2097152
      and allowed_mime_types = array['image/jpeg','image/png','image/webp']
  ) then
    raise exception 'campaign-report-evidence must be a new private 2 MiB image bucket with the reviewed MIME types; inspect the existing bucket before changing it.';
  end if;
end $$;

alter table public.cause_reports enable row level security;
alter table public.cause_report_events enable row level security;
alter table public.cause_report_rate_limits enable row level security;
revoke all on public.cause_reports, public.cause_report_events, public.cause_report_rate_limits from public, anon, authenticated, service_role;
grant select on public.cause_reports, public.cause_report_events to service_role;
grant select, insert, update, delete on public.cause_report_rate_limits to service_role;
drop policy if exists cause_reports_no_client_access on public.cause_reports;
create policy cause_reports_no_client_access on public.cause_reports as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists cause_report_events_no_client_access on public.cause_report_events;
create policy cause_report_events_no_client_access on public.cause_report_events as restrictive for all to anon, authenticated using (false) with check (false);
drop policy if exists cause_report_rate_limits_no_client_access on public.cause_report_rate_limits;
create policy cause_report_rate_limits_no_client_access on public.cause_report_rate_limits as restrictive for all to anon, authenticated using (false) with check (false);

-- A private bucket does not override an existing broad permissive policy on
-- storage.objects. Deny every direct client operation for this evidence bucket;
-- the authenticated server issues scoped signed URLs after its moderator gate.
drop policy if exists cause_report_evidence_no_client_insert on storage.objects;
create policy cause_report_evidence_no_client_insert on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'campaign-report-evidence');
drop policy if exists cause_report_evidence_no_client_update on storage.objects;
create policy cause_report_evidence_no_client_update on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'campaign-report-evidence')
with check (bucket_id <> 'campaign-report-evidence');
drop policy if exists cause_report_evidence_no_client_delete on storage.objects;
create policy cause_report_evidence_no_client_delete on storage.objects as restrictive
for delete to anon, authenticated using (bucket_id <> 'campaign-report-evidence');
drop policy if exists cause_report_evidence_no_client_select on storage.objects;
create policy cause_report_evidence_no_client_select on storage.objects as restrictive
for select to anon, authenticated using (bucket_id <> 'campaign-report-evidence');

create or replace function public.submit_cause_report(
  p_reporter_id uuid,
  p_cause_id text,
  p_subject_type text,
  p_subject_id text,
  p_reason text,
  p_details text,
  p_evidence_paths text[]
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
  v_report_id uuid;
  v_now timestamptz := clock_timestamp();
begin
  if p_reporter_id is null
    or not (case when p_cause_id ~ '^[1-9][0-9]{0,19}$' then p_cause_id::numeric <= 18446744073709551615 else false end)
    or p_subject_type is null or p_subject_type not in ('cause', 'ngo', 'organizer')
    or p_subject_id is null or char_length(btrim(p_subject_id)) not between 1 and 128
    or p_subject_type = 'cause' and p_subject_id <> p_cause_id
    or p_reason is null or p_reason not in ('fraud', 'scam', 'misleading_story', 'money_not_used', 'other')
    or p_details is null or char_length(btrim(p_details)) not between 10 and 3000
    or cardinality(coalesce(p_evidence_paths, '{}')) not between 1 and 5
    or cardinality(p_evidence_paths) <> (select count(distinct path) from unnest(p_evidence_paths) as evidence(path))
    or exists (
      select 1 from unnest(coalesce(p_evidence_paths, '{}')) as evidence(path)
      where path !~ ('^' || p_reporter_id::text || '/' || p_cause_id || '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$')
    )
  then
    raise exception 'Invalid cause report';
  end if;

  insert into public.cause_report_rate_limits (reporter_id, window_started_at, submission_count)
  values (p_reporter_id, v_now, 1)
  on conflict (reporter_id) do update set
    window_started_at = case
      when public.cause_report_rate_limits.window_started_at <= v_now - interval '10 minutes' then v_now
      else public.cause_report_rate_limits.window_started_at
    end,
    submission_count = case
      when public.cause_report_rate_limits.window_started_at <= v_now - interval '10 minutes' then 1
      else least(public.cause_report_rate_limits.submission_count + 1, 4)
    end
  returning submission_count into v_count;

  if v_count > 3 then return jsonb_build_object('ok', false, 'code', 'rate_limited'); end if;

  insert into public.cause_reports (reporter_id, cause_id, subject_type, subject_id, reason, details, evidence_paths)
  values (p_reporter_id, p_cause_id, p_subject_type, p_subject_id, p_reason, btrim(p_details), p_evidence_paths)
  returning id into v_report_id;

  insert into public.cause_report_events (report_id, event_type, from_status, to_status, actor_id)
  values (v_report_id, 'submitted', null, 'received', p_reporter_id);

  return jsonb_build_object('ok', true, 'reportId', v_report_id, 'status', 'received');
end;
$$;

create or replace function public.transition_cause_report(
  p_report_id uuid,
  p_expected_status text,
  p_new_status text,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_current text;
  v_now timestamptz := clock_timestamp();
begin
  if p_report_id is null or p_actor_id is null
    or p_expected_status is null or p_expected_status not in ('received', 'under_review', 'resolved', 'no_action')
    or p_new_status is null or p_new_status not in ('received', 'under_review', 'resolved', 'no_action')
  then return jsonb_build_object('ok', false, 'code', 'invalid_input'); end if;

  select status into v_current from public.cause_reports where id = p_report_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if v_current = p_new_status then return jsonb_build_object('ok', true, 'code', 'already_set', 'status', v_current); end if;
  if v_current <> p_expected_status then return jsonb_build_object('ok', false, 'code', 'conflict', 'status', v_current); end if;
  if not ((v_current = 'received' and p_new_status = 'under_review')
    or (v_current = 'under_review' and p_new_status in ('resolved', 'no_action'))) then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'status', v_current);
  end if;

  update public.cause_reports set
    status = p_new_status,
    status_updated_at = v_now,
    status_updated_by = p_actor_id,
    closed_at = case when p_new_status in ('resolved', 'no_action') then v_now else null end,
    evidence_purge_after = case when p_new_status in ('resolved', 'no_action') then v_now + interval '90 days' else null end,
    updated_at = v_now
  where id = p_report_id;

  insert into public.cause_report_events (report_id, event_type, from_status, to_status, actor_id)
  values (p_report_id, 'status_changed', v_current, p_new_status, p_actor_id);

  return jsonb_build_object('ok', true, 'code', 'updated', 'status', p_new_status);
end;
$$;

create or replace function public.purge_cause_report_evidence(
  p_report_id uuid,
  p_expected_paths text[]
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
begin
  update public.cause_reports set evidence_paths = '{}', evidence_purged_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_report_id and evidence_paths = p_expected_paths and evidence_purged_at is null
    and status in ('resolved', 'no_action') and evidence_purge_after <= clock_timestamp()
  returning status into v_status;
  if not found then return false; end if;

  insert into public.cause_report_events (report_id, event_type, from_status, to_status, actor_id)
  values (p_report_id, 'evidence_purged', v_status, v_status, null);
  return true;
end;
$$;

revoke all on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.transition_cause_report(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.purge_cause_report_evidence(uuid, text[]) from public, anon, authenticated;
grant execute on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) to service_role;
grant execute on function public.transition_cause_report(uuid, text, text, uuid) to service_role;
grant execute on function public.purge_cause_report_evidence(uuid, text[]) to service_role;

comment on table public.cause_reports is 'Private Cause/NGO/organizer reports. Evidence is stored only in the private campaign-report-evidence bucket and purged 90 days after closure.';
comment on table public.cause_report_events is 'Private append-only moderation and evidence-retention audit history for cause_reports.';

commit;
