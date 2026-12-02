begin;

-- Cause v1 and v2 campaigns use separate on-chain ID spaces. Store v2 report IDs
-- with a prefix so moderation links and private evidence paths stay unambiguous.
alter table public.cause_reports drop constraint if exists cause_reports_cause_id_check;
alter table public.cause_reports add constraint cause_reports_cause_id_check check (
  case when cause_id ~ '^(v2-)?[1-9][0-9]{0,19}$'
    then regexp_replace(cause_id, '^v2-', '')::numeric <= 18446744073709551615
    else false end
);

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
    or not (case when p_cause_id ~ '^(v2-)?[1-9][0-9]{0,19}$'
      then regexp_replace(p_cause_id, '^v2-', '')::numeric <= 18446744073709551615 else false end)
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

commit;
