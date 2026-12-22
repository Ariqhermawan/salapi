# Cause v5: the money rules

Every rule the money of a Cause v5 cause follows, and the test that tries to break it. Two places keep them: the contract
(`contracts/cause-campaign-v5`, immutable once deployed) and the server, which signs, saves and looks up each payment.

The random tests use fixed seeds, so a failing run replays exactly. No new dependency.

- **R**: `contracts/cause-campaign-v5/src/test.rs`, run with `cargo test -p cause-campaign-v5`
- **S**: `web/scripts/cause-v5-rules.test.mts`, run with `npm run test:usdc`. The network lands payments late or unseen, the
  RPC, Horizon and the database go down, and people tap twice and in several tabs.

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
| 9 | Nothing is given to or withdrawn from a cause whose refunds began, or that is frozen | same as 1 |
| 10 | A refund is the donor's fair part of what is left, whatever came before it | `randomized_gifts_and_take_outs_keep_refunds_at_fair_value` |
| 11 | What nobody claimed goes to the Vault, once, only after the refund window | same as 1, and `after_one_year_anyone_sweeps_unclaimed_refunds_and_unproven_income_to_the_vault` |

## On the server

| # | Rule | Random test (S) |
|---|---|---|
| 12 | Someone who wants to give once, and does what the app says, gives at most once, in any number of tabs | `a donor who gives once…` |
| 13 | The same for taking money back | `a donor who takes their money back once…` |
| 14 | "Nothing was sent" is only said of a payment Stellar did not take and never will | both |
| 15 | "Confirmed" is only said, and recorded, of a payment that is on Stellar; in the end every payment on Stellar is on record once | all three |
| 16 | One withdrawal pays the exchange at most once, exactly what its cause wallet received | `an organizer who taps anything…` |
| 17 | A withdrawal is offered to be sent again only while no payment for it landed, or still can | same |
| 18 | One withdrawal at a time per cause, and never more than the cause holds | same |
| 19 | An address nobody confirmed gets one small payment (or all of a cause that holds less) | same |
| 20 | Nothing is sent on from the wallet of a frozen cause | same |
| 21 | Amounts are whole units, never floating point | `scripts/check-money-path.mjs` |

## What the rules do not promise

- Two taps on Donate, one after the other has been confirmed, are two gifts. Nothing tells them from someone who wants to
  give twice.
- A review that expired answers "nothing was sent", which is true of that review, before it looks for an earlier gift. The
  next Review shows the earlier gift first.
- The fake network of **S** follows Stellar's rules as `scripts/cause-v5-world.mts` writes them down. It is no proof about
  Stellar itself.
