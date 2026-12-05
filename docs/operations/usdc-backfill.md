# USDC grant backfill (operator runbook)

`web/scripts/backfill-usdc-grants.mts` gives wallets created **before** `USDC_GRANT_SINCE` their one-time 100 Testnet USDC, with the server-created USDC trustline. The app already grants wallets created at or after that time. Stellar **Testnet** only.

The script does not have its own grant code. Every wallet goes through the app's grant path, `provisionUsdcGrant(userId, "backfill")` in `web/lib/server/usdcGrants.ts`, so it uses:

- the same idempotent `usdc_grants` row;
- the same treasury lease, shared with referral payouts and the cron sweep;
- the same envelope checks;
- the same treasury floors and daily cap.

How grants work is in `docs/operations/referral-testnet-rewards.md` §3. The design is DESIGN.md §1.6 and gate G4.5.

- **Dry run by default.** It reads only: no Friendbot, no submission, no database write.
- **`--apply` needs the owner's go,** for today's UTC date.
- **Never run it from an agent session.** The owner, or an operator the owner names, runs it.

## 1. Preconditions

All of these, in this order:

1. **Owner's go for the backfill** (DESIGN Q5), given for today's UTC date. `--owner-go` must be that date.
2. **Flip timing [C4].** The backfill runs in gate G4.5:
   - the rollout phase is still `preview`, before the flip;
   - grants for new sign-ups are already on in Vercel **Production**. `USDC_GRANT_SINCE` is set to the moment grants started, then `USDC_GRANT_MODE=signup`, then a redeploy;
   - one fresh test sign-up has received 100 USDC, checked on Horizon and in the app.

   That sign-up's row also confirms the epoch [C7]. `--apply` is refused unless `USDC_GRANT_EPOCH` in the env file equals the epoch of Production's newest sign-up grant, and it is refused while no such row exists. The dry run prints the grant rows per epoch.

   The flip (G5) waits until this backfill is complete (section 6). If the owner withholds the go, stop here and do not flip.
3. **Production only [C6].** In Vercel → Settings → Environment Variables, check that `REFERRAL_REWARD_TREASURY_*` and every `USDC_GRANT_*` exist for **Production only**, not Preview or Development. Passing `--treasury-production-only` says you checked this.
4. **Treasury balances.** Read them with the cron secret:

   ```bash
   curl -s -H "Authorization: Bearer $CRON_SECRET" https://salapi.app/api/cron/admin-snapshot | jq .usdcGrants
   ```

   For the wallets to grant, the treasury needs:
   - **USDC:** at least 100 per wallet, plus the referral reserve (`USDC_GRANT_REFERRAL_RESERVE`, default 200), on an authorized line.
   - **XLM available:** at least the floor (`USDC_GRANT_TREASURY_MIN_XLM`, default 50), plus 0.5 XLM and four operations' fee per wallet that needs a trustline.

   About 98 wallets need 9,800 USDC and about 50 XLM. The dry run prints the exact headroom. Funding is the owner's job (DESIGN §3.6), never an agent's.
5. **Clock.** Your machine's clock must be synced (NTP). `--apply` is refused when it is more than 5 s from Horizon's ledger close time [C6]. The treasury lease compares times with the caller's own clock.
6. **Exclusions (owner Q5).** If the owner decides that QA, e2e or simulation accounts get no grant, put their user ids in a file and pass `--exclude-file <path>` on every run, dry run included:
   - one user id per line;
   - blank lines and `# comments` are allowed;
   - anything else stops the run.

   Excluded wallets are listed as `excluded` and never reach the grant path. Without the owner's answer, pass no file.
7. **One operator.** Only one person runs the backfill. The cron sweep and referral payouts keep running and share the lease. A busy lease stops the run (section 5), and you then run it again.

## 2. The env file

