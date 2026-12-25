# Sprint 2 Week 4 · D4 transaction receipts

D4 adds server-side receipts to two paths. The first is the Production @username Send (XLM and USDC, including organizer tips through the tip router). The second is the Sprint 2 settlement pilot. Each receipt is recorded before submission and its hash is never replaced. A receipt becomes confirmed only when the confirmed Testnet result matches the reviewed envelope and its integer amounts. It becomes expired only when the envelope can no longer be included. Every change is written to an append-only audit trail.

Donations, withdrawals, releases, fee claims and refunds of causes are in the same report since 25 Dec 2026. They already had their own saved payment with a hash, written before submission. A scheduled check compares each settled one with Stellar afterwards: contract, caller, arguments and every token movement. It keeps the result in `cause_receipt_checks` and never changes the payment itself, so these rows have no entries in the audit trail above. On 25 Dec 2026 all 475 saved cause payments matched.

As in Week 3, the asset is Circle USDC on Stellar Testnet, not the native XLM named in the SOW. Network fees are paid in XLM. Send keeps both assets. The live reruns use USDC.

## What each acceptance item maps to

| Item | Implementation | Local proof |
|---|---|---|
| A1 Persist once | `wallet_send_receipts` keyed by the reviewed intent, with a unique hash. The receipt is written before submission, and Send stops if it cannot be written. Moves are conditional on the status that was read. Send restores the newest unresolved receipt from the server after a refresh, sign-out or another device. | `transaction-receipts-server.test.mts` (duplicate record, concurrent reconcile, repeat check). `server-action-safety.test.mts` (one submission per Confirm, receipt before submit, restore from server). Postgres 17 checks below. |
| A2 Verify the hash | `lib/transaction-receipt.ts` re-derives the Testnet hash from the saved envelope. It checks the fee bump, actor, contract and method, success, and exact credits and debits per token from the SAC transfer events. Any unexpected transfer from the actor is rejected. | `transaction-receipt.test.mts` and `transaction-receipts-server.test.mts`, both against two real Protocol 30 Testnet results frozen in `transaction-receipts-testnet.golden.json` (one plain, one fee-bumped) |
| A3 Unknown outcomes | An unreachable RPC, a not-found result inside the time bounds, or a mismatched result stays `pending` with its reason in the audit trail. `expired` requires NOT_FOUND, a latest ledger that closed after the envelope's `maxTime`, and an RPC history that still reaches back to before the envelope existed. RPC forgets a transaction after about seven days, and a receipt older than that stays `pending`. Reconcile runs after Confirm (`after()`), on Check, and every 10 minutes (`/api/cron/transaction-receipts`). It never signs or resubmits. | `transaction-receipts-server.test.mts` (A3 cases). `server-action-safety.test.mts` (expired clears the lock, unknown keeps it). |
| A4 Restricted access | `/api/receipts/export` returns the signed-in owner's own wallet only. `/api/admin/receipts/export` and `/summary` are admin-only (admin host plus `SALAPI_ADMIN_USER_IDS`). CSV cells are quoted, and cells starting with `= + - @ tab CR` get a leading apostrophe. The label (`team` or `participant`), network and environment come from the server. The summary counts wallets and accounts and says they are not distinct people. Fees are three columns: `max_fee_stroops` (the reviewed ceiling), `fee_charged_stroops` and `fee_payer` (what the chain charged, and to whom: a fee-bump sponsor when Salapi paid the network fee). Campaign fees are `platform_fee_units` and `organizer_fee_units`. `campaign_fee_status` says whether they were charged or only agreed for a later release, and the summary keeps the two totals apart. `stellar_check` holds the result of the comparison. | `receipt-export.test.mts`, `cause-receipts.test.mts` |
| A5 Evidence index | This page, [the machine index](evidence/sprint-2-week-4-d4-index.json), [the self-review of D1 to D4](sprint-2-self-review.md), [the test outputs and live reads](evidence/sprint-2-week-4-raw/README.md) and [the raw Testnet data of both Sends](https://github.com/Ariqhermawan/salapi/blob/cfa3b4fdf5817b9c2faf4f0dc38f1e66c2242d0a/docs/instawards/evidence/sprint-2-week-4-d4-testnet.json) | — |
| A6 Equal timestamps and destination IDs, live reruns | Transfer events get IDs from hash, operation and index, so two identical transfers in one ledger stay distinct. Pilot releases and refunds fix their expected credits at review time (`request.expect`). | `transaction-receipt.test.mts` (identical events), `sprint2-settlement.test.mts` (three-way release and refund expectations). **Live reruns: 3 of 5 done** (see below). |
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
2. Apply `20261217130000_transaction_receipts.sql` to Production Supabase. Done on 17 Dec 2026 (UTC), on its own: `20261209123000_sprint2_settlement_receipts.sql` was not in Production then. Check that `supabase_migrations.schema_migrations` has version `20261217130000`, that both tables exist with RLS, and that `service_role` holds only the listed grants.
3. Receipts start on the next Send. The cron needs `CRON_SECRET`, which is already set for the other crons.
4. For the pilot: `20261209123000_sprint2_settlement_receipts.sql`, then `20261225181000_sprint2_settlement_expired.sql`. The second file is required: `20261217130000` ran before the pilot table existed, so without it that table refuses `expired`. Both were applied to Production on 25 Dec 2026.
5. For the cause receipts: `20261225180000_cause_receipt_checks.sql`, also applied on 25 Dec 2026. Until it exists the scheduled check does nothing and these rows say `not_checked`.

## Live reruns

These need signed-in hosted accounts and the applied migration. Record each one with protocol version, hash, ledger and per-recipient USDC deltas.

### Done: USDC Send from account A to @B (Production, 17 Dec 2026)

The first receipt after the migration. The owner made the Send in the app; the receipt was read back through the owner's own `/api/receipts/export` and matched against Horizon Testnet.

| Field | Receipt | Stellar Testnet |
|---|---|---|
| Status | `confirmed` | `successful: true` |
| Hash | `7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04` | same (fee bump) |
| Inner hash | `01d7fbfdc23ed073fe2045b3bc0f2e715c667dd8953798181c006ef3514d6bde` | same |
| Ledger | 6301708 | 6301708, closed 18:29:54 UTC |
| Transfer | 1.0000000 USDC (`10000000`), `GALOF…5K7` → `GBNLH…7SAT` | one USDC `transfer`: A −1.0000000, B +1.0000000 |
| Fee | reviewed ceiling 12168 stroops | 7372 stroops charged to the sponsor `GB7IAQ…RJDU`, not to A |
| Timing | recorded 18:29:49 UTC before submission, confirmed 18:29:56 UTC | — |

The export then still labelled the reviewed ceiling `fee_stroops`, which read as the fee A paid. It now has the three fee columns above. This receipt was saved before the payer was recorded, so its `fee_payer` stays blank rather than guessed; the payer above comes from Horizon.

Explorer: https://stellar.expert/explorer/testnet/tx/7edd94d1e7ef2e3c317b1113b134585cf8a3e42f1324bae5e9b2723a16d46d04

### Done: the return USDC Send from account B to @A (Production, 25 Dec 2026)

| Field | Receipt | Stellar Testnet |
|---|---|---|
| Status | `confirmed` | RPC `SUCCESS`, Horizon `successful: true` |
| Hash | `afb9931a23734352d5ee16ef6f1d1f992b21989e274ab4812c8002db2057d26d` | same (fee bump) |
| Inner hash | `bcfade074d1ed004360cf257449f2009a4b9399ed5ffd00a3201b98c8e2713b4` | same |
| Ledger | 6433663 | 6433663, protocol 30, closed 09:46:14 UTC |
| Transfer | 1.0000000 USDC (`10000000`), `GBNLH…7SAT` → `GALOF…5K7` | one USDC `transfer` with the same amount and parties |
| B's USDC | — | 115.6099998 → 114.6099998 (−1.0000000) |
| A's USDC | — | 89.0000000 → 90.0000000 (+1.0000000) |
| Fee | reviewed ceiling 12168, charged 7372 stroops, payer `GB7IAQ…RJDU` | 7372 stroops charged to the same sponsor. B's XLM did not change. |
| Timing | recorded 09:46:13 UTC, confirmed 09:46:15 UTC | — |

This receipt names its fee payer, which the first one could not.

Explorer: https://stellar.expert/explorer/testnet/tx/afb9931a23734352d5ee16ef6f1d1f992b21989e274ab4812c8002db2057d26d

### Audit trail of both Sends

Read in the Production database on 25 Dec 2026. Each Send has exactly these three rows, in this order.

| Step | A to B, 17 Dec (UTC) | B to A, 25 Dec (UTC) |
|---|---|---|
| `submitting`, before the transaction was sent | 18:29:49 | 09:46:13 |
| `pending`, the network took it | 18:29:55 | 09:46:15 |
| `confirmed`, the result matched the review | 18:29:56, RPC `SUCCESS`, ledger 6301708 | 09:46:15, RPC `SUCCESS`, ledger 6433663 |

On 25 Dec 2026 at 09:50 UTC, Production held 13 receipts: 11 USDC transfers and 2 USDC tips. All 13 were `confirmed`, with 13 audit rows for each of the three steps, so none was recorded or counted twice.

### Done: Confirm, then Cancel on a second review (Production, 25 Dec 2026)

The Confirm is the 17 Dec Send above. For the Cancel, account A opened a new review of 1 USDC to @B in the app and closed it without pressing Send.

| Check | Before | After |
|---|---|---|
| Receipts in A's own export | 1 | 1, the same receipt |
| A's USDC | 89.0000000 | 89.0000000 |
| B's USDC | 115.6099998 | 115.6099998 |
| A's sequence number | 26289464754044935 | 26289464754044935 |
| A's last modified ledger | 6301708 | 6301708 |

The accounts were read again after the two-minute life of the review and had not changed. In the Production database, this review was opened at 09:33:16 UTC, is marked as ended without a payment, and has no receipt.

A second account did the same check a few minutes earlier. It opened the review of a 1.00 USDC Send at 09:30:35 UTC and closed it. That review is also marked as ended without a payment and has no receipt. Horizon shows no transaction from that account while the review was open or in the 20 minutes after it.

### Settings and builds (25 Dec 2026)

| Item | Value |
|---|---|
| Commit in Production | `d471477b2271ee24e06a362ee190d07b2ef17a21`, version v4.2.244 ([version.json](https://salapi.app/version.json)) |
| Vercel deployment | Production, `dpl_BqS9PGYBYrYTgUiJAZShjyMYMCPP`, GitHub deployment `8836855408`, `success` |
| CI | [run 51728256558](https://github.com/Ariqhermawan/salapi/actions/runs/51728256558), all seven jobs passed |
| E2E on salapi.app | [run 51728394701](https://github.com/Ariqhermawan/salapi/actions/runs/51728394701), passed |
| Testnet | protocol 30, RPC 30.0.1. The recorded transactions closed in protocol 30 ledgers. |
| Stellar SDK | 17.3.0 |
| USDC token contract | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Username registry | `CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3`, WASM SHA-256 `c1a40a401219298918975bf17995cd3355409fe1967445be6ec072681ff83144` |
| Pilot contract | `CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB`, [deployed](https://stellar.expert/explorer/testnet/tx/848437275d2c4cc75ccdaee9ddbacf445791903f07aada008dd0c84afbc710a4) on 25 Dec 2026 in ledger 6433646 |
| Pilot WASM | built by CI run 51728256558 from `contracts/sprint2-campaign`, SHA-256 `e2079050596b813d611cbb6d10cd74fa8c02442be00aa630c8df04aba940ba6f`. The WASM read back from the contract has the same checksum. |

The approved pilot settings, [read back from the contract](evidence/sprint-2-week-4-raw/live-reads.txt). It has no function to change them.

| Setting | Value |
|---|---|
| Asset | Circle USDC, `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Salapi's treasury | `GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F` |
| Salapi's fee | 200 bps (2%) |
| Combined cap | 700 bps (7%), so an organizer can set 0% to 5%. The SOW proposed 0% to 10%. |
| Approval | two of three approvers, on the same proof |

### Supplementary: a USDC release on the Production Cause contract

This is not the Sprint 2 pilot and does not count as its run. It shows a USDC campaign paying out on Testnet under protocol 30, with every unit accounted for. The contract is Cause v3 `CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55`, cause 1, on 20 Dec 2026.

| Paid to | USDC | Transaction |
|---|---|---|
| Beneficiary | 50.2200000 | [`3b5f8b54…0546`](https://stellar.expert/explorer/testnet/tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546), ledger 6344846 |
| Salapi fee | 0.5400000 | same transaction |
| Disaster Vault fee | 0.5400000 | same transaction |
| Organizer fee, claimed separately | 2.7000000 | [`37cd650f…52ba`](https://stellar.expert/explorer/testnet/tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba), ledger 6344859 |
| Total | 54.0000000 | equals the gross donations |

It differs from the pilot in two ways: the organizer claims the fee in a second transaction, and the approval is not the pilot's 2-of-3 review.

### Pending: pilot release to three recipients

Not run yet. <!-- FILL: pilot-three-way-release. Values come from `capture.mjs` in evidence/sprint-2-week-4-raw. --> The contract rounds each fee down and pays the rest to the beneficiary.

| Step | Transaction | Ledger, protocol |
|---|---|---|
| Create, with the organizer's share | pending | pending |
| Donate | pending | pending |
| Submit the proof | pending | pending |
| First approval | pending | pending |
| Second approval, another account | pending | pending |
| **Release** | pending | pending |

| USDC at the release | Before | After | Change | Expected change |
|---|---|---|---|---|
| Beneficiary | pending | pending | pending | total minus both fees |
| Organizer | pending | pending | pending | total × organizer share, rounded down |
| Salapi's treasury | pending | pending | pending | total × 2%, rounded down |
| Campaign escrow | pending | pending | pending | minus the total, to 0 |

Campaign ID: pending. App version: pending. Receipts and audit trail: pending.

### Pending: pilot refund

Not run yet. <!-- FILL: pilot-eligible-refund. Values come from `capture.mjs` in evidence/sprint-2-week-4-raw. --> The review deadline passes without two approvals, then each donor claims the full recorded donation.

| Step | Transaction | Ledger, protocol |
|---|---|---|
| Create | pending | pending |
| Donation of donor 1 | pending | pending |
| Donation of donor 2 | pending | pending |
| **Refund to donor 1** | pending | pending |
| **Refund to donor 2** | pending | pending |

| USDC at the refunds | Before | After | Change | Expected change |
|---|---|---|---|---|
| Donor 1 | pending | pending | pending | the full donation |
| Donor 2 | pending | pending | pending | the full donation |
| Organizer | pending | pending | pending | 0 |
| Salapi's treasury | pending | pending | pending | 0 |
| Campaign escrow | pending | pending | pending | minus both donations, to 0 |

Campaign ID and final state: pending. A second claim is refused: pending. App version: pending. Receipts and audit trail: pending.

### Also pending

The recorded demo. <!-- FILL: demo --> Link: pending. Suggested order: open Send, review 1 USDC, cancel it, review again and confirm, open the receipt, then compare its hash on Stellar Expert. The pilot release and refund follow once they exist.

Exclude secrets, tokens, session data and any mapping from wallets or accounts to real identities.
