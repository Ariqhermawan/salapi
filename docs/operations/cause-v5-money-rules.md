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

| # | Rule | Random test (R) |
|---|---|---|
| 1 | Money in = money out + what is left, to the stroop, after every call | `randomized_calls_keep_every_partys_book_to_the_stroop` |
| 2 | One cause never pays for another: each owes exactly what it took in less what it paid out | same |
| 3 | A gift enters whole. A tip is split 1% Vault, 1% Salapi and the rest held; a withdrawal 1%, 1%, the organizer's fee and the rest to the cause wallet. Parts always add up to the whole | same |
| 4 | A withdrawal never passes what is left in the cause | same |
| 5 | A withdrawal permit works once, for its own cause, amount and note | same, and `withdraw_needs_a_fresh_server_permission_for_this_cause_amount_and_note` |
| 6 | Withdrawn + refunded never passes what was given, for the cause and for each donor | same as 1 |
| 7 | The organizer's fee and tips are paid once, only after a proof, and never more than was held | same as 1, and `income_waits_for_a_proof_and_is_claimed_once_by_the_creator` |
| 8 | Each donor's part of the cause, and of the held fee and tips after a freeze, is paid once | same as 1, and `randomized_entry_points_and_freezes_match_the_income_model` |
| 9 | Nothing is given to a cause after its deadline, and nothing withdrawn once its refunds are open or it is frozen | same as 1 |
| 10 | A refund is the donor's fair part of what is left, whatever came before it | `randomized_gifts_and_take_outs_keep_refunds_at_fair_value` |
| 11 | What nobody claimed goes to the Vault, once, only after the refund window | same as 1, and `after_one_year_anyone_sweeps_unclaimed_refunds_and_unproven_income_to_the_vault` |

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
| 18 | One withdrawal at a time per cause, and never more than the cause holds | same |
| 19 | An address nobody confirmed gets one payment, and a small one (or all of a cause that holds less). Only money that already waits in the cause wallet goes there whole (24) | same |
| 20 | Nothing goes to an exchange from the wallet of a frozen cause. What waits there is its donors' (30) | same, and `donors of a stopped cause…` |
| 21 | Amounts are whole units, never floating point | `scripts/check-money-path.mjs` |
| 22 | No withdrawal is reviewed, signed or sent on while the team reviews a report on the cause. A report that only came in stops none, and one that cannot be read stops all | `an organizer who taps anything…`, and `a withdrawal waits while the team reviews a report…` in `cause-v5-withdraw.test.mts` |
| 23 | An open report holds the proof, so the fee and tips, for at most 23 days from the oldest one still open. What a proof already unlocked can always be claimed. A report from before the cause was launched is about another cause, for this rule and for 22 | same, and `an open report holds the photos…` and `a report from before the cause was launched…` in `cause-v5-proof.test.mts` |
| 24 | The exchange address of a withdrawal changes only while its money waits in the cause wallet, and only to one that passes every check of a first withdrawal. All of it then goes there in one payment, on the number the last attempt would have used, so the old and the new address are never both paid. Every exchange payment goes to the address on record | `an organizer who taps anything…`, and the tests from `an address that can no longer be paid…` on in `cause-v5-withdraw.test.mts`. The database holds it too: `20261224100000_cause_v5_change_address.sql` |
| 30 | Money of the last withdrawal that still waits in the cause wallet when a cause is frozen goes back to the donors it came from, in proportion to their shares just before that withdrawal. A later gift has no part, and money that came to the contract later, in or outside the app, lowers nobody's: what the cause had been given is saved as the withdrawal lands. The gifts of a donor who deleted their account still count | `donors of a stopped cause who tap anything…`, and `each donor's part is their share just before the withdrawal…`, `money sent straight to the contract after the withdrawal…` and `a donor who deleted their account…` in `cause-v5-return.test.mts` |
| 31 | The parts are whole units that add up to exactly that money. Each is rounded down, and the units left over go one each to the parts that lost the most by it, the first wallet address on a tie. They are worked out once, saved together, and never change | `the parts add up to the money, to the unit…` in `cause-v5-return.test.mts`. The database holds it too: `20261224130000_cause_v5_returns.sql` |
| 32 | A donor takes their part from the cause's page, once, into the wallet that gave. Its hashes are saved before it is sent, one is paid at a time per cause, and it is offered again only while no payment for it landed, or still can. One who can't hold USDC yet waits, and holds nobody up | `donors of a stopped cause who tap anything…`. The database holds it too |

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
- The fake network of **S** follows Stellar's rules as `scripts/cause-v5-world.mts` writes them down. It is no proof about
  Stellar itself.
