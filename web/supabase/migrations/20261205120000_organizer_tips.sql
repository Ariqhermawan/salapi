-- Organizer tips (owner request, 5 Dec 2026): "Tip" on an organizer profile sends Testnet XLM (or exact USDC for a
-- USDC preview owner) straight to the organizer's personal wallet through the username Send path, and the profile
-- shows a transparent public history of who tipped and how much. The transfer itself is on Stellar; this table is the
-- app's record of which confirmed transfers were tips and how each tipper chose to appear.
--
-- Additive only: one new table, its index and row level security, and one new index on the saved reviews
-- (wallet_confirmation_intents). No existing row is read, changed or removed, and no existing column or constraint changes.
--
-- organizer_tips: one row per confirmed tip transaction.
--   * Written by the server only (service role), after the reviewed transfer is confirmed on chain: inside Confirm
--     (app/actions.ts confirmUsernameSend), the read-only reconcile of a pending hash (app/organizer-tip-actions.ts), or
--     the server-side reconcile when either side's Activity lists the confirmed movement (lib/server/organizerTips.ts).
--     A row is idempotent by transaction_hash (insert ... on conflict do nothing), and its id is the reviewed
--     confirmation intent's id.
--   * Anonymity never depends on this row: the consumed confirmation intent keeps the reviewed tip context
--     ({ kind: "tip", organizerWallet, showUsername }) and transaction, and Activity reads it too. An Anonymous tip is
--     shown as Anonymous in Salapi; the Stellar transaction itself is public.
--   * Clients read and write nothing: every privilege is revoked from anon and authenticated, and a restrictive policy
--     refuses them even if a grant is added later. The public history is served by /api/public/organizer-tips/[wallet],
--     which returns no name, photo, wallet or hash for a tip whose tipper chose Anonymous (show_username = false).
--   * amount_units is the asset's seven-decimal integer amount as text (XLM stroops or Circle USDC units), so no
--     numeric rounding or JSON float ever touches it.
--   * tipper_owner_id is set null if the account is deleted: the on-chain tip stays in the organizer's history,
--     as Anonymous, because a name is shown only for a verified account that chose it.
--
-- wallet_confirmation_intents_tip_recipient_idx: the saved Send reviews by recipient, so the organizer's Activity can find
--   the tip reviews sent to their wallet without reading every review.
--
-- Rollback (down). Safe at any time: while the table cannot be read the Tip button, the tip flow and the history are
-- hidden, and Activity still names no Anonymous tipper (it reads the saved reviews).
--   drop index if exists public.wallet_confirmation_intents_tip_recipient_idx;
--   drop table if exists public.organizer_tips;

begin;

create table if not exists public.organizer_tips (
  id uuid primary key,
  organizer_wallet text not null check (organizer_wallet ~ '^G[A-Z2-7]{55}$'),
  tipper_owner_id uuid references auth.users (id) on delete set null,
  tipper_wallet text not null check (tipper_wallet ~ '^G[A-Z2-7]{55}$'),
  asset text not null check (asset in ('XLM', 'USDC')),
  amount_units text not null check (amount_units ~ '^[1-9][0-9]{0,38}$'),
  show_username boolean not null default false,
  transaction_hash text not null unique check (transaction_hash ~ '^[a-f0-9]{64}$'),
  confirmed_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (tipper_wallet <> organizer_wallet)
);
create index if not exists organizer_tips_organizer_idx on public.organizer_tips (organizer_wallet, confirmed_at desc, id desc);
create index if not exists wallet_confirmation_intents_tip_recipient_idx
  on public.wallet_confirmation_intents ((payload ->> 'recipient')) where action = 'username_send' and consumed_at is not null;

alter table public.organizer_tips enable row level security;
revoke all on public.organizer_tips from public, anon, authenticated, service_role;
grant select, insert on public.organizer_tips to service_role;
drop policy if exists "organizer_tips_no_client_access" on public.organizer_tips;
create policy "organizer_tips_no_client_access" on public.organizer_tips as restrictive
  for all to anon, authenticated using (false) with check (false);

commit;
