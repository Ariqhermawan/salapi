# Cause v5: the money rules

Every rule the money of a Cause v5 cause follows, and the test that tries to break it. Two places keep them: the contract
(`contracts/cause-campaign-v5`, immutable once deployed) and the server, which signs, saves and looks up each payment.

The random tests use fixed seeds, so a failing run replays exactly. No new dependency.

- **R**: `contracts/cause-campaign-v5/src/test.rs`, run with `cargo test -p cause-campaign-v5`
- **S**: `web/scripts/cause-v5-rules.test.mts`, run with `npm run test:usdc`. The network lands payments late or unseen, the
  RPC forgets them after a week, the RPC, Horizon and the database go down, the app's own answers get lost on the way to the
  phone, a cause is stopped halfway, and people tap twice and in several tabs. The rare cases have an example each in
  `cause-v5-gift.test.mts`, `cause-v5-refund.test.mts` and `cause-v5-return.test.mts`.

## In the contract

`Vault` in the contract and its tests is only the name of the first receiver. Since the deployment of 24 Dec 2026 it holds
Salapi's second fee wallet, so both parts of 1% are Salapi's and the Disaster Vault gets nothing (`deployments.md`). Screens
show the two parts added up, as "Salapi (2%)".

| # | Rule | Random test (R) |
|---|---|---|
| 1 | Money in = money out + what is left, to the stroop, after every call | `randomized_calls_keep_every_partys_book_to_the_stroop` |
| 2 | One cause never pays for another: each owes exactly what it took in less what it paid out | same |
| 3 | A gift enters whole. A tip is split 1% and 1% to Salapi's two fee wallets and the rest held; a withdrawal 1%, 1%, the organizer's fee and the rest to the cause wallet. Each part of 1% rounds down on its own, so Salapi's fee is their sum, never 2% worked out in one go. Parts always add up to the whole | same |
| 4 | A withdrawal never passes what is left in the cause | same |
| 5 | A withdrawal permit works once, for its own cause, amount and note | same, and `withdraw_needs_a_fresh_server_permission_for_this_cause_amount_and_note` |
| 6 | Withdrawn + refunded never passes what was given, for the cause and for each donor | same as 1 |
| 7 | The organizer's fee and tips are paid once, only after a proof, and never more than was held | same as 1, and `income_waits_for_a_proof_and_is_claimed_once_by_the_creator` |
| 8 | Each donor's part of the cause, and of the held fee and tips after a freeze, is paid once | same as 1, and `randomized_entry_points_and_freezes_match_the_income_model` |
| 9 | Nothing is given to a cause after its deadline, and nothing withdrawn once its refunds are open or it is frozen | same as 1 |
| 10 | A refund is the donor's fair part of what is left, whatever came before it | `randomized_gifts_and_take_outs_keep_refunds_at_fair_value` |
| 11 | What nobody claimed (refunds, and any fee or tip no proof opened, also of a stopped cause) goes to Salapi's second fee wallet, once, only after the refund window | same as 1, and `after_one_year_anyone_sweeps_unclaimed_refunds_and_unproven_income_to_the_vault` |

## On the server

