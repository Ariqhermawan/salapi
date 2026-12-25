-- What an admin did about a cause from the panel (26 Dec 2026, owner request): hold it, open it again, keep it out of the lists,
-- put it back. Testnet only.
--
-- Append-only: one row is one step, and the newest step of each pair is what counts now.
--   hold / release   while held, Salapi prepares and sends no gift to this cause and no withdrawal, fee or tip out of it.
--                    Refunds, photos and ratings go on. Nothing on Stellar changes: this is not the contract's own freeze(),
--                    which cannot be undone and stays a command of the owner (SECURITY.md).
--   hide / show      while hidden, the public lists leave it out; its own address still opens.
--
--   contract_id, campaign_id   the cause exactly: every deployment counts from 1 again.
--   reason                     why, for the team only. A hold needs one.
--   actor_id                   the admin. No foreign key on purpose: this record outlives the account.
--
-- web/lib/server/causeControls.ts reads and writes it. Additive only: nothing existing is read or changed. Apply it before the
-- code that reads it is live: a gift or a withdrawal is refused while nobody can say whether its cause is held.
--
-- Rollback (down), only together with a deploy of the code before it:
--   drop table if exists public.cause_controls;

begin;

create table if not exists public.cause_controls (
  id bigint generated always as identity primary key,
  contract_id text not null constraint cause_controls_contract_check check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id bigint not null constraint cause_controls_campaign_check check (campaign_id > 0),
  action text not null constraint cause_controls_action_check check (action in ('hold', 'release', 'hide', 'show')),
  reason text not null default '' constraint cause_controls_reason_check check (char_length(reason) <= 300 and (action <> 'hold' or char_length(btrim(reason)) >= 5)),
  actor_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists cause_controls_cause on public.cause_controls (contract_id, campaign_id, id desc);

alter table public.cause_controls enable row level security;
revoke all on table public.cause_controls from public, anon, authenticated, service_role;
grant select, insert on table public.cause_controls to service_role;

commit;
