-- Tip router (owner decision, 13 Dec 2026): a USDC tip now goes through the tip router contract (CONTRACTS.tipRouterUsdc,
-- contracts/tip-router), which pays 1% to the Disaster Vault, 1% to Salapi's fee wallet and the rest to the organizer in
-- one transaction. organizer_tips keeps amount_units as what the tipper gave; organizer_units is what reached the
-- organizer, so the public history can say "Organizer received" and Activity can match the organizer's own movement.
--
-- Additive only: one new nullable column and its check. No existing row is read, changed or removed: every tip before the
-- router went whole, so its organizer_units stays null, which reads as 100% to the organizer. Grants and row level
-- security are unchanged (service role select and insert only).
--
-- Rollback (down). Safe at any time after the app stops writing the column (the Tip flow is hidden while the column
-- cannot be read: lib/server/organizerTips.ts organizerTipsReady).
--   alter table public.organizer_tips drop constraint if exists organizer_tips_organizer_units_check;
--   alter table public.organizer_tips drop column if exists organizer_units;

begin;

alter table public.organizer_tips add column if not exists organizer_units text;
alter table public.organizer_tips add constraint organizer_tips_organizer_units_check check (organizer_units is null or (asset = 'USDC' and organizer_units ~ '^[1-9][0-9]{0,38}$' and organizer_units::numeric < amount_units::numeric));

commit;