Use a dedicated env file in `web/`, for example `web/.env.backfill`. Files matching `.env*` are git-ignored. It holds **Production's** values of exactly these:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | the Production project (the one holding the wallets) |
| `WALLET_ENC_KEY` | Production's |
| `REFERRAL_REWARD_TREASURY_PUBLIC`, `REFERRAL_REWARD_TREASURY_SECRET` | the treasury |
| `USDC_GRANT_MODE=signup` | required: the grant path builds nothing in any other mode, and the script never sets it |
| `USDC_GRANT_SINCE`, `USDC_GRANT_EPOCH`, `USDC_GRANT_DAILY_CAP`, `USDC_GRANT_TREASURY_MIN_XLM`, `USDC_GRANT_REFERRAL_RESERVE` | the same as Production; leave one unset if Production leaves it unset |

Rules:

- **Run with a clean environment.** `node --env-file` never replaces a variable that is already set in your shell. A leftover `export USDC_GRANT_EPOCH=2` would silently win over the file. Run every command under `env -i PATH="$PATH" HOME="$HOME"`, as in section 3, so only the env file's values reach the script.
  - The script checks this itself. It reads the env file named on Node's command line with Node's own parser. Any `USDC_GRANT_*`, `REFERRAL_REWARD_*`, `SUPABASE_*`, `NEXT_PUBLIC_SUPABASE_*`, `VERCEL_*`, `WALLET_ENC_KEY` or `STELLAR_RPC_URL` value that did not come from that file refuses `--apply`. The dry run warns. Only variable names are printed, never values.
  - The check cannot see `NODE_OPTIONS`, so do not put `--env-file` there.
- Do not set `VERCEL_ENV`. If you set it, it must be `production`: the grant code refuses to build anywhere else.
- Never paste these values into chat or a ticket, and never commit the file. Delete it when you are done.
- `USDC_GRANT_MODE=signup` in this file changes nothing in the app, which reads Vercel's environment.

Why the treasury secret is on your machine at all: the script signs on the treasury's sequence. It is serialized with Production only because it uses Production's database and its lock row. That is why `--project` must be Production's project ref [C6].

The script prints the project only as a short hash, never the URL. To compare it, run `printf %s <ref> | shasum -a 256 | cut -c1-8`.

## 3. Commands

Run everything from `web/`, under `env -i` (section 2). Dry run first, always:

```bash
env -i PATH="$PATH" HOME="$HOME" node --experimental-strip-types --env-file=.env.backfill scripts/backfill-usdc-grants.mts --project <ref>
```

Read the output:

- **Project:** the project hash, the masked treasury, the epoch and `USDC_GRANT_SINCE`.
- **Excluded:** how many user ids `--exclude-file` holds (if given).
- **Network:** Horizon and RPC are on Testnet, and bounds on the clock's offset.
- **Rows:** the grant rows per epoch and status.
- **Treasury** and **Headroom:** how many grants the USDC, the XLM and the daily cap each allow. The smallest wins.
- **Eligible:** predicted grants. The breakdown shows a sponsored trustline or payment only, Friendbot needed, a `pending` row resumed, or a `submitted` row reconciled.
- **Skipped:** counts by reason, then one line per skipped wallet, with the masked wallet and the user id. Skip reasons are in section 7.
- **Plan:** how many wallets go to the grant path, in how many batches.
- **Apply gate:** whether `--apply` would pass, and if not, why.