| # | Rule | Random test (S) |
|---|---|---|
| 12 | Someone who wants to give once, and does what the app says, gives at most once, in any number of tabs and also when an answer never reaches the open page | `a donor who gives once…` |
| 13 | The same for taking money back, where the contract also pays each part only once (8) | `a donor who takes their money back once…` |
| 14 | "Nothing was sent" is only said of a tap that sent nothing, or whose payment Stellar did not take and never will | both |
| 15 | "Confirmed" is only said, and recorded, of a payment that is on Stellar, and "failed" only of one that never will be. In the end every payment on Stellar is on record once, and none that may have landed is left open | all three |
| 15a | A refund's receipt says what the contract paid, and when, also when the cause was stopped in between or the RPC forgot | `a donor who takes their money back once…` |
| 16 | One withdrawal pays the exchange at most once, exactly what its cause wallet received | `an organizer who taps anything…` |
| 17 | A withdrawal is offered to be sent again only while no payment for it landed, or still can. A payment that never left (the fee sponsor refused it) waits again at once, and the card says why | same, and `a payment the fee sponsor refuses never left…` and `when the withdrawal worked and the payment after it was refused…` in `cause-v5-withdraw.test.mts` |
| 17a | No withdrawal is reviewed or sent, no refund reviewed and no tip sent while either of Salapi's fee wallets cannot take USDC: the contract pays both in the same call. A stopped cause pays neither, so its refunds go on | examples: `both Salapi wallets a withdrawal pays…` in `cause-v5-withdraw.test.mts`, `a tip that a Salapi wallet cannot take…` in `cause-v5-gift.test.mts`, `a wallet that cannot receive USDC…` in `cause-v5-refund.test.mts` |
| 17b | An organizer may give to their own cause, but no tip to it is reviewed or sent, and nothing they gave is on their public list of tips. The contract does not check this | examples: `an organizer may give to their own cause, but never tip themselves…` in `cause-v5-gift.test.mts`, `a tip given with a donation is on its organizer's public list…` in `cause-v5-create.test.mts` |
| 18 | One withdrawal at a time per cause, and never more than the cause holds | same |
| 19 | An address nobody confirmed gets one payment, and a small one (or all of a cause that holds less). Only money that already waits in the cause wallet goes there whole (24) | same |
| 20 | Nothing goes to an exchange from the wallet of a frozen cause. What waits there is its donors' (30) | same, and `donors of a stopped cause…` |
| 21 | Amounts are whole units, never floating point | `scripts/check-money-path.mjs` |
| 22 | No withdrawal is reviewed, signed or sent on while the team reviews a report on the cause. A report that only came in stops none, and one that cannot be read stops all | `an organizer who taps anything…`, and `a withdrawal waits while the team reviews a report…` in `cause-v5-withdraw.test.mts` |
| 23 | An open report holds the proof, so the fee and tips, for at most 23 days from the oldest one still open. What a proof already unlocked can be claimed whatever is reported; only an admin's hold stops it (below). A report from before the cause was launched is about another cause, for this rule and for 22 | same, and `an open report holds the photos…` and `a report from before the cause was launched…` in `cause-v5-proof.test.mts` |
| 24 | The exchange address of a withdrawal changes only while its money waits in the cause wallet, and only to one that passes every check of a first withdrawal. All of it then goes there in one payment, on the number the last attempt would have used, so the old and the new address are never both paid. Every exchange payment goes to the address on record | `an organizer who taps anything…`, and the tests from `an address that can no longer be paid…` on in `cause-v5-withdraw.test.mts`. The database holds it too: `20261224100000_cause_v5_change_address.sql` |
| 25 | The fee and tips reach an exchange in two payments under one approval: the contract pays the organizer's Personal wallet, then that wallet pays exactly what the contract said it paid for that very claim. When nobody can say any more what it paid, the money stays in Personal, and the card says that the payment to the exchange will not happen | `an organizer who taps anything…`, and `cause-v5-income.test.mts` |
| 26 | They go only to the address and memo of the cause's last withdrawal, and only once that one was sent there and the organizer saw money arrive there. "Send again" follows the same rule at the moment it is approved: an address the organizer has left gets nothing more. No other small first payment is made for them | same, and `Send again never pays an address the organizer has left…` |
| 27 | One claim pays the exchange at most once. Both hashes of each payment are saved before it is sent, and "Send again" is offered only while no payment for it landed, or still can. A payment that never left (the fee sponsor refused it) waits again at once. The database holds it too: `20261224110000_cause_v5_income_sends.sql` | same, and `a payment the fee sponsor refuses…` |
| 28 | A review is good for one place: fee and tips approved for Personal are never sent on, and the other way round | `a review counts only for the figures and the place…` in `cause-v5-income.test.mts` |
| 28a | "Send again", of a withdrawal and of fee and tips, is reviewed first like every other payment. The server reads the money that waits, runs the checks of the moment and saves what it shows: the owner, their wallet, that one payment and how often it was tried, the amount, the address and the memo. That review works once, for two minutes, and only for its own kind. Confirm runs the checks again and pays only what the review said. A tap on a review already used pays nothing and shows how that payment stands | `an organizer who taps anything…`, and `Send again says what waits…`, `a Confirm of Send again whose answer got lost…`, `a review of Send again from an older tab…` and `what stops money also stops…` in `cause-v5-withdraw.test.mts`, `Send again of the fee and tips says…`, `a review of Send again from an older tab…` and `no Confirm accepts a review of another kind` in `cause-v5-income.test.mts` |
| 29 | Nothing goes to an exchange while the team reviews a report on the cause, or once it is frozen. What was on its way then waits in Personal. A report never stops moving what a proof unlocked to Personal (23) | `an organizer who taps anything…`, and `a stopped or reviewed cause…` in `cause-v5-income.test.mts` |
| 30 | When the records of these payments can't be read or saved, nothing is claimed for an exchange, and "Move to Personal" works as before. While they can't be read, the page says so and reads them again: nothing is called moved to Personal | `before the migration…`, `records that can't be read…` and `a send that can't be saved…` in `cause-v5-income.test.mts` |
| 31 | Money of the last withdrawal that still waits in the cause wallet when a cause is frozen goes back to the donors it came from, in proportion to their shares just before that withdrawal. A later gift has no part, and money that came to the contract later, in or outside the app, lowers nobody's: what the cause had been given is saved as the withdrawal lands. The gifts of a donor who deleted their account still count | `donors of a stopped cause who tap anything…`, and `each donor's part is their share just before the withdrawal…`, `money sent straight to the contract after the withdrawal…` and `a donor who deleted their account…` in `cause-v5-return.test.mts` |
| 32 | The parts are whole units that add up to exactly that money. Each is rounded down, and the units left over go one each to the parts that lost the most by it, the first wallet address on a tie. They are worked out once, saved together, and never change | `the parts add up to the money, to the unit…` in `cause-v5-return.test.mts`. The database holds it too: `20261224130000_cause_v5_returns.sql` |
| 33 | A donor takes their part from the cause's page, once, into the wallet that gave. Its hashes are saved before it is sent, one is paid at a time per cause, and it is offered again only while no payment for it landed, or still can. One that never left waits again at once. One who can't hold USDC yet waits, and holds nobody up | `donors of a stopped cause who tap anything…`, and `a payment back the fee sponsor refuses never left…` in `cause-v5-return.test.mts`. The database holds it too |
| 34 | The organizer may change the goal, title, story and cover in the first 15 minutes, while the cause is open or paused. The goal never goes under what donors gave. The contract itself takes an edit until the cause ends, with any goal above zero, so both limits are the app's (`editBlock` in `lib/cause-v5-settings.ts`, `editCall` in `lib/server/causeV5Edit.ts`) | `limits are those of Create…` and `only the organizer edits, in the first 15 minutes…` in `cause-v5-edit.test.mts` |
| 35 | Donors read a text only when its hash is the one on Stellar. An edit is on record before it is sent and over once its text is served. When Stellar took it and the text could not be saved, the organizer's next look at Manage saves the text, and so does the cron `/api/cron/transaction-receipts` (every 10 minutes, `serveLandedEdits` in `lib/server/causeV5Operations.ts`) when the organizer does not come back. An edit that never landed is closed by the same two looks, with its unused photo, while Stellar can still say so. Both send nothing, and both save only the text whose hash they just read on Stellar, on the row of the step's owner and the cause's creator. No other setting or edit starts before that. A visit never saves it: until then the cause's page says its story is being updated, and the lists leave the cause out. The goal in the published JSON stays the one of the launch: every screen reads the goal on Stellar | `a text that could not be saved after Stellar took it…`, `a text that could not be saved is served by the schedule…`, `the schedule saves only the text whose hash is on Stellar…`, `the schedule closes an edit that never landed…`, `nobody's visit saves a text…`, `a node that is a ledger behind…` and `an edit nobody saw land…` in `cause-v5-edit.test.mts` |

