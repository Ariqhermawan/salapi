# Sprint 2 Week 4 · D4 transaction receipts

D4 adds server-side receipts to two paths. The first is the Production @username Send (XLM and USDC, including organizer tips through the tip router). The second is the Sprint 2 settlement pilot. Each receipt is recorded before submission and its hash is never replaced. A receipt becomes confirmed only when the confirmed Testnet result matches the reviewed envelope and its integer amounts. It becomes expired only when the envelope can no longer be included. Every change is written to an append-only audit trail.

Donations, withdrawals, releases, fee claims and refunds of causes are in the same report since 25 Dec 2026. They already had their own saved payment with a hash, written before submission. A scheduled check compares each settled one with Stellar afterwards: contract, caller, arguments and every token movement. It keeps the result in `cause_receipt_checks` and never changes the payment itself, so these rows have no entries in the audit trail above. On 25 Dec 2026 all 475 saved cause payments matched.

As in Week 3, the asset is Circle USDC on Stellar Testnet, not the native XLM named in the SOW. Network fees are paid in XLM. Send keeps both assets. The live reruns use USDC.

## What each acceptance item maps to

| Item | Implementation | Local proof |
|---|---|---|
| A1 Persist once | `wallet_send_receipts` keyed by the reviewed intent, with a unique hash. The receipt is written before submission, and Send stops if it cannot be written. Moves are conditional on the status that was read. Send restores the newest unresolved receipt from the server after a refresh, sign-out or another device. | `transaction-receipts-server.test.mts` (duplicate record, concurrent reconcile, repeat check). `server-action-safety.test.mts` (one submission per Confirm, receipt before submit, restore from server). Postgres 17 checks below. |
| A2 Verify the hash | `lib/transaction-receipt.ts` re-derives the Testnet hash from the saved envelope. It checks the fee bump, actor, contract and method, success, and exact credits and debits per token from the SAC transfer events. Any unexpected transfer from the actor is rejected. | `transaction-receipt.test.mts` and `transaction-receipts-server.test.mts`, both against two real Protocol 30 Testnet results frozen in `transaction-receipts-testnet.golden.json` (one plain, one fee-bumped) |
| A3 Unknown outcomes | An unreachable RPC, a not-found result inside the time bounds, or a mismatched result stays `pending` with its reason in the audit trail. `expired` requires NOT_FOUND, a latest ledger that closed after the envelope's `maxTime`, and an RPC history that still reaches back to before the envelope existed. RPC forgets a transaction after about seven days. A receipt older than that is settled from Horizon by the same checks, and stays `pending` only while Horizon cannot answer for it. Reconcile runs after Confirm (`after()`), on Check, and every 10 minutes (`/api/cron/transaction-receipts`). It never signs or resubmits. | `transaction-receipts-server.test.mts` (A3 cases). `server-action-safety.test.mts` (expired clears the lock, unknown keeps it). |
| A4 Restricted access | `/api/receipts/export` returns the signed-in owner's own wallet only. `/api/admin/receipts/export` and `/summary` are admin-only (admin host plus `SALAPI_ADMIN_USER_IDS`). CSV cells are quoted, and cells starting with `= + - @ tab CR` get a leading apostrophe. The label (`team` or `participant`), network and environment come from the server. The summary counts wallets and accounts and says they are not distinct people. Fees are three columns: `max_fee_stroops` (the reviewed ceiling), `fee_charged_stroops` and `fee_payer` (what the chain charged, and to whom: a fee-bump sponsor when Salapi paid the network fee). Campaign fees are `platform_fee_units` and `organizer_fee_units`. `campaign_fee_status` says whether they were charged or only agreed for a later release, and the summary keeps the two totals apart. `stellar_check` holds the result of the comparison. | `receipt-export.test.mts`, `cause-receipts.test.mts` |
| A5 Evidence index | This page, [the machine index](evidence/sprint-2-week-4-d4-index.json), [the self-review of D1 to D4](sprint-2-self-review.md), [the test outputs and live reads](evidence/sprint-2-week-4-raw/README.md) and [the raw Testnet data of both Sends](evidence/sprint-2-week-4-d4-testnet.json) | — |
| A6 Equal timestamps and destination IDs, live reruns | Transfer events get IDs from hash, operation and index, so two identical transfers in one ledger stay distinct. Pilot releases and refunds fix their expected credits at review time (`request.expect`). | `transaction-receipt.test.mts` (identical events), `sprint2-settlement.test.mts` (three-way release and refund expectations). **Live reruns: 5 of 5 done** (see below). |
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

### Done: receipts after signing out and in again (Production, 25 Dec 2026)

Both accounts belong to the team. Sign-in times come from the Production database.

