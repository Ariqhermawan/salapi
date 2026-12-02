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
    'cause_v2_release', 'cause_v2_refund'
  ));

commit;