## Holding a cause for a while

An admin can hold a cause in admin.salapi.app, and release it there. This is a rule of the app, not of the contract:
while it is held, no gift and no payment to the organizer (withdrawal, Send again, another address, fee and tips) is prepared or
sent, for a Cause v5 and for the earlier kinds, and one is also refused when the hold can't be read. It is asked at Review, at
Confirm, and once more when the payment is on record and about to be sent; one stopped there is on record as never sent. What already left is settled
as usual, and refunds, photos, comments and the organizer's settings go on. The panel can also keep a cause out of the public
lists, which stops no money and changes nobody's rating.

A hold does not stop the contract's clocks. A Cause v5 closes withdrawals and opens refunds 60 days after its deadline, and an
approved payout of the earlier kinds becomes a refund 30 days after its approval unless the payout wallet's identity check is
on the contract by then. A report lets go by itself on day 23 because of that; a hold does not: it stays until an admin releases it (Ariq, 26 Dec 2026).
So the panel shows that day in the form and on every held cause, and the daily digest names the ones within a week. The tests are in `cause-controls.test.mts` and `usdc-cause-flows.test.mts`. The contract's own
freeze stays Ariq's command (below).

## Stopping a cause for good

While a report is **Under review** in admin.salapi.app nothing leaves the cause, but closing the report lets the organizer
withdraw again. So when a report proves fraud, freeze the cause first and close the report after.

