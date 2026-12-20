-- K14 (20 Dec 2026): the organizer fee claim on the Cause v3 · USDC contract (route prefix v4, CAMC4N…).
--
-- On that contract a stage's organizer fee is no longer paid by release: the organizer claims it in its own
-- transaction (claim_fee) after the stage's cause funds are released. The claim takes the same
-- Prepare -> Confirm -> Reconcile path as release, so both action lists gain one value: the confirmation intent
-- 'cause_v2_claim_fee' and the recovery row 'claim_fee'. The lists are otherwise exactly 20261203120000's.
--
-- Additive only: no row is read, changed or removed, and every value already stored stays valid. Apply it before
-- the code that writes the new values is deployed. Before applying, compare the live definitions (read-only):
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--   where conname in ('wallet_confirmation_intents_action_check', 'cause_campaign_v2_operations_action_check');
-- Both must list exactly the values below minus the two new ones; anything else means a value was added outside
-- the tracked migrations, so stop and add it here first.
--
-- Rollback (down). Only while no row uses the new values; check first, read-only:
--   select count(*) from public.wallet_confirmation_intents where action = 'cause_v2_claim_fee';  -- must be 0
--   select count(*) from public.cause_campaign_v2_operations where action = 'claim_fee';        -- must be 0
-- then re-run 20261203120000_cause_v2_edit_cause.sql.

begin;

alter table public.wallet_confirmation_intents
  drop constraint if exists wallet_confirmation_intents_action_check;
alter table public.wallet_confirmation_intents
  add constraint wallet_confirmation_intents_action_check check (action in (
    'username_send', 'wallet_withdrawal', 'wallet_usdc_withdrawal',
    'campaign_create', 'campaign_donate', 'campaign_submit_proof', 'campaign_approve',
    'campaign_release', 'campaign_refund', 'campaign_close_empty',
    'recurring_campaign_create', 'recurring_campaign_donate', 'recurring_campaign_submit_proof',
    'recurring_campaign_approve', 'recurring_campaign_release', 'recurring_campaign_refund',
    'recurring_campaign_close_empty',
    'cause_v1_create', 'cause_v1_donate', 'cause_v1_submit_proof', 'cause_v1_rate',
    'cause_v1_release', 'cause_v1_refund', 'cause_v1_close_empty', 'cause_v1_edit_metadata',
    'cause_v1_update_goal', 'cause_v1_set_paused', 'cause_v1_set_unlisted', 'cause_v1_end',
    'cause_v2_create', 'cause_v2_donate', 'cause_v2_submit_proof', 'cause_v2_rate',
    'cause_v2_release', 'cause_v2_refund',
    'cause_v2_set_paused', 'cause_v2_set_unlisted', 'cause_v2_end',
    'cause_v2_edit_metadata', 'cause_v2_update_goal',
    'cause_v2_claim_fee'
  ));

alter table public.cause_campaign_v2_operations
  drop constraint if exists cause_campaign_v2_operations_action_check;
alter table public.cause_campaign_v2_operations
  add constraint cause_campaign_v2_operations_action_check check (action in (
    'donate', 'submit_proof', 'rate', 'release', 'refund',
    'set_paused', 'set_unlisted', 'end',
    'edit_metadata', 'update_goal',
    'claim_fee'
  ));

commit;
