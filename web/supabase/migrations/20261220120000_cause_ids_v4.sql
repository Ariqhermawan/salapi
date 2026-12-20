-- K14 (20 Dec 2026): catalog ids for the Cause v3 · USDC deployment (route prefix "v4").
--
-- The K14 cause contract (CAMC4N…, organizer fee claimed apart) restarts its campaign ids at 1, so its causes are
-- addressed as "v4-N" next to "N" (Cause v1), "v2-N" (Cause v2 · XLM) and "v3-N" (Cause v2 · USDC). Saved causes and
-- cause reports store that catalog id, and both checks plus submit_cause_report accept only "v2-" and "v3-". This widens
-- the prefix to "v2-", "v3-" or "v4-" and keeps the u64 bound and the Vault NGO scope of 20261214120000 exactly.
--
-- This is a constraint widening only: no row is read, changed or removed, and every stored value stays valid. Nothing
-- writes a "v4-" id until a cause exists on that deployment.
--
-- Rollback (down). Only while no row holds a "v4-" id; check first, read-only:
--   select count(*) from public.saved_causes where cause_id like 'v4-%';   -- must be 0
--   select count(*) from public.cause_reports where cause_id like 'v4-%';  -- must be 0
-- then, in one transaction, re-run the saved_causes part of 20261204120000_cause_ids_v3.sql and all of
-- 20261214120000_cause_reports_vault_ngo.sql. Once a "v4-" row exists, leave this migration in place.

begin;

alter table public.saved_causes
  drop constraint if exists saved_causes_cause_id_check;
alter table public.saved_causes
  add constraint saved_causes_cause_id_check check (
    case when cause_id ~ '^(v[234]-)?[1-9][0-9]{0,19}$'
      then regexp_replace(cause_id, '^v[234]-', '')::numeric <= 18446744073709551615
      else false end
  );

alter table public.cause_reports
  drop constraint if exists cause_reports_cause_id_check;
alter table public.cause_reports
  add constraint cause_reports_cause_id_check check (
    cause_id = 'vault'
    or case when cause_id ~ '^(v[234]-)?[1-9][0-9]{0,19}$'
      then regexp_replace(cause_id, '^v[234]-', '')::numeric <= 18446744073709551615
      else false end
  );

-- Fail loudly instead of leaving an older, narrower cause_id check behind under another name. Read-only.
do $$ begin
  if exists (
    select 1 from pg_constraint
    where contype = 'c'
      and (conrelid = 'public.saved_causes'::regclass and conname <> 'saved_causes_cause_id_check'
        or conrelid = 'public.cause_reports'::regclass and conname not in ('cause_reports_cause_id_check', 'cause_reports_vault_scope'))
      and position('cause_id ~' in pg_get_constraintdef(oid)) > 0
  ) then
    raise exception 'saved_causes or cause_reports has another cause_id pattern check; inspect pg_constraint before applying 20261220120000.';
  end if;
end $$;

-- The body is 20261214120000_cause_reports_vault_ngo.sql with only the two "v[23]-" patterns widened to "v[234]-".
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
    or not (p_cause_id = 'vault' or case when p_cause_id ~ '^(v[234]-)?[1-9][0-9]{0,19}$'
      then regexp_replace(p_cause_id, '^v[234]-', '')::numeric <= 18446744073709551615 else false end)
    or p_subject_type is null or p_subject_type not in ('cause', 'ngo', 'organizer')
    or p_subject_id is null or char_length(btrim(p_subject_id)) not between 1 and 128
    or p_subject_type = 'cause' and p_subject_id <> p_cause_id
    or p_cause_id = 'vault' and (p_subject_type <> 'ngo' or p_subject_id !~ '^G[A-Z2-7]{55}$')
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

-- create or replace keeps the function's privileges; restated so this file stands alone.
revoke all on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.submit_cause_report(uuid, text, text, text, text, text, text[]) to service_role;

commit;