Start on the report's page in admin.salapi.app. Under **Bekukan permanen di kontrak** it says whether the contract already shows the
cause as stopped, and since when, and writes out the two commands below with the contract and the cause's number filled in. There
is no button, because no code on the server reads or uses the admin key: only Ariq runs them, from the Stellar CLI on his own
computer (WSL), where the key is kept (`SECURITY.md`, "Custody"). It can't be undone. A report from before the cause's launch is about
another cause, so that page gives no command.

For a cause without a report, or when the panel does not open, fill them in by hand. `<N>` is the number in the cause's address:
12 for `/cause/v5-12`. Look at the cause first (its title, `creator`, and that `frozen_at` is `null`), then freeze it:

```bash
C=CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL
stellar contract invoke --network testnet --id $C --source salapi-cause-v5-admin-20261220 --send=no -- campaign --id <N>
stellar contract invoke --network testnet --id $C --source salapi-cause-v5-admin-20261220 -- freeze --id <N>
```

Donations, withdrawals and proofs end at once, and every donor can take their part back on the cause's page for one year.
A withdrawal still in the cause wallet goes back to its donors too (31 to 33).

## What the rules do not promise

- Two taps on Donate, one after the other has been confirmed, are two gifts. Nothing tells them from someone who wants to
  give twice.
- Someone whose app is closed while their gift is on its way, and who gives again without a look at Activity, gives twice when
  the first one had landed and was recorded in between. While it is still open, Donate shows it first.
- "Nothing was sent" is said of the tap it answers. When another tab's payment is still on its way, the next Review shows
  that one first.
- A gift that landed while nobody looked is told, and recorded, when its donor opens Donate for that cause again. Their
  Activity shows it meanwhile, the cause's list of gifts does not.
- A gift that never landed stays "confirming" when its wallet number went to another payment, a later gift to the same cause
  landed too, and neither the RPC nor Horizon knows it: nobody can prove what became of it. The same goes for a refund.
- The cause is read once more right before a payment to the exchange is sent. One sent in the second before a freeze can still
  land. Donors are offered nothing until its outcome is known, and it is never paid twice.
- Gifts made straight to the contract before a withdrawal are counted as if all of them were in the withdrawal that goes back.
  That can lower a donor's part and never raise one. The same goes for a gift from the seconds between a withdrawal and the
  first look at it, for every such gift when the withdrawal was saved before `20261224130000`, and for donors who deleted
  their account before it. Nobody can take the part of such a gift in the app: it stays in the cause wallet. So does the part
  of a deleted account.
- A payment back to a donor whose number was used, and that nobody can say anything about, holds up the other donors of that
  cause. The migration says how the owner frees it by hand.
- Fee and tips on their way to an exchange stay "Checking with Stellar" when the first look at that payment comes after the RPC
  forgot it, another payment of the Personal wallet took its number, and Horizon does not know it. They are never sent again
  on a guess; the header of `20261224110000_cause_v5_income_sends.sql` says how the owner frees them. Until then new fee and
  tips of that cause can still move to Personal.
- "Send again" is paid from the Personal wallet as it is then. Nobody can tell one dollar from another, so when the organizer
  sent that money on by hand first, it sends the same amount a second time. The page says so in the review of
  that payment (28a), before anything is sent (`e2e/cause-v5-income.spec.ts`).
- The fake network of **S** follows Stellar's rules as `scripts/cause-v5-world.mts` writes them down. It is no proof about
  Stellar itself.