| Check | Account A | Donor 2 of the pilot refund |
|---|---|---|
| Made before signing out | the Send of 17 Dec, 18:29:49 UTC | a donation of 22 Dec, 22:30:48 UTC, and 14 older ones |
| Signed in again | 18 Dec, 06:41:43 UTC | 25 Dec, 09:50:36 UTC |
| Its own export, read on 25 Dec | lists that Send, `confirmed` | lists all of them, each hash once, with the results Stellar has |

The sign-ins used on 17 and 22 Dec are no longer in the records. Signing out removes them, so both accounts had signed out in between.

### Done: account A registers a name, account B pays it (Testnet, 7 and 25 Dec 2026)

| Field | Value |
|---|---|
| Registration | [`17c8a52f…a8b1`](https://stellar.expert/explorer/testnet/tx/17c8a52f48b11281f43fc6c82ba4c2b2a6cc9e82ad3f1c8f7c9d39ebc0cba8b1), successful |
| Ledger | 6120998, protocol 30, closed 2026-12-07 07:30:39 UTC |
| Contract and function | username registry `CDDINU…M4G3`, `register` |
| Signed by | account A's own wallet, and no other |
| Public lookup, 25 Dec | the name in that transaction resolves to account A, `GALOF…5K7` |
| Another account uses it, 25 Dec | the return Send above: account B sent to the name, and account A received it |

The [live reads](evidence/sprint-2-week-4-raw/live-reads.txt) check the first five rows against Stellar and salapi.app. A transaction does not say which site sent it, so the record shows the registration on Testnet, not the screen it was made on.

### Settings and builds (25 Dec 2026)

Several versions were in Production that day. These are the two on which the live runs were done.

| Item | Return Send and cancelled reviews | Both pilot runs |
|---|---|---|
| Version | v4.2.244 | v4.2.246 |
| Commit in Production | `d471477b2271ee24e06a362ee190d07b2ef17a21` | `c346ed03949da0ab669bad05a489fcb7ac69d9fd` |
| Vercel deployment | `dpl_BqS9PGYBYrYTgUiJAZShjyMYMCPP`, GitHub deployment `8836855408`, `success` | `dpl_FMrYbgWmmq7h2G4MBN9i3mbAHEUj`, GitHub deployment `8842146770`, `success` |
| CI, all seven jobs passed | [run 51728256558](https://github.com/Ariqhermawan/salapi/actions/runs/51728256558) | [run 51775493901](https://github.com/Ariqhermawan/salapi/actions/runs/51775493901) |
| E2E on salapi.app, passed | [run 51728394701](https://github.com/Ariqhermawan/salapi/actions/runs/51728394701) | [run 51775615201](https://github.com/Ariqhermawan/salapi/actions/runs/51775615201) |

These did not change between the two.

| Item | Value |
|---|---|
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

### Done: pilot release to three recipients (Production, 25 Dec 2026)

Campaign 1 on the pilot contract, opened and run on `salapi.app/sprint-2/settlement`, app version v4.2.246. The organizer's share is 5% and Salapi's fee 2%. Two of three approvers approved the same proof from two separate Salapi accounts. The released funds left the contract in one transaction.

| Step | Transaction | Ledger, protocol |
|---|---|---|
| Create, with the organizer's share | [`45fcbbcf…b267`](https://stellar.expert/explorer/testnet/tx/45fcbbcf4a59ac7ba88b65a2e3f1007a58b3f3b54669090922ca903b2775b267) | 6435907, protocol 30 |
| Donate 2.0000000 USDC | [`a0eb6e72…ef9c`](https://stellar.expert/explorer/testnet/tx/a0eb6e72ab31e1a5445edf2f995d0eeeeec595fec2039ba0f0422da22471ef9c) | 6436071, protocol 30 |
| Submit the proof | [`34e71609…9477`](https://stellar.expert/explorer/testnet/tx/34e716098efc2ef60927553545f987dfe51f7c8897810dedd37edb253b279477) | 6436933, protocol 30 |
| First approval | [`a9968fda…7658`](https://stellar.expert/explorer/testnet/tx/a9968fda599ebae4f9e06faf7f0aec84fd0dd6e601edb02f8186542aed327658) | 6436935, protocol 30 |
| Second approval, another account | [`49fa676e…ca16`](https://stellar.expert/explorer/testnet/tx/49fa676ee43e4831838365d206e3168dd9e75539d0fccdd74b479d082004ca16) | 6436943, protocol 30 |
| **Release** | [`f6e68ff8…c49f`](https://stellar.expert/explorer/testnet/tx/f6e68ff8a1863f13a51eb6a945df13b0921160979bb8920a42ceb9d8294ec49f) | 6436953, protocol 30 |

| USDC at the release | Before | After | Change | Expected change |
|---|---|---|---|---|
| Beneficiary | 90.0000000 | 91.8600000 | +1.8600000 | 2.0000000 minus both fees |
| Organizer | 85.2382794 | 85.3382794 | +0.1000000 | 2.0000000 × 5%, rounded down |
| Salapi's treasury | 0.0100000 | 0.0500000 | +0.0400000 | 2.0000000 × 2%, rounded down |
| Campaign's recorded escrow | 2.0000000 | 0.0000000 | -2.0000000 | minus the total, to 0 |
| Pilot contract, both campaigns | 3.0000000 | 1.0000000 | -2.0000000 | minus the total |

The release closed at 2026-12-25 14:20:24 UTC. All six receipts are `confirmed`. The [raw record](evidence/sprint-2-week-4-raw/pilot-release.json) holds each envelope, result, event and balance change. Its `created` event names the token, both rates, the cap, the treasury, the approvers and the beneficiary. The contract still held 1.0000000 USDC of the refund campaign below, which ran at the same time. The team ran every account in both runs, so the approvals show that the rule works, not an independent opinion on the proof. Salapi's sponsor account `GB7IAQ…RJDU` paid the network fees of all six transactions, 281,970 stroops of XLM. The first approver is also the organizer, and the second is also the donor.

### Done: pilot refund (Production, 25 Dec 2026)

Campaign 2, app version v4.2.246. The review deadline passed without a proof or an approval. Each donor then claimed the full donation from their own account. Donor 1 is also the campaign's organizer.

| Step | Transaction | Ledger, protocol |
|---|---|---|
| Create | [`71ac08e4…fb04`](https://stellar.expert/explorer/testnet/tx/71ac08e4ba90f53542ac4b9c50713cb603614fe50386390f7b8b71834d97fb04) | 6436077, protocol 30 |
| Donation of donor 1, 1.0000000 USDC | [`23831178…d7e5`](https://stellar.expert/explorer/testnet/tx/238311786c22f01d92bdc2f63c25c72a5a80ced9309e72eea29e175877c3d7e5) | 6436329, protocol 30 |
| Donation of donor 2, 1.0000000 USDC | [`4d42bfd1…a109`](https://stellar.expert/explorer/testnet/tx/4d42bfd1ddee52dc719a24114197210afecd1589b40d747147d505e06385a109) | 6436089, protocol 30 |
| **Refund to donor 1** | [`fd85f3b7…0675`](https://stellar.expert/explorer/testnet/tx/fd85f3b754ad498a59db1d042c11cb781f6cab8445c98ebd7508f44ffb650675) | 6436946, protocol 30 |
| **Refund to donor 2** | [`79f1adf6…6533`](https://stellar.expert/explorer/testnet/tx/79f1adf61a7b9823c077c2591797da6fa05577d79c6e1ba7ae84c724ec346533) | 6436956, protocol 30 |

| USDC at the refunds | Before | After | Change | Expected change |
|---|---|---|---|---|
| Donor 1 | 84.2382794 | 85.2382794 | +1.0000000 | the full donation |
| Donor 2 | 13.7500000 | 14.7500000 | +1.0000000 | the full donation |
| Organizer's share | none | none | 0.0000000 | 0 |
| Salapi's treasury | not touched | not touched | 0.0000000 | 0 |
| Campaign's recorded escrow, both refunds | 2.0000000 | 0.0000000 | -2.0000000 | minus both donations, to 0 |
| Pilot contract at the last refund | 1.0000000 | 0.0000000 | -1.0000000 | nothing is left in the contract |

No Salapi or organizer fee was taken. The sponsor account paid the network fees of all five transactions, 184,043 stroops of XLM. Donor 1 tried a second claim before donor 2 had claimed, and the app refused it with "Your wallet already claimed its refund." After the last refund the campaign's state is Closed. All five receipts are `confirmed`. Donor 1's first donation was refused before it was sent, because Salapi's fee sponsor could not be checked at that moment. That receipt is `failed`, no transaction reached Stellar, and the donation above is the second, separately reviewed one. The [raw record](evidence/sprint-2-week-4-raw/pilot-refund.json) holds each envelope, result, event and balance change.

### Recorded demo

The demo is public: [Salapi, the film](https://github.com/Ariqhermawan/salapi/releases/tag/sprint-2-film), 2 minutes 55 seconds, published on 26 December 2026. It plays on that page, with chapters, the transactions it shows and two downloads.

It shows Send on the live app: the review of a 1 USDC payment, the confirmation, the receipt, and the same hash on Stellar Expert. It also shows a gift with its fees and how a contract splits 50 USDC. The cancelled send and the pilot's release and refund are not in the film. Their records are above.

Exclude secrets, tokens, session data and any mapping from wallets or accounts to real identities.
