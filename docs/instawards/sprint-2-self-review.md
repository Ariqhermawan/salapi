# Sprint 2 self-review, D1 to D4

Reviewed on 25 Dec 2026 against commit `d471477b`, the version then in Production. The team reviewed its own work. This is not an independent audit.

| Status | Meaning |
|---|---|
| **Live** | Seen on salapi.app or on Stellar Testnet, with a link to the record |
| **Tested** | Shown by automated tests only. A test is never counted as a live result. |
| **Partly** | One part is done, another part is still open. The row says which. |
| **Pending** | Not done yet |

Test names are in the [archived outputs](evidence/sprint-2-week-4-raw/README.md). The same suites passed in [CI run 51728256558](https://github.com/Ariqhermawan/salapi/actions/runs/51728256558) on that commit.

## D1 · Confirming inside Salapi

Built in [PR 54](https://github.com/Ariqhermawan/salapi/pull/54).

| Criterion | Status | Proof |
|---|---|---|
| A1 A payment and a campaign action with sign-in and Confirm only | **Partly** | Payment: [both Sends in Production](sprint-2-week-4.md#live-reruns). Campaign action: create, donate, proof, two approvals and release ran [on Testnet from a local build on 26 Nov](week-1-d1-confirmation-evidence.md#testnet-acceptance). The hosted one comes with the pilot runs. |
| A2 Only the participant's own wallet signs | **Tested** | [`week1-d1.txt`](evidence/sprint-2-week-4-raw/week1-d1.txt): sign-in and wallet ownership, no fallback to a shared wallet. [`contracts.txt`](evidence/sprint-2-week-4-raw/contracts.txt): `creator_donor_refund_and_approver_require_real_authorization`. |
| A3 Changed, expired or replayed reviews are refused | **Tested** | [`week1-d1.txt`](evidence/sprint-2-week-4-raw/week1-d1.txt): the review binds owner, wallet, action, transaction and fee, and works once. Closing a review sends nothing: [two live checks](sprint-2-week-4.md#done-confirm-then-cancel-on-a-second-review-production-25-dec-2026). |
| A4 Named tests, hosted success and cancel, check for leaked secrets | **Partly** | The tests run on SDK 17.3.0, and the hosted success and cancel are recorded. Every commit passes the `secret-scan` job. Wallet keys are [encrypted on Salapi's server](../../README.md#who-holds-the-keys). A written check of browser bundles and logs is not archived yet. |

## D2 · Names and Sends

Built in [PR 138](https://github.com/Ariqhermawan/salapi/pull/138) and [PR 391](https://github.com/Ariqhermawan/salapi/pull/391). Live reads: [`live-reads.txt`](evidence/sprint-2-week-4-raw/live-reads.txt).

| Criterion | Status | Proof |
|---|---|---|
| A1 Register a name, another person resolves it | **Partly** | A registered name resolves live. Uniqueness, renames and old names are tested in [`contracts.txt`](evidence/sprint-2-week-4-raw/contracts.txt) (`username_registry`). A new registration in Production is not recorded here. |
| A2 Two hosted Sends, A to B and B to A | **Live** | [17 Dec and 25 Dec 2026](sprint-2-week-4.md#live-reruns), 1 USDC each, with hash, ledger and both balance changes |
| A3 A changed recipient, amount or name ends the review | **Tested** | [`week1-d1.txt`](evidence/sprint-2-week-4-raw/week1-d1.txt): Confirm checks the name again and sends only the saved transaction |
| A4 Bad amounts, own wallet, low balance, wrong network, expired session, cancel | **Tested** | [`money.txt`](evidence/sprint-2-week-4-raw/money.txt), [`transfer-recipient.txt`](evidence/sprint-2-week-4-raw/transfer-recipient.txt), [`week1-d1.txt`](evidence/sprint-2-week-4-raw/week1-d1.txt). Cancel is also live, see D1 A3. |
| A5 The amount and the network fee stay apart, no platform fee on a Send | **Live** | In both Sends 1.0000000 USDC left and 1.0000000 USDC arrived. The network fee was paid in XLM by Salapi's sponsor account. |
| A6 Discovery file and a lookup through the Stellar SDK | **Live** | The SDK finds the server from `stellar.toml` and resolves account A's name to the address the return Send paid |
| A7 Unknown, malformed and unsupported lookups | **Live** | 404 for an unknown name, 400 for a bad name, another domain or `type=id`. Old names after a rename are tested only. |
| A8 A lookup signs and creates nothing | **Tested** | [`week2-d2.txt`](evidence/sprint-2-week-4-raw/week2-d2.txt). The [lookup](../../web/lib/stellar-federation.ts) only simulates a read of the registry. |
| A9 Pinned SDK and Protocol 30 fixtures | **Tested** | SDK 17.3.0 in the committed lockfile. Real Protocol 30 results are frozen as [fixtures](../../web/scripts/transaction-receipts-testnet.golden.json), labelled as other people's transfers. |
| A10 Only G addresses can receive, W addresses are decoded in full | **Partly** | Decoding is tested in [`week2-d2.txt`](evidence/sprint-2-week-4-raw/week2-d2.txt), and a name without a valid G address is refused in [`transfer-recipient.txt`](evidence/sprint-2-week-4-raw/transfer-recipient.txt). The [address check](../../web/lib/campaign.ts) for campaign wallets takes G addresses only, but no named test tries an M or W address yet. |

## D3 · Fee settlement pilot

Built in [PR 316](https://github.com/Ariqhermawan/salapi/pull/316). The contract is [on Testnet](sprint-2-week-4.md#settings-and-builds-25-dec-2026) since 25 Dec 2026. No campaign has run through to a release or a refund yet.

| Criterion | Status | Proof |
|---|---|---|
| A1 Settings readable, split shown before Confirm | **Partly** | Token, treasury, 2% fee and 7% cap are [read from the contract](evidence/sprint-2-week-4-raw/live-reads.txt). The creation event and the split on the review screen come with the pilot run. |
| A2 One hosted release to three recipients | **Pending** | [To fill in](sprint-2-week-4.md#pending-pilot-release-to-three-recipients). Rounding, tiny amounts and a zero organizer share are tested: `exact_split_zero_dust_and_double_release_rejected`. |
| A3 Wrong rates, too few approvals, repeats and failed transfers | **Tested** | [`contracts.txt`](evidence/sprint-2-week-4-raw/contracts.txt), for example `failure_of_last_transfer_rolls_back_fees_and_terminal_state` |
| A4 One hosted full refund | **Pending** | [To fill in](sprint-2-week-4.md#pending-pilot-refund). Tested: `full_recorded_pull_refund_no_cut_and_double_refund_rejected`. |
| A5 New contract, settings, PR, tests and receipts | **Partly** | Everything except the release and refund receipts. The pilot is a separate contract, so older campaigns keep their terms and refunds. |
| A6 One second before, at and after each deadline | **Tested** | `thresholds_use_second_boundaries_even_when_two_ledgers_share_a_timestamp`, `release_refund_races_and_timely_quorum_after_deadline` |

## D4 · Receipts and evidence

Built in [PR 545](https://github.com/Ariqhermawan/salapi/pull/545), [PR 560](https://github.com/Ariqhermawan/salapi/pull/560), [PR 561](https://github.com/Ariqhermawan/salapi/pull/561) and [PR 751](https://github.com/Ariqhermawan/salapi/pull/751). Receipts for donations, withdrawals and refunds of causes joined the report on 25 Dec 2026.

| Criterion | Status | Proof |
|---|---|---|
| A1 Each action is recorded once and stays visible | **Partly** | Sends: 13 receipts in Production, all confirmed, each with one row per step ([audit trail](sprint-2-week-4.md#audit-trail-of-both-sends)). Repeated and concurrent requests are tested. Pilot campaign actions are pending. |
| A2 A hash counts only if it matches the review | **Live** | Both Sends match Testnet field by field. Unrelated, forged and changed results are refused in [`sprint2-receipts.txt`](evidence/sprint-2-week-4-raw/sprint2-receipts.txt). |
| A3 Timeouts and unknown results keep the hash | **Tested** | [`sprint2-receipts.txt`](evidence/sprint-2-week-4-raw/sprint2-receipts.txt) (A3 cases), [`week1-d1.txt`](evidence/sprint-2-week-4-raw/week1-d1.txt). A receipt older than Stellar's RPC history, about seven days, stays unresolved instead of being called expired. No receipt in Production has stayed unresolved, so there is no live example. |
| A4 Private receipts, safe CSV, labels set by the server | **Tested** | [`sprint2-receipts.txt`](evidence/sprint-2-week-4-raw/sprint2-receipts.txt). The summary counts wallets and accounts, never people, and keeps campaign fees that were charged apart from those only agreed. |
| A5 Evidence index | **Partly** | [Week 4 log](sprint-2-week-4.md), [index](evidence/sprint-2-week-4-d4-index.json) and [archive](evidence/sprint-2-week-4-raw/README.md) are in place. The pilot runs and the demo are missing. |
| A6 Same-second events stay apart, live runs on Protocol 30 | **Partly** | Both Sends closed in Protocol 30 ledgers. Identical events are [tested](evidence/sprint-2-week-4-raw/sprint2-receipts.txt). The live release and refund are pending. |
| A7 Tests and fixtures are labelled as such | **Done** | This page and the index keep local tests, fixtures and live runs apart, and mark open runs as pending |

## Where the work differs from the SOW

- **Asset.** The SOW names native XLM. The Sends, the pilot and the receipts here use Circle USDC on Testnet, [decided on 10 Dec 2026](sprint-2-week-3.md). Send still supports XLM.
- **Domain.** Names are served on `salapi.app`, not on a separate Testnet hostname. The discovery file names the Testnet network.
- **Organizer share.** The approved cap allows 0% to 5%, inside the 0% to 10% the SOW proposed.

## Not checked

- Payments of deleted accounts. Most of them are deleted with the account, so the report can hold less than the chain.
- The admin export and summary in Production. They are covered by tests only.
- XLM Sends in Production after 17 Dec 2026. All 13 receipts are USDC.
