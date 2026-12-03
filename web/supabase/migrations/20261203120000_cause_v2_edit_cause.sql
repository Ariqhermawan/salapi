-- Cause v2 "Edit cause" and "Edit goal" (edit_metadata, update_goal) reuse the same
-- Prepare -> Confirm -> Reconcile path as the Cause v2 settings. Both tables constrain
-- their action column to a fixed list, so the list is widened before the code that
-- writes the new values is deployed. Additive only: no row is read, changed or
-- removed, and every value already stored stays valid.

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
    'cause_v2_edit_metadata', 'cause_v2_update_goal'
  ));

alter table public.cause_campaign_v2_operations
  drop constraint if exists cause_campaign_v2_operations_action_check;
alter table public.cause_campaign_v2_operations
  add constraint cause_campaign_v2_operations_action_check check (action in (
    'donate', 'submit_proof', 'rate', 'release', 'refund',
    'set_paused', 'set_unlisted', 'end',
    'edit_metadata', 'update_goal'
  ));

commit;
