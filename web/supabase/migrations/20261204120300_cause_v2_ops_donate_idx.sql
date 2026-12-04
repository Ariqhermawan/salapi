-- USDC migration PR-02 (optional, performance): confirmed donations per cause, newest first.
--
-- The cause Activity donor list (lib/server/causeV2Activity.ts) and the Home LIVE strip
-- (lib/server/causeV2Ticker.ts) read cause_campaign_v2_operations with
--   contract_id = ? and campaign_id = ? and action = 'donate' and status = 'confirmed'
--   order by confirmed_at desc limit N
-- for every cause on the XLM deployment and, after the switch, the USDC deployment too (same table, keyed by
-- contract_id). This partial index serves exactly that read.
--
-- Additive only: one new index, no row is read, changed or removed, and no query changes. A plain
-- (non-concurrent) build blocks writes to the table while it runs; at Testnet volumes that is brief, and
-- create index concurrently cannot run inside the migration transaction.
--
-- Rollback (down). Safe at any time, because nothing depends on the index for correctness:
--   drop index if exists public.cause_campaign_v2_operations_confirmed_donate_idx;

begin;

create index if not exists cause_campaign_v2_operations_confirmed_donate_idx
  on public.cause_campaign_v2_operations (contract_id, campaign_id, confirmed_at desc)
  where action = 'donate' and status = 'confirmed';

commit;
