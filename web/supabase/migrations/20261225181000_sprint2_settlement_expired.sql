-- Sprint 2 settlement pilot: let sprint2_settlement_receipts hold 'expired' (Instawards Sprint 2 D3/D4, 25 Dec 2026).
--
-- 20261217130000 widens this check only where the table already exists. Production ran it on 17 Dec 2026 without the
-- table, so applying 20261209123000 there now creates the original check, which refuses 'expired'. An envelope that never
-- reached a ledger would then stay 'pending' for ever and, through sprint2_settlement_one_unresolved_wallet, stop that
-- wallet from every later action of the pilot.
--
-- Order in Production: 20261209123000 first, then this file, both before the pilot is opened (SPRINT2_SETTLEMENT_*).
-- Without the table this file fails on purpose, so the wrong order is never recorded as done. Where 20261217130000
-- already widened the check it is replaced by the same one. No row is read, changed or removed; the table is empty.
--
-- Rollback: put the check back without 'expired', once no row has that status.

begin;

alter table public.sprint2_settlement_receipts drop constraint if exists sprint2_settlement_receipts_status_check;
alter table public.sprint2_settlement_receipts add constraint sprint2_settlement_receipts_status_check
  check (status in ('review', 'cancelled', 'submitting', 'pending', 'confirmed', 'failed', 'expired'));

commit;
