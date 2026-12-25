# Raw archive for Sprint 2 D4

Plain-text output behind the [week 4 log](../../sprint-2-week-4.md) and the [self-review](../../sprint-2-self-review.md). It holds no keys, tokens or session data, and no names of people.

## Test outputs

These are local tests, not live results. They ran on 25 Dec 2026 on commit `d471477b` with Node 24.14.1. Only Node's warning lines were removed, because they print folder paths of the machine.

| File | Passed | Command, from `web/` after `npm ci` |
|---|---|---|
| [`week1-d1.txt`](week1-d1.txt) | 244 of 244 | `npm run test:week1-d1` |
| [`week2-d2.txt`](week2-d2.txt) | 12 of 12 | `npm run test:week2-d2` |
| [`transfer-recipient.txt`](transfer-recipient.txt) | 7 of 7 | `node --experimental-strip-types --test scripts/transfer-recipient.test.mts` |
| [`money.txt`](money.txt) | 42 of 42 | `npm run test:money` |
| [`sprint2-settlement.txt`](sprint2-settlement.txt) | 4 of 4 | `npm run test:sprint2-settlement` |
| [`sprint2-receipts.txt`](sprint2-receipts.txt) | 34 of 34 | `npm run test:sprint2-receipts` |

[`contracts.txt`](contracts.txt) holds the `sprint2-campaign` tests (19 of 19) and the `username-registry` tests (4 of 4). It is copied from [CI run 51728256558](https://github.com/Ariqhermawan/salapi/actions/runs/51728256558) on the same commit, which also passed the six suites above with the same counts on Node 22. To repeat it from the repository root:

```sh
cargo test --locked -p sprint2-campaign -p username-registry
```

## Live reads

| File | What it is | Command |
|---|---|---|
| [`live-reads.txt`](live-reads.txt) | The discovery file, name lookups through the Stellar SDK, and the pilot contract's settings and WASM checksum | from `web/`: `node ../docs/instawards/evidence/sprint-2-week-4-raw/live-reads.mjs` |
| [`pilot-deployment.json`](pilot-deployment.json) | The pilot contract's deploy transaction | from this folder: `node capture.mjs 848437275d2c4cc75ccdaee9ddbacf445791903f07aada008dd0c84afbc710a4` |

Both scripts only read public data. They sign nothing and need no account.

[`pilot-proof.txt`](pilot-proof.txt) is the proof file of the pilot's release run. The approvers approve its SHA-256, `ccdc33aa90702a3ca1fae5e485b4c0187ae5cbc6aa7bcb30e5ba85d1f88ec742`.

## Still to add

<!-- FILL: pilot-release.json, pilot-refund.json -->

`pilot-release.json` and `pilot-refund.json`, once the pilot has run:

```sh
node capture.mjs <create> <donate> <proof> <approval 1> <approval 2> <release> > pilot-release.json
node capture.mjs <create> <donation 1> <donation 2> <refund 1> <refund 2> > pilot-refund.json
```

For each transaction, `capture.mjs` prints the ledger, the protocol version, the fee and the USDC balance of every side before and after. It reads them from the transaction itself, so no balance has to be noted by hand. The contract's own row is its whole USDC balance. The campaign's recorded escrow is on its page in the app. RPC keeps a transaction for about seven days.
