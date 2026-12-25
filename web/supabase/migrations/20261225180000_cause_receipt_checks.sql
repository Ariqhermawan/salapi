-- What Stellar shows for each saved cause payment (Instawards Sprint 2 D4, 25 Dec 2026). Testnet only.
--
-- Every donation, withdrawal, release, claim and refund is already saved with its hash before it is submitted
-- (cause_campaign_v2_operations, cause_v5_withdrawals, cause_v5_income_sends). The 10-minute cron
-- (app/api/cron/transaction-receipts, web/lib/server/causeReceipts.ts) reads each settled one once from Horizon and keeps
-- here whether the chain agrees with the saved row. The receipt report shows it beside the payment.
--
--   matched         the envelope and its token movements are exactly the saved payment, or it is saved as failed and Stellar
--                   has no successful transaction for it (`reason` then says whether it failed there or never landed).
--   mismatch        a successful transaction that is not the saved payment. `reason` says which part differs.
--   not_successful  saved as confirmed, but Stellar has no successful transaction for it.
--   ledger, fee_charged_stroops, fee_payer   from the chain. Null when the transaction is not on it.
--   platform_fee_units, organizer_fee_units  the campaign fees a matched release paid, which its saved row does not say.
--                   Null for every other payment.
--
-- Nothing is recorded while Horizon cannot be read or a payment is still open. No owner, donor or gift is kept: only a
-- hash and public chain facts. The service role adds rows and reads them; nobody changes or removes one from the app. To
-- have a payment checked again (after the matcher was corrected) the owner deletes its row, and the next cron reads it anew:
--   delete from public.cause_receipt_checks where transaction_hash = '<hash>';
--
-- Additive only: one new table. No existing row, table or constraint is read or changed. It may be applied before or after
-- the code that uses it: without the table the cron skips this job and the report says 'not_checked'.
--
-- Rollback (down). Everything in it can be read from Horizon again:
--   drop table if exists public.cause_receipt_checks;

begin;

create table if not exists public.cause_receipt_checks (
  transaction_hash text primary key check (transaction_hash ~ '^[a-f0-9]{64}$'),
  result text not null check (result in ('matched', 'mismatch', 'not_successful')),
  reason text check (reason ~ '^[a-z_]{1,40}$'),
  ledger bigint check (ledger > 0),
  fee_charged_stroops bigint check (fee_charged_stroops >= 0),
  fee_payer text check (fee_payer ~ '^G[A-Z2-7]{55}$'),
  platform_fee_units bigint check (platform_fee_units >= 0),
  organizer_fee_units bigint check (organizer_fee_units >= 0),
  checked_at timestamptz not null default now(),
  check (result = 'matched' or reason is not null),
  check ((ledger is null) = (fee_charged_stroops is null) and (ledger is null) = (fee_payer is null)),
  check ((platform_fee_units is null) = (organizer_fee_units is null) and (platform_fee_units is null or result = 'matched'))
);

alter table public.cause_receipt_checks enable row level security;
revoke all on public.cause_receipt_checks from public, anon, authenticated, service_role;
grant select, insert on public.cause_receipt_checks to service_role;
drop policy if exists "cause_receipt_checks_no_client_access" on public.cause_receipt_checks;
create policy "cause_receipt_checks_no_client_access" on public.cause_receipt_checks as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
