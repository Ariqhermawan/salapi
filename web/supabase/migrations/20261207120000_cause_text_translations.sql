-- Cause text translations (7 Dec 2026): Claude Haiku 5.5 translations of an organizer's Cause v2 / v3 title and
-- story into en, tl, id and vi, so a donor reads a cause in their own language. One row per cause; the original on
-- Stellar and in the published metadata stays the record.
--
-- Additive only: one new table with the same no-client-access RLS as the other Cause v2 tables. No existing row is
-- read, changed or removed.
--
-- Rules the server enforces before it writes (lib/server/causeTranslations.ts):
--   * the text translated is read again from Stellar (title) and the published metadata whose hash is on Stellar
--     (story), never from a browser; metadata_hash is that hash, and a row is shown only while it is still the
--     cause's current hash (an edited cause reads as written until it is translated again);
--   * `texts` holds each language other than the source one as { title, summary, story }, checked for length and
--     for links the organizer did not write;
--   * a failed attempt is kept as status `failed` with no texts, tried again after 6 hours, 3 times at most per text.
-- The checks below are the database's backstop for the same rules.
--
-- Rollback (down). Safe at any time: every cause then reads as written.
--   drop table if exists public.cause_text_translations;

begin;

create table if not exists public.cause_text_translations (
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  campaign_id text not null check (campaign_id ~ '^[1-9][0-9]{0,19}$' and campaign_id::numeric <= 18446744073709551615),
  metadata_hash text not null check (metadata_hash ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('ready', 'failed')),
  source_language text check (source_language in ('en', 'tl', 'id', 'vi', 'other')),
  texts jsonb check (texts is null or (jsonb_typeof(texts) = 'object' and pg_column_size(texts) <= 65536)),
  model text not null check (char_length(model) between 1 and 64),
  attempts integer not null default 1 check (attempts between 1 and 100),
  updated_at timestamptz not null default now(),
  primary key (contract_id, campaign_id),
  check ((status = 'ready') = (texts is not null and source_language is not null))
);

alter table public.cause_text_translations enable row level security;
revoke all on public.cause_text_translations from public, anon, authenticated, service_role;
grant select, insert, update on public.cause_text_translations to service_role;
drop policy if exists "cause_text_translations_no_client_access" on public.cause_text_translations;
create policy "cause_text_translations_no_client_access" on public.cause_text_translations as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
