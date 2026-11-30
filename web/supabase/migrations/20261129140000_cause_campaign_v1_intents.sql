begin;

do $$
declare
  unexpected_actions text[];
begin
  select array_agg(distinct action order by action) into unexpected_actions
  from public.wallet_confirmation_intents
  where action not in (
    'username_send', 'wallet_withdrawal',
    'campaign_create', 'campaign_donate', 'campaign_submit_proof', 'campaign_approve',
    'campaign_release', 'campaign_refund', 'campaign_close_empty',
    'recurring_campaign_create', 'recurring_campaign_donate', 'recurring_campaign_submit_proof',
    'recurring_campaign_approve', 'recurring_campaign_release', 'recurring_campaign_refund',
    'recurring_campaign_close_empty',
    'cause_v1_create', 'cause_v1_donate', 'cause_v1_submit_proof', 'cause_v1_rate',
    'cause_v1_release', 'cause_v1_refund', 'cause_v1_close_empty', 'cause_v1_edit_metadata',
    'cause_v1_update_goal', 'cause_v1_set_paused', 'cause_v1_set_unlisted', 'cause_v1_end'
  );
  if unexpected_actions is not null then
    raise exception 'wallet_confirmation_intents contains unreviewed actions: %', unexpected_actions;
  end if;
end $$;

alter table public.wallet_confirmation_intents
  drop constraint if exists wallet_confirmation_intents_action_check;

alter table public.wallet_confirmation_intents
  add constraint wallet_confirmation_intents_action_check check (action in (
    'username_send',
    'wallet_withdrawal',
    'campaign_create',
    'campaign_donate',
    'campaign_submit_proof',
    'campaign_approve',
    'campaign_release',
    'campaign_refund',
    'campaign_close_empty',
    'recurring_campaign_create',
    'recurring_campaign_donate',
    'recurring_campaign_submit_proof',
    'recurring_campaign_approve',
    'recurring_campaign_release',
    'recurring_campaign_refund',
    'recurring_campaign_close_empty',
    'cause_v1_create',
    'cause_v1_donate',
    'cause_v1_submit_proof',
    'cause_v1_rate',
    'cause_v1_release',
    'cause_v1_refund',
    'cause_v1_close_empty',
    'cause_v1_edit_metadata',
    'cause_v1_update_goal',
    'cause_v1_set_paused',
    'cause_v1_set_unlisted',
    'cause_v1_end'
  ));

commit;
