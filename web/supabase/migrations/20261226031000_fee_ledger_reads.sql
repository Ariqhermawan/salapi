-- When each wallet of the fee ledger was last read to the end of its list on Stellar (26 Dec 2026, owner request). Testnet only.
--
-- fee_ledger holds only what moved, so a wallet where nothing moved looks the same as one that nobody could read. The admin panel
-- opens from that table alone, and has to know which of the two it is: nothing found is a zero only up to the last whole read.
--
--   account   the wallet, as in fee_ledger.account. One row for each, overwritten by the next whole read.
--   read_at   when that read began. Everything that happened on the wallet before it is in fee_ledger.
--
-- web/lib/server/feeLedger.ts writes it after the hourly cron and after a page read Stellar, and reads it for a page that opens
-- from the table alone. Additive only: nothing existing is read or changed. It may be applied before or after the code that uses
-- it is live: without it a wallet counts as read up to its newest row, and one without a row as never read.
--
-- Rollback (down), at any time, the code works without it:
--   drop table if exists public.fee_ledger_reads;

begin;

create table if not exists public.fee_ledger_reads (
  account text primary key constraint fee_ledger_reads_account_check check (account ~ '^G[A-Z2-7]{55}$'),
  read_at timestamptz not null
);

alter table public.fee_ledger_reads enable row level security;
revoke all on table public.fee_ledger_reads from public, anon, authenticated, service_role;
grant select, insert, update on table public.fee_ledger_reads to service_role;

commit;
