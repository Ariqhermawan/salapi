-- Donor comments on a cause (owner request, 17 Dec 2026: "user yang donate ke campaign itu bisa comment ke campaign yg dia
-- donate, khusus yg donate saja"). A signed-in donor writes one short plain-text comment per confirmed donation to a
-- Cause v2-WASM cause (v2 XLM and v3 USDC share cause_campaign_v2_operations); everyone can read them on the cause page.
--
-- Additive only: one new table, its indexes and the same no-client-access RLS as the other Cause v2 tables. No existing
-- row is read, changed or removed.
--
-- Rules the server enforces before it inserts (lib/server/causeDonorComments.ts):
--   * only the donor: the signed-in owner of a confirmed `donate` row in cause_campaign_v2_operations for this cause,
--     sent from the account's current wallet; the cause's organizer never comments on their own cause;
--   * one comment per confirmed donation (transaction_hash unique), written once and never edited: no update of body
--     is granted, so the database refuses an edit too;
--   * 1-280 characters of plain text: whitespace collapsed, no control characters, no links, no HTML tags;
--   * at most 3 comments per account in 10 minutes and 20 in 24 hours.
-- The checks below back up the text rules and one comment per donation; who may comment (the donor, their wallet,
-- not the organizer) and the rate limit are checked by the server only, the sole writer (service role).
-- Removal: the author removes their own comment by setting removed_at; it is never shown again, and its donation
-- cannot take a second comment. Moderation: an admin hides one by setting hidden_at (and hidden_by) from the admin
-- panel; a hidden comment is never rendered. Those three columns are the only ones the server may update. Deleting
-- the account deletes its comments (owner_id cascade).
--
-- Rollback (down). Safe at any time: the cause page then shows no comments.
--   drop table if exists public.cause_donor_comments;

begin;

create table if not exists public.cause_donor_comments (
  comment_id uuid primary key default gen_random_uuid(),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  donor_wallet text not null check (donor_wallet ~ '^G[A-Z2-7]{55}$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
  body text not null check (char_length(body) between 1 and 280 and body = btrim(body)
    and body !~ '[[:cntrl:]]' and body !~ '<[/!a-zA-Z]' and body !~* '[a-z][a-z0-9+.-]*://' and body !~* 'www\.'),
  removed_at timestamptz,
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (contract_id, transaction_hash)
    references public.cause_campaign_v2_operations (contract_id, transaction_hash) on delete cascade
);
create index if not exists cause_donor_comments_cause_idx
  on public.cause_donor_comments (contract_id, campaign_id, created_at desc) where removed_at is null and hidden_at is null;
create index if not exists cause_donor_comments_owner_idx
  on public.cause_donor_comments (owner_id, created_at desc);
create index if not exists cause_donor_comments_recent_idx
  on public.cause_donor_comments (created_at desc);

alter table public.cause_donor_comments enable row level security;
revoke all on public.cause_donor_comments from public, anon, authenticated, service_role;
grant select, insert on public.cause_donor_comments to service_role;
grant update (removed_at, hidden_at, hidden_by) on public.cause_donor_comments to service_role;
drop policy if exists "cause_donor_comments_no_client_access" on public.cause_donor_comments;
create policy "cause_donor_comments_no_client_access" on public.cause_donor_comments as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
