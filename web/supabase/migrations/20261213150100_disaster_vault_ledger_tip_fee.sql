-- Tip router (owner decision, 13 Dec 2026): the USDC Disaster Vault also receives 1% of every USDC tip, sent by the tip
-- router (CONTRACTS.tipRouterUsdc) in the tipper's own transaction. The vault ledger cron (app/api/cron/vault-ledger)
-- records those arrivals as kind 'tip_fee', checked on chain like a Cause fee (lib/server/disasterV4Activity.ts), and with
-- no transaction hash, so an Anonymous tip cannot be traced to its tipper from the vault.
--
-- Looser constraint only: the kind check allows one more value. No existing row is read, changed or removed, and every
-- existing row still passes. Apply it before the code that writes 'tip_fee' is deployed: until then the cron's insert
-- for the USDC vault would be refused as a whole.
--
-- Rollback (down). Only while no 'tip_fee' row exists (select count(*) from public.disaster_vault_ledger where kind = 'tip_fee').
--   alter table public.disaster_vault_ledger drop constraint if exists disaster_vault_ledger_kind_check;
--   alter table public.disaster_vault_ledger add constraint disaster_vault_ledger_kind_check check (kind in ('gift', 'cause_fee', 'payout', 'opening'));

begin;

alter table public.disaster_vault_ledger drop constraint if exists disaster_vault_ledger_kind_check;
alter table public.disaster_vault_ledger add constraint disaster_vault_ledger_kind_check check (kind in ('gift', 'cause_fee', 'tip_fee', 'payout', 'opening'));

commit;
