# Sprint 2 Week 4 · D4 transaction receipts

D4 adds server-side receipts to two paths. The first is the Production @username Send (XLM and USDC, including organizer tips through the tip router). The second is the Sprint 2 settlement pilot. Each receipt is recorded before submission and its hash is never replaced. A receipt becomes confirmed only when the confirmed Testnet result matches the reviewed envelope and its integer amounts. It becomes expired only when the envelope can no longer be included. Every change is written to an append-only audit trail.

As in Week 3, the asset is Circle USDC on Stellar Testnet, not the native XLM named in the SOW. Network fees are paid in XLM. Send keeps both assets. The live reruns use USDC.

## What each acceptance item maps to

| Item | Implementation | Local proof |
|---|---|---|
| A1 Persist once | `wallet_send_receipts` keyed by the reviewed intent, with a unique hash. The receipt is written before submission, and Send stops if it cannot be written. Moves are conditional on the status that was read. Send restores the newest unresolved receipt from the server after a refresh, sign-out or another device. | `transaction-receipts-server.test.mts` (duplicate record, concurrent reconcile, repeat check). `server-action-safety.test.mts` (one submission per Confirm, receipt before submit, restore from server). Postgres 17 checks below. |
| A2 Verify the hash | `lib/transaction-receipt.ts` re-derives the Testnet hash from the saved envelope. It checks the fee bump, actor, contract and method, success, and exact credits and debits per token from the SAC transfer events. Any unexpected transfer from the actor is rejected. | `transaction-receipt.test.mts` and `transaction-receipts-server.test.mts`, both against two real Protocol 30 Testnet results frozen in `transaction-receipts-testnet.golden.json` (one plain, one fee-bumped) |
| A3 Unknown outcomes | An unreachable RPC, a not-found result inside the time bounds, or a mismatched result stays `pending` with its reason in the audit trail. `expired` requires NOT_FOUND and a latest ledger that closed after the envelope's `maxTime`. Reconcile runs after Confirm (`after()`), on Check, and every 10 minutes (`/api/cron/transaction-receipts`). It never signs or resubmits. | `transaction-receipts-server.test.mts` (A3 cases). `server-action-safety.test.mts` (expired clears the lock, unknown keeps it). |
| A4 Restricted access | `/api/receipts/export` returns the signed-in owner's own wallet only. `/api/admin/receipts/export` and `/summary` are admin-only (admin host plus `SALAPI_ADMIN_USER_IDS`). CSV cells are quoted, and cells starting with `= + - @ tab CR` get a leading apostrophe. The label (`team` or `participant`), network and environment come from the server. The summary counts wallets and accounts and says they are not distinct people. | `receipt-export.test.mts` |
| A5 Evidence index | This page and `evidence/sprint-2-week-4-d4-index.json` | — |
| A6 Equal timestamps and destination IDs, live reruns | Transfer events get IDs from hash, operation and index, so two identical transfers in one ledger stay distinct. Pilot releases and refunds fix their expected credits at review time (`request.expect`). | `transaction-receipt.test.mts` (identical events), `sprint2-settlement.test.mts` (three-way release and refund expectations). **Live reruns: pending** (see below). |
| A7 Labels | The fixtures above are public third-party Testnet transfers, labelled as such and not as Salapi results. Local tests are local. | — |

The migration `20261217130000_transaction_receipts.sql` is additive. It was applied twice to a local Postgres 17, once without and once with the pilot table. The following behaved as expected:

- A duplicate intent or hash was rejected.
- `inner_hash` equal to the hash was rejected.
- Confirmed without a receipt was rejected.
- Two unresolved receipts on one wallet were allowed.
- `service_role` could not delete receipts.
- Audit events could be inserted but not updated or deleted.
- `anon` and `authenticated` had no access.

## Deploy order

1. Merge. Until the migration is applied, Send keeps its pre-D4 behavior: the unknown outcome is kept by hash in the browser. Missing receipt tables are detected (`42P01` and `PGRST205`). Any other database error stops the Send before submission.
2. Apply `20261217130000_transaction_receipts.sql` to Production Supabase. Check that `supabase_migrations.schema_migrations` has version `20261217130000`, that both tables exist with RLS, and that `service_role` holds only the listed grants.
3. Receipts start on the next Send. The cron needs `CRON_SECRET`, which is already set for the other crons.

## Live reruns (pending)

These need signed-in hosted accounts and the applied migration. Record each one with protocol version, hash, ledger and per-recipient USDC deltas:

1. A USDC Send from account A to @B, then from B to @A. For each, the confirmed receipt, the audit trail and both balance deltas.
2. In-app Confirm, then Cancel on a second review. The cancelled review leaves no receipt and moves nothing.
3. A pilot three-way release (beneficiary, organizer and treasury deltas summing to the escrow) and one eligible refund.
4. Settings and builds: contract IDs, WASM checksum, Vercel deployment, CI run, then the demo, self-review and raw archive.

Exclude secrets, tokens, session data and any mapping from wallets or accounts to real identities.
