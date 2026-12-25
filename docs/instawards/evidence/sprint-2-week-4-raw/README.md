# Raw archive for Sprint 2 D4

Plain-text output behind the [week 4 log](../../sprint-2-week-4.md) and the [self-review](../../sprint-2-self-review.md). It holds no keys, tokens or session data, and no names of people.

## Test outputs

These are local tests, not live results. They ran on 25 Dec 2026 with Node 24.14.1 on commit `e8f791b8`, which is `c346ed03` (v4.2.246), the version in Production during both pilot runs, plus one new test in each of `transfer-recipient.txt` and `sprint2-settlement.txt`. Only Node's warning lines were removed, because they print folder paths of the machine.

| File | Passed | Command, from `web/` after `npm ci` |
|---|---|---|
| [`week1-d1.txt`](week1-d1.txt) | 244 of 244 | `npm run test:week1-d1` |
| [`week2-d2.txt`](week2-d2.txt) | 12 of 12 | `npm run test:week2-d2` |
| [`transfer-recipient.txt`](transfer-recipient.txt) | 8 of 8 | `node --experimental-strip-types --test scripts/transfer-recipient.test.mts` |
| [`money.txt`](money.txt) | 42 of 42 | `npm run test:money` |
| [`sprint2-settlement.txt`](sprint2-settlement.txt) | 16 of 16 | `npm run test:sprint2-settlement` |
| [`sprint2-receipts.txt`](sprint2-receipts.txt) | 52 of 52 | `npm run test:sprint2-receipts` |

[`contracts.txt`](contracts.txt) holds the `sprint2-campaign` tests (19 of 19) and the `username-registry` tests (4 of 4). It is copied from [CI run 51728256558](https://github.com/Ariqhermawan/salapi/actions/runs/51728256558) on commit `d471477b`, and no contract file has changed since. v4.2.246 passed the six suites on Node 22 in [CI run 51775493901](https://github.com/Ariqhermawan/salapi/actions/runs/51775493901), without the two new tests. To repeat the contract tests from the repository root:

```sh
cargo test --locked -p sprint2-campaign -p username-registry
```

## Live reads

| File | What it is | Command |
|---|---|---|
| [`live-reads.txt`](live-reads.txt) | The discovery file, name lookups through the Stellar SDK, the registration of account A's name, and the pilot contract's settings and WASM checksum | from `web/`: `node ../docs/instawards/evidence/sprint-2-week-4-raw/live-reads.mjs` |
| [`leak-check.txt`](leak-check.txt) | A search for secrets in what salapi.app sends without signing in, and in the published evidence | from this folder: `node leak-check.mjs > leak-check.txt` |
| [`leak-check-logs.txt`](leak-check-logs.txt) | The same search in the Production logs, the saved error log and the answers to a signed-in account | by hand, with the team's own access |
| [`pilot-deployment.json`](pilot-deployment.json) | The pilot contract's deploy transaction | from this folder: `node capture.mjs 848437275d2c4cc75ccdaee9ddbacf445791903f07aada008dd0c84afbc710a4` |

The three scripts only read public data. They sign nothing and need no account.

### Leak check

[`leak-check.mjs`](leak-check.mjs) downloads six pages, every script and style sheet they lead to, and six public answers. It looks for Stellar secret seeds with a right checksum, Supabase secret keys, signed tokens that are not the public one, private key blocks, and values of 16 or more characters next to the names of settings only the server reads. It first has to catch a planted fake for each search.

Two names do appear, without such a value. `SUPABASE_SERVICE_ROLE_KEY` is in one script because [`lib/supabase/env.ts`](../../../../web/lib/supabase/env.ts) is shared by server and browser, and the browser's copy is empty. `SALAPI_CAUSE_V5` is in a comment with its setting, `default`, which is a mode and not a secret.

[`leak-check-logs.txt`](leak-check-logs.txt) is the same search on what only the team can read: seven days of Production logs, the saved error log, and the answers to a signed-in account. It found nothing. The lines themselves are not published, and the admin pages were not searched.

The code that writes the logs was read too, on commit `e8f791b8`:

- `web/app`, `web/lib` and `web/components` hold 34 `console` calls. Each logs a fixed label with an error, an error code, a count, or a public address or hash. None is given a key.
- [`walletCrypto.ts`](../../../../web/lib/server/walletCrypto.ts) answers a failed decryption with one fixed sentence. The Stellar SDK's error for a bad secret key does not repeat the key.
- The error log in the database [cuts out](../../../../web/lib/action-errors.ts) anything shaped like a Stellar key before a row is saved.

## Live runs of the pilot

| File | What it is |
|---|---|
| [`pilot-release.json`](pilot-release.json) | Campaign 1: create, donate, proof, two approvals, release |
| [`pilot-refund.json`](pilot-refund.json) | Campaign 2: create, two donations, two refunds |

[`pilot-proof.txt`](pilot-proof.txt) is the proof file of the pilot's release run. The approvers approve its SHA-256, `ccdc33aa90702a3ca1fae5e485b4c0187ae5cbc6aa7bcb30e5ba85d1f88ec742`.

Both records were first written on 25 Dec 2026, within a minute of the last transaction. They were written again 40 minutes later to add the contracts' events. Nothing else in them changed:

```sh
node capture.mjs <create> <donate> <proof> <approval 1> <approval 2> <release> > pilot-release.json
node capture.mjs <create> <donation 1> <donation 2> <refund 1> <refund 2> > pilot-refund.json
```

For each transaction, `capture.mjs` prints the ledger, the protocol version, the fee, the contracts' events and the USDC balance of every side before and after. It reads them from the transaction itself, so no balance has to be noted by hand. The contract's own row is its whole USDC balance. The campaign's recorded escrow is on its page in the app. RPC keeps a transaction for about seven days.
