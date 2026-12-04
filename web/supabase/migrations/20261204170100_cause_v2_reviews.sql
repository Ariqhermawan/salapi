-- Cause v2 written reviews (lead decision, 4 Dec 2026): a donor who rated a payout stage on Stellar may add one
-- short plain-text comment to that rating. The stars stay on chain (cause-campaign-v2 `rate`); only the comment is
-- stored here, keyed by the confirmed rating transaction.
--
-- Additive only: one new table, its indexes and the same no-client-access RLS as the other Cause v2 tables. No
-- existing row is read, changed or removed.
--
-- Rules the server enforces before it inserts (lib/server/causeV2Reviews.ts):
--   * only the rater: the signed-in owner of the confirmed `rate` row in cause_campaign_v2_operations, whose wallet
--     signed it, within 24 hours of its confirmation;
--   * one comment per rating, written once and never edited (simplest safe choice; no update of body is granted);
--   * 1-280 characters of plain text: whitespace collapsed, no control characters, no links, no HTML tags.
-- The checks below are the database's backstop for the same rules.
-- Moderation: an admin hides a review by setting hidden_at (and hidden_by) from the admin panel; a hidden review is
-- never rendered. Those two columns are the only ones the server may update.
--
-- Rollback (down). Safe at any time: the cause page and organizer profile fall back to the on-chain rating totals.
--   drop table if exists public.cause_v2_reviews;

begin;

create table if not exists public.cause_v2_reviews (
  review_id uuid primary key default gen_random_uuid(),
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  stage_index integer not null check (stage_index between 0 and 5),
  rater_wallet text not null check (rater_wallet ~ '^G[A-Z2-7]{55}$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
  body text not null check (char_length(body) between 1 and 280 and body = btrim(body)
    and body !~ '[[:cntrl:]]' and body !~ '<[/!a-zA-Z]' and body !~* '[a-z][a-z0-9+.-]*://' and body !~* 'www\.'),
  hidden_at timestamptz,
  hidden_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (contract_id, campaign_id, stage_index, rater_wallet),
  foreign key (contract_id, transaction_hash)
    references public.cause_campaign_v2_operations (contract_id, transaction_hash) on delete cascade
);
create index if not exists cause_v2_reviews_campaign_idx
  on public.cause_v2_reviews (contract_id, campaign_id, created_at desc);
create index if not exists cause_v2_reviews_recent_idx
  on public.cause_v2_reviews (created_at desc);

alter table public.cause_v2_reviews enable row level security;
revoke all on public.cause_v2_reviews from public, anon, authenticated, service_role;
grant select, insert on public.cause_v2_reviews to service_role;
grant update (hidden_at, hidden_by) on public.cause_v2_reviews to service_role;
drop policy if exists "cause_v2_reviews_no_client_access" on public.cause_v2_reviews;
create policy "cause_v2_reviews_no_client_access" on public.cause_v2_reviews as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
