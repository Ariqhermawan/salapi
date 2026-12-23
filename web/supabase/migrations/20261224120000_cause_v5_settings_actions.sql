-- Cause v5 settings (24 Dec 2026): the organizer pauses donations, hides the cause from lists, or ends it.
--
-- Each is reviewed and confirmed like every other change, so wallet_confirmation_intents takes one more action,
-- 'cause_v5_setting'. Its list is otherwise exactly 20261222110000's. The changes themselves are saved in
-- cause_campaign_v2_operations as 'set_paused', 'set_unlisted' and 'end', which that table already takes.
--
-- Before applying, compare the live definition (read-only) and stop if it holds any other value:
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'wallet_confirmation_intents_action_check';
-- A later migration that writes this list again must keep 'cause_v5_setting' (scripts/cause-v5-settings.test.mts checks).
--
-- Additive only: no existing row is changed or removed. Postgres checks the existing rows against the new list, so it stops
-- without changing anything if one holds another value. Until it is applied, a setting is refused at its review and
-- nothing is sent. Apply after 20261222110000, before the code that uses it is live.
--
-- Rollback (down). Only while no intent uses the new value; check first, read-only:
--   select count(*) from public.wallet_confirmation_intents where action = 'cause_v5_setting';        -- must be 0
-- then re-run the "alter table public.wallet_confirmation_intents" statements of 20261222110000_cause_v5_withdrawals.sql.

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
    'cause_v2_claim_fee',
    'cause_v5_create', 'cause_v5_donate', 'cause_v5_withdraw', 'cause_v5_proof', 'cause_v5_claim',
    'cause_v5_setting'
  ));

commit;
