-- One sign-up grant per sign-in identity, also after Delete account (owner decision 2, 22 Dec 2026).
-- usdc_grants rows outlive the account. When an account is deleted, its row keeps a keyed fingerprint (HMAC-SHA-256) of
-- the Google account it signed in with: never the address, the name or the Google id itself. A later account with the
-- same fingerprint gets a `skipped` row instead of a second grant. Accounts that are not deleted carry no fingerprint.
-- Additive: without the column the app grants as before.
--
-- Rollback (down): the fingerprints go with the column, and the app grants as before:
--   drop index if exists public.usdc_grants_identity_idx;
--   alter table public.usdc_grants drop column if exists identity_hmac;
begin;

alter table public.usdc_grants add column if not exists identity_hmac text;
alter table public.usdc_grants drop constraint if exists usdc_grants_identity_hmac;
alter table public.usdc_grants add constraint usdc_grants_identity_hmac check (identity_hmac is null or identity_hmac ~ '^[a-f0-9]{64}$');
create index if not exists usdc_grants_identity_idx on public.usdc_grants (identity_hmac) where identity_hmac is not null;

commit;