The dry run predicts from the same reads the grant path makes (Auth, then the wallet's Horizon account and USDC line). At `--apply`, the grant path decides each wallet.

Then the first 5 wallets. Type the date of the owner's go yourself; it must be today in UTC:

```bash
env -i PATH="$PATH" HOME="$HOME" node --experimental-strip-types --env-file=.env.backfill scripts/backfill-usdc-grants.mts --project <ref> \
  --apply --owner-go YYYY-MM-DD --treasury-production-only --limit 5
```

Check those 5 (section 6). Then continue in batches of 10 to 20 from the printed cursor, checking after each run:

```bash
env -i PATH="$PATH" HOME="$HOME" node --experimental-strip-types --env-file=.env.backfill scripts/backfill-usdc-grants.mts --project <ref> \
  --apply --owner-go YYYY-MM-DD --treasury-production-only --after <cursor> --limit 20 --batch-size 10
```

| Flag | Meaning |
|---|---|
| `--project <ref>` | Required on every run. It must be the env file's Supabase project ref. |
| `--apply` | Grant for real. It also needs `--owner-go` (today's UTC date) and `--treasury-production-only`. |
| `--limit N` | At most N wallets go to the grant path in this run. The default is all remaining. |
| `--batch-size N` | Wallets per batch, 1 to 20 (default 10). Treasury headroom is read again before each batch. |
| `--after <user_id>` | Resume after this wallet: the cursor a previous run printed. |
| `--user <user_id>` | Only this wallet. |
| `--exclude-file <path>` | User ids that never go to the grant path: the owner's exclusions (section 1). |

`--apply` is refused, before any wallet is touched, unless all of these hold:

- `--owner-go` is today's UTC date;
- `--project` matches the env file;
- `--treasury-production-only` is passed;
- `USDC_GRANT_MODE` is `signup`;
- every watched variable came from the env file, none from the shell (section 2);
- `USDC_GRANT_EPOCH` is the epoch of Production's newest sign-up grant [C7];
- the clock's offset is within 5 s of Horizon's ledger close time. The script bounds the offset between the last poll that still showed the old ledger and the poll that showed the new one, allowing for the close time being given in whole seconds. Both bounds must be within ±5 s;
- Horizon and RPC answer on Testnet;
- the treasury key is valid, `WALLET_ENC_KEY` decodes to 32 bytes, and the lock row exists;
- the treasury headroom and the daily cap cover the planned wallets. If they do not, lower `--limit`.

Expect about 5 to 7 s per wallet, so about 10 to 12 minutes for 98.

## 4. Resume

- **Where to resume.** The cursor is printed after each batch and at the end, as `Cursor --after <user_id>`. Run the same command with that `--after`.
- **After a stop,** the cursor is the last wallet settled before the one that stopped, so that wallet is retried first.
  - A `submitted` row is only ever reconciled by its saved hash and resent unchanged. It is never rebuilt while it might still land [C5], so resuming never pays a second 100 USDC.
- **After an unknown outcome** (`pending`), the treasury lease stays held until it expires, about 3 minutes. Wait that long before resuming, or the first wallet answers `busy`.
- **A full rerun without `--after` is always safe.** Paid, skipped and failed rows are passed over, and only open rows go to the grant path.
- **Wallets waiting on another epoch.** A wallet listed as `other_epoch_in_flight` counts as still open, so the cursor never passes it. Once its other envelope settles, it is picked up on the next run.
- **One wallet:** `--user <user_id>`, for example once an `other_epoch_in_flight` row has settled.

## 5. Stop

The script stops by itself and prints the wallet, the reason and the cursor (exit code 1):

| Stop | Meaning | What to do |
|---|---|---|
| `pending` | The outcome is unknown, or another run holds the row. | Wait 3 minutes, then resume. The cron sweep may settle it first. |
| `failed` | The grant failed five times. | A person looks at the row's last hash on Horizon. Never edit the row. |
| `busy` | A referral payout or the cron sweep holds the treasury lease. | Run again in a minute. |
| `treasury_unfunded` | The treasury floor was reached: USDC above the referral reserve, or XLM above the floor. | The owner funds the treasury, then resume. |
| `daily_cap` | 24 h of grants, submitted or paid, reached `USDC_GRANT_DAILY_CAP`. | Resume once the 24 h window has moved, or the owner raises the cap. |
| `unavailable` | An RPC, Horizon or database error. | Check status.stellar.org and Supabase, then resume. |
| `owner_go_expired` | The UTC date changed during the run. | Get the owner's go for the new day. |
| `paid_earlier_epoch` | This user was paid in another network epoch, and Testnet still has that transaction: the epoch was bumped without a Testnet reset [C7]. | Check `USDC_GRANT_EPOCH` with the owner. Never bump it unless Testnet was reset. |

A batch also never starts when the headroom read before it is below the batch size.

**Stopping by hand:** press Ctrl-C. This is safe at any moment, because an envelope is saved as `submitted` before it is sent. At worst one wallet is left in one of these states:

- `preparing`: the next run takes it over once its leases expire;
- `submitted`: the next run or the cron sweep reconciles it by its hash. The sweep only reconciles a backfill row and never builds a new envelope for it.

After a Ctrl-C, wait 3 minutes before running again. The treasury lease taken just before the save is held for 180 s, and until it expires every grant answers `busy`.

**Stopping everything** (the app too): set `USDC_GRANT_MODE=off` in Vercel Production and redeploy, and remove `signup` from the env file. Rows already `submitted` keep settling [C5].

Never delete or truncate `usdc_grants`: a paid row is the only record of a treasury payment.

## 6. Check after

- **The run's result.** The `Result` line gives paid, skipped by reason, and not yet processed.
- **Horizon.** Each paid line prints the transaction hash. Open `https://stellar.expert/explorer/testnet/tx/<hash>`. For a wallet without a line before, it should show four operations: begin sponsoring, the user's USDC trustline, end sponsoring, and 100 USDC from the treasury.
- **In the app.** A user from the batch sees 100 USDC on Home and on Top up · USDC. The owner's own account is a good one to check, if it was in the batch.
- **Treasury health.** Run the `admin-snapshot` call from section 1:
  - the treasury stays above the floor and the referral reserve;
  - `grants.failed` is 0;
  - `grants.open` drops back to 0.
- **Complete, before the flip [C4].** Run a final dry run. It should show `Eligible 0`, and every skipped line should have a final reason. Then compare in Supabase (read-only):

  ```sql
  select count(*) from wallets where created_at < '<USDC_GRANT_SINCE>';
  -- only the backfill's wallets: join wallets, so sign-up grants (wallets created since USDC_GRANT_SINCE) are left out
  select g.status, g.skip_reason, count(*)
    from usdc_grants g join wallets w on w.user_id = g.user_id
   where g.network_epoch = <epoch> and w.created_at < '<USDC_GRANT_SINCE>'
   group by 1, 2;
  ```

  Paid rows, plus skipped rows, plus the skips the script listed without a row, must equal the wallets created before `USDC_GRANT_SINCE`. Skips without a row are `excluded`, `no_auth_user`, `wallet_malformed` and `other_epoch_in_flight`. Only then is G5 (the flip) open.
- **Clean up and report.** Delete the env file. Send the owner the counts and the skip list. Skipped users keep "Enable USDC" and the faucet (DESIGN R9).

## 7. Skip reasons

| Reason | Meaning |
|---|---|
| `already_paid` | This epoch's row is paid. It is never sent again. |
| `already_skipped:<reason>` | The grant path skipped this wallet earlier. That is final. |
| `failed_needs_review` | The row is `failed` after five envelopes and needs a person. |
| `excluded` | The user id is in `--exclude-file` (the owner's answer to Q5). |
| `other_epoch_in_flight` | A row from another network epoch is still `submitted` [C7]. The cron sweep settles it first, and the cursor stays before it. |
| `wallet_malformed` | The stored public key is not a Stellar account. |
| `created_since` | The wallet was created at or after `USDC_GRANT_SINCE`, so the app grants it. Seen only with `--user`. |
| `no_auth_user` / `not_eligible` | The wallet has no Auth user. |
| `ineligible_user` | The user is anonymous or banned. |
| `trustline_unauthorized` | The wallet's USDC line exists but Circle has not authorized it. |
| `line_full` | The USDC line has less than 100 USDC of room. |
| `line_unreadable_apply_stops` | Dry run only: Horizon reported a line limit that cannot be read. `--apply` would stop at this wallet. |
| `paid_in_epoch_<n>_apply_stops` | Dry run only: this user's grant from epoch `<n>` is still on Testnet. `--apply` would stop at this wallet with `paid_earlier_epoch`. |
