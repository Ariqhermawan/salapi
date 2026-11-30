-- Sumsub Sandbox binding and status metadata only. No applicant PII or documents.
create table if not exists public.sumsub_applicants (
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  applicant_type text not null check (applicant_type in ('individual', 'company')),
  external_user_id text not null unique,
  applicant_id text unique,
  status text not null default 'not_started' check (status in ('not_started', 'pending', 'approved', 'retry', 'rejected')),
  last_event_at timestamptz,
  last_event_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, wallet_address, applicant_type)
);

alter table public.sumsub_applicants enable row level security;
revoke all on public.sumsub_applicants from public, anon, authenticated;
grant all on public.sumsub_applicants to service_role;

create or replace function public.sumsub_reserve_applicant_binding(
  p_owner_id uuid,
  p_wallet_address text,
  p_applicant_type text,
  p_external_user_id text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_owner_id is null or p_wallet_address is null or p_applicant_type is null or p_external_user_id is null
    or p_wallet_address !~ '^G[A-Z2-7]{55}$'
    or p_applicant_type not in ('individual', 'company')
    or p_external_user_id !~ ('^salapi-sandbox-v1-' || p_applicant_type || '-[a-f0-9]{64}$') then
    return false;
  end if;

  insert into public.sumsub_applicants (owner_id, wallet_address, applicant_type, external_user_id)
  values (p_owner_id, p_wallet_address, p_applicant_type, p_external_user_id)
  on conflict (owner_id, wallet_address, applicant_type) do nothing;

  return exists (
    select 1 from public.sumsub_applicants
    where owner_id = p_owner_id and wallet_address = p_wallet_address
      and applicant_type = p_applicant_type and external_user_id = p_external_user_id
  );
end;
$$;

create or replace function public.sumsub_bind_webhook_applicant(
  p_external_user_id text,
  p_applicant_id text,
  p_applicant_type text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_external_user_id is null or p_applicant_id is null or p_applicant_type is null
    or length(p_applicant_id) = 0 or length(p_applicant_id) > 128
    or p_applicant_type not in ('individual', 'company') then
    return false;
  end if;

  update public.sumsub_applicants
  set applicant_id = p_applicant_id, updated_at = now()
  where external_user_id = p_external_user_id
    and applicant_type = p_applicant_type
    and applicant_id is null;
  if found then return true; end if;
  return exists (
    select 1 from public.sumsub_applicants
    where external_user_id = p_external_user_id
      and applicant_type = p_applicant_type and applicant_id = p_applicant_id
  );
end;
$$;

create or replace function public.sumsub_apply_review_event(
  p_external_user_id text,
  p_applicant_id text,
  p_applicant_type text,
  p_status text,
  p_event_at timestamptz,
  p_event_key text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_external_user_id is null or p_applicant_id is null or p_applicant_type is null or p_status is null
    or p_event_at is null or p_event_key is null
    or p_applicant_type not in ('individual', 'company')
    or p_status not in ('pending', 'approved', 'retry', 'rejected')
    or p_event_key !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  update public.sumsub_applicants
  set applicant_id = coalesce(applicant_id, p_applicant_id),
      status = p_status,
      last_event_at = p_event_at,
      last_event_key = p_event_key,
      updated_at = now()
  where external_user_id = p_external_user_id
    and applicant_type = p_applicant_type
    and (applicant_id is null or applicant_id = p_applicant_id)
    and last_event_key is distinct from p_event_key
    and (
      last_event_at is null
      or p_event_at > last_event_at
      or (p_event_at = last_event_at and p_status = 'rejected' and status <> 'rejected')
      or (p_event_at = last_event_at and p_status = 'retry' and status in ('approved', 'pending'))
      or (p_event_at = last_event_at and p_status = 'approved' and status = 'pending')
    );
  return found;
end;
$$;

revoke all on function public.sumsub_reserve_applicant_binding(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.sumsub_bind_webhook_applicant(text, text, text) from public, anon, authenticated;
revoke all on function public.sumsub_apply_review_event(text, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.sumsub_reserve_applicant_binding(uuid, text, text, text) to service_role;
grant execute on function public.sumsub_bind_webhook_applicant(text, text, text) to service_role;
grant execute on function public.sumsub_apply_review_event(text, text, text, text, timestamptz, text) to service_role;
