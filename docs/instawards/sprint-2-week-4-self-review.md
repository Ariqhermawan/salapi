# Sprint 2 D4 self-review

Reviewed on 25 Dec 2026 against commit `d471477b`. This is the author's side reviewing its own work, not an independent audit.

## What holds

- **A Send is recorded before it is submitted.** If the receipt cannot be written, nothing is submitted. The only exception is a database without the receipt tables, which Production no longer is.
- **A hash alone proves nothing.** A receipt is confirmed only when the Testnet result is the reviewed envelope, from the same actor, with the exact credits and debits. A mismatch stays `pending`.
- **Reconcile only reads.** It never signs or resubmits a payment.
- **Access is limited.** The owner's export filters by the session's owner and wallet and accepts no parameters. The full export and the summary need an admin on the admin host.
- **Tests.** `test:sprint2-receipts` (34), `test:sprint2-settlement` (4) and `test:week1-d1` (244) passed on this commit with none skipped.

## What does not hold yet

1. **`expired` can be wrong after a long delay.** `envelopeExpired` in `web/lib/transaction-receipt.ts` checks that RPC cannot find the hash and that the time bound has passed. It does not check that RPC still keeps ledgers from that time. RPC keeps about seven days. A receipt left unresolved for longer could be marked `expired` although its transaction succeeded. This includes a confirmed result that failed the amount check, because that stays `pending` until RPC forgets it. Reconcile runs every ten minutes, so it takes a week-long outage or a mismatch to get there, and none is known. The fix is to require `oldestLedgerCloseTime` to be before the envelope's lifetime, or to ask Horizon, as other parts of the app already do.
2. **The pilot has never run on Testnet.** Its release and refund are covered by contract and unit tests only.
3. **One live Send direction is recorded.** The return Send is pending.
4. **The first live receipt has no `fee_payer`.** It was saved before that column was filled. The payer in the evidence page comes from Horizon.
5. **RPC no longer returns the first live Send.** It is older than the retention window. The raw archive holds the Horizon envelope and result instead.
6. **The asset differs from the SOW.** The SOW names native XLM and the live runs use USDC. Written agreement with the reviewer is not recorded in this repository.

## What was not checked

- The audit trail rows and the cancelled review row in the Production database.
- The admin export and summary in Production. They are covered by tests only.
