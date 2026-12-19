-- Didit KYC/KYB (Sandbox, Testnet only), behind NEXT_PUBLIC_KYC_PROVIDER=didit. Additive: a new table only; Sumsub's
-- tables and functions are untouched. Idempotent so it can be run once from the SQL editor and later by `db push`.
create table if not exists public.didit_kyc_sessions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  wallet_address text not null check (wallet_address ~ '^G[A-Z2-7]{55}$'),
  applicant_type text not null check (applicant_type in ('individual', 'company')),
  vendor_data text not null unique check (vendor_data ~ '^salapi-didit-v1-(individual|company)-[a-f0-9]{64}$'),
  session_id uuid unique,
  session_url text check (session_url is null or session_url like 'https://verify.didit.me/%'),
  status text not null default 'not_started' check (status in ('not_started', 'pending', 'approved', 'retry', 'rejected')),
  didit_status text,
  environment text check (environment is null or environment in ('sandbox', 'live')),
  approved_at timestamptz,
  last_event_at timestamptz,
  last_event_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, wallet_address, applicant_type)
);

create index if not exists didit_kyc_sessions_wallet_approval_idx
  on public.didit_kyc_sessions (wallet_address, approved_at) where approved_at is not null;

alter table public.didit_kyc_sessions enable row level security;
revoke all on public.didit_kyc_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.didit_kyc_sessions to service_role;
