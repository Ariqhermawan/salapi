# Cause v5: the money rules

Every rule the money of a Cause v5 cause follows, and the test that tries to break it. Two places keep them: the contract
(`contracts/cause-campaign-v5`, immutable once deployed) and the server, which signs, saves and looks up each payment.

The random tests use fixed seeds, so a failing run replays exactly. No new dependency.

- **R**: `contracts/cause-campaign-v5/src/test.rs`, run with `cargo test -p cause-campaign-v5`
- **S**: `web/scripts/cause-v5-rules.test.mts`, run with `npm run test:usdc`. The network lands payments late or unseen, the
  RPC forgets them after a week, the RPC, Horizon and the database go down, the app's own answers get lost on the way to the
  phone, a cause is stopped halfway, and people tap twice and in several tabs. The rare cases have an example each in
  `cause-v5-gift.test.mts` and `cause-v5-refund.test.mts`.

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
| 17 | A withdrawal is offered to be sent again only while no payment for it landed, or still can | same |
| 17a | No withdrawal is reviewed or sent, no refund reviewed and no tip sent while either of Salapi's fee wallets cannot take USDC: the contract pays both in the same call. A stopped cause pays neither, so its refunds go on | examples: `both Salapi wallets a withdrawal pays…` in `cause-v5-withdraw.test.mts`, `a tip that a Salapi wallet cannot take…` in `cause-v5-gift.test.mts`, `a wallet that cannot receive USDC…` in `cause-v5-refund.test.mts` |
| 18 | One withdrawal at a time per cause, and never more than the cause holds | same |
| 19 | An address nobody confirmed gets one payment, and a small one (or all of a cause that holds less). Only money that already waits in the cause wallet goes there whole (24) | same |
| 20 | Nothing is sent on from the wallet of a frozen cause | same |
| 21 | Amounts are whole units, never floating point | `scripts/check-money-path.mjs` |
| 22 | No withdrawal is reviewed, signed or sent on while the team reviews a report on the cause. A report that only came in stops none, and one that cannot be read stops all | `an organizer who taps anything…`, and `a withdrawal waits while the team reviews a report…` in `cause-v5-withdraw.test.mts` |
| 23 | An open report holds the proof, so the fee and tips, for at most 23 days from the oldest one still open. What a proof already unlocked can always be claimed. A report from before the cause was launched is about another cause, for this rule and for 22 | same, and `an open report holds the photos…` and `a report from before the cause was launched…` in `cause-v5-proof.test.mts` |
| 24 | The exchange address of a withdrawal changes only while its money waits in the cause wallet, and only to one that passes every check of a first withdrawal. All of it then goes there in one payment, on the number the last attempt would have used, so the old and the new address are never both paid. Every exchange payment goes to the address on record | `an organizer who taps anything…`, and the tests from `an address that can no longer be paid…` on in `cause-v5-withdraw.test.mts`. The database holds it too: `20261224100000_cause_v5_change_address.sql` |
| 25 | The fee and tips reach an exchange in two payments under one approval: the contract pays the organizer's Personal wallet, then that wallet pays exactly what the contract said it paid for that very claim. When nobody can say any more what it paid, the money stays in Personal | `an organizer who taps anything…`, and `cause-v5-income.test.mts` |
| 26 | They go only to the address and memo of the cause's last withdrawal, and only once that one was sent there and the organizer saw money arrive there. "Send again" follows the same rule at the moment it is approved: an address the organizer has left gets nothing more. No other small first payment is made for them | same, and `Send again never pays an address the organizer has left…` |
| 27 | One claim pays the exchange at most once. Both hashes of each payment are saved before it is sent, and "Send again" is offered only while no payment for it landed, or still can. A payment that never left (the fee sponsor refused it) waits again at once. The database holds it too: `20261224110000_cause_v5_income_sends.sql` | same, and `a payment the fee sponsor refuses…` |
| 28 | A review is good for one place: fee and tips approved for Personal are never sent on, and the other way round | `a review counts only for the figures and the place…` in `cause-v5-income.test.mts` |
| 29 | Nothing goes to an exchange while the team reviews a report on the cause, or once it is frozen. What was on its way then waits in Personal. Moving what a proof unlocked to Personal is never stopped (23) | `an organizer who taps anything…`, and `a stopped or reviewed cause…` in `cause-v5-income.test.mts` |
| 30 | When the records of these payments can't be read or saved, nothing is claimed for an exchange, and "Move to Personal" works as before. While they can't be read, the page says so and reads them again: nothing is called moved to Personal | `before the migration…`, `records that can't be read…` and `a send that can't be saved…` in `cause-v5-income.test.mts` |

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
- Fee and tips on their way to an exchange stay "Checking with Stellar" when the first look at that payment comes after the RPC
  forgot it, another payment of the Personal wallet took its number, and Horizon does not know it. They are never sent again
  on a guess; the header of `20261224110000_cause_v5_income_sends.sql` says how the owner frees them. Until then new fee and
  tips of that cause can still move to Personal.
- "Send again" is paid from the Personal wallet as it is then. Nobody can tell one dollar from another, so when the organizer
  sent that money on by hand first, it sends the same amount a second time. The page says so, and asks in a review before
  anything is sent (`e2e/cause-v5-income.spec.ts`).
- The fake network of **S** follows Stellar's rules as `scripts/cause-v5-world.mts` writes them down. It is no proof about
  Stellar itself.
