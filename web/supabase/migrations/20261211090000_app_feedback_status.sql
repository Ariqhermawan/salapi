-- Feedback handling state for the admin panel and the daily digest's "Belum ditangani" count (owner, 10 Dec 2026).
--
-- Additive only: three new columns, a check and a column-level grant. Every existing row becomes 'open' through the
-- default; no row is otherwise read, changed or removed. Users still cannot read or write app_feedback at all (the
-- restrictive no-client policy and the revokes of 20261127100000 are untouched), and submit_app_feedback inserts only
-- its own columns, so a new row is always 'open'. Only the server's service role may change the handling columns, and
-- only those three.
--
-- Rollback (down), safe while no code reads the columns:
--   revoke update (status, handled_at, handled_by) on public.app_feedback from service_role;
--   alter table public.app_feedback drop constraint if exists app_feedback_handled_scope,
--     drop column if exists handled_by, drop column if exists handled_at, drop column if exists status;

begin;

alter table public.app_feedback
  add column if not exists status text not null default 'open' check (status in ('open', 'handled')),
  add column if not exists handled_at timestamptz,
  add column if not exists handled_by uuid references auth.users(id) on delete set null;

alter table public.app_feedback drop constraint if exists app_feedback_handled_scope;
alter table public.app_feedback add constraint app_feedback_handled_scope check (
  (status = 'open' and handled_at is null and handled_by is null) or (status = 'handled' and handled_at is not null)
);

grant update (status, handled_at, handled_by) on public.app_feedback to service_role;

commit;
