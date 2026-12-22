# Shared Testnet treasury: referral rewards and the 100 USDC grant

One dedicated Stellar Testnet account, the treasury, pays two things:

- the **20 USDC referral reward** (`web/lib/server/referralPayouts.ts`), and
- the **100 Testnet USDC grant** with its server-created USDC trustline (`web/lib/server/usdcGrants.ts`).

Both use one treasury sequence number. Both take the same lease on the single `referral_reward_treasury_lock` row (`lock_id = 1`) before they build a transaction, and both reconcile a saved envelope by its hash before they build a new one. The shared code (key check, lease, Horizon status reads, envelope validation) is `web/lib/server/usdcTreasury.ts`.

## 1. Environment: Vercel Production only

These variables are server-only. Set them **only in the Vercel Production environment**, never in Preview or Development, and never in a script's env file that points at another Supabase project [C6]:

| Variable | Meaning | Default |
|---|---|---|
| `REFERRAL_REWARD_TREASURY_PUBLIC` | Treasury public key (`G…`) | unset: both flows answer "treasury unconfigured" |
| `REFERRAL_REWARD_TREASURY_SECRET` | Treasury secret. It must derive the public key, or the treasury counts as unconfigured. | unset |
| `USDC_GRANT_MODE` | `signup` starts new grants. Anything else, or unset, is `off`. | `off` |
| `USDC_GRANT_SINCE` | ISO UTC time. The app grants only wallets created at or after it. Unset grants none. | unset |
| `USDC_GRANT_EPOCH` | Testnet network epoch, 1–100. Bump it after a Testnet reset. | `1` |
| `USDC_GRANT_DAILY_CAP` | Grants submitted or paid in the last 24 h (by `submitted_at`). | `200` |
| `USDC_GRANT_TREASURY_MIN_XLM` | XLM the treasury keeps available, above reserves and fees. | `50` |
| `USDC_GRANT_REFERRAL_RESERVE` | Treasury USDC kept back for referral rewards. | `200` |

The grant code also refuses to start grants on a Vercel Preview or Development deployment (`VERCEL_ENV` other than `production`), whatever its variables say.

Why Production only: each Supabase project has its own lock row. A Preview deployment, or a script run against a staging database, would hold a different lock while it signs on the same treasury sequence. The two then collide with `tx_bad_seq`, and a referral payout that collides is marked `failed` for good. The lease also compares `lease_until` with the caller's own clock, so every caller must share Production's clock and database.

The cron jobs use `CRON_SECRET` on Vercel and the `ARISAN_CRON_SECRET` repository secret in GitHub Actions, as the other crons do.

## 2. Referral reward

**Hidden since 22 Dec 2026 (owner decision).** `REFERRAL_HIDDEN` in `web/lib/referral.ts` hides the screen and every link to it, and the server starts no new claim. A payout already signed is still reconciled, and saved codes, attributions and paid rewards stay. Setting it to `false` opens everything again.

The referrals screen derives progress from server-verified D4 Testnet donation receipts. A referred account qualifies once its recorded D4 donations are estimated at $5 or more at a fresh XLM/USDC quote. Ten distinct qualified accounts earn one 20 USDC Testnet payment.

Setup:

1. Apply `web/supabase/migrations/20261127100500_referral_testnet_rewards.sql`.
2. Install the immutable receipt table in `web/supabase/campaign_donors.sql` if it is not already present. The application fails closed when this table or the RPC quote is unavailable.
3. Configure the treasury (section 1) and `COINGECKO_DEMO_API_KEY` for fresh quotes.

The payout checks that the network is Testnet and that the treasury holds at least 20 USDC. It never falls back to the demo wallet or a user's wallet. A reward record is unique per inviter. The signed envelope and its hash are saved before submission, and a retry only resubmits that identical envelope while its time bound is valid.

Recipients need a USDC trustline. The referral screen asks the user to add it with their own wallet; Stellar reserves some Testnet XLM for it. A claim is reported as paid only after Horizon confirms its hash.

## 3. The 100 USDC grant

Migration `web/supabase/migrations/20261204120100_usdc_grants.sql` (applied) holds one row per user and network epoch.

**Once per Google account** (owner decision, 22 Dec 2026). Delete account in the app writes a keyed fingerprint of the user's Google account (`identity_hmac`, migration `20261222200000_usdc_grants_identity.sql`) on their grant rows, right before the auth user goes. A later sign-up with the same Google account finds that row and is skipped; while the earlier grant is still `submitted`, no row is written and the sweep asks again. The fingerprint uses a key derived from `WALLET_ENC_KEY`, so changing that key stops older ones from matching.

**One transaction per wallet, from the treasury.** For a wallet without a USDC line it is four operations, all or nothing:

1. `beginSponsoringFutureReserves` for the user (the treasury pays the line's 0.5 XLM reserve),
2. the user's `changeTrust` to Circle Testnet USDC at the default limit,
3. the user's `endSponsoringFutureReserves`,
4. a payment of 100 USDC from the treasury.

A wallet whose line is authorized and has 100 USDC of room gets the payment alone. The treasury is the transaction source, so the user's sequence number never moves. The user's custodial key signs only the validated four-operation shape [C27]. The fee is Horizon `fee_stats` p70 per operation, capped at 10,000 stroops [C29].

**States.** `pending` → `preparing` (treasury lease held) → `submitted` (hash and XDR saved before submission) → `paid`.

- **Paid.** Horizon's own successful answer to the submission is final. Otherwise a later read of the hash settles it.
- **Back to pending.** A confirmed failure, or an envelope that provably can never land, goes back to `pending` with `attempt + 1` and its hash in `previous_hashes`. An envelope counts as never landing only when all of these hold [C5]:
  - Horizon answers 404 for it;
  - RPC answers NOT_FOUND, over a history that covers the envelope;
  - either the treasury sequence has passed it **and** that RPC node has read the ledger where the sequence last moved (Horizon `sequence_ledger`), or the RPC's latest ledger closed more than 60 s after the envelope's `maxTime`.
- **Never judged right after sending.** That question is never asked in the run that just submitted the envelope, because a node one ledger behind would answer 404 for a transaction that landed.
- **Retired hashes are checked again.** Before a new envelope is built, every hash in `previous_hashes` is checked on Horizon and RPC. One that landed after all settles the row as `paid`. One that cannot be read stops the build.
- **Failed.** The fifth retired envelope makes the row `failed`, which needs a person.
- **Skipped.** `skipped` rows carry a reason:
  - `trustline_unauthorized`;
  - `line_full`;
  - `ineligible_user`: anonymous, banned, the auth user is gone, or a deleted account of the same Google account already got this epoch's grant (its row has `identity_hmac`);
  - `wallet_invalid`: the stored wallet is gone, malformed, or no longer the row's wallet.

**Treasury checks, under the lease** [C28]. The treasury's USDC line must be authorized, with 100 USDC plus the referral reserve available (balance less selling liabilities). Its available XLM, whose reserve counts `num_sponsoring`, must cover the floor, a new sponsored reserve and the fee. The daily cap must not be reached. Otherwise the row goes back to `pending` and the answer is `treasury_unfunded` or `daily_cap`. No other key is ever used.

**What starts a grant.** Only these, never a page render:

- sign-in, once the wallet is ready (`finishSignIn`, in `after()`);
- the wallet-setup retry (`initializeWallet`, in `after()`);
- Top up · USDC's "Check again" (`claimUsdcGrant`);
- the cron sweep, `/api/cron/usdc-grants`, every 10 minutes by Vercel Cron (`web/vercel.json`; `.github/workflows/usdc-grants.yml` is the manual fallback). It handles at most 5 wallets a run: submitted rows first, then open app rows, then wallets created since `USDC_GRANT_SINCE` that have no row.

Rows created by the backfill script (`origin = backfill`) are left to that script, which carries the owner's go: the sweep only reconciles one that is `submitted`, and never builds a new envelope for it. A backfill grant is also refused while Testnet still has a grant paid to that user in another epoch [C7]. Its runbook is `docs/operations/usdc-backfill.md`.

**Dark by default.** While `USDC_GRANT_MODE` is not `signup`, nothing new is built or submitted. Nothing is scheduled at sign-in, Top up shows no grant line, and the cron answers 204 whenever no row is `submitted`. A row that is already `submitted` is still reconciled, and only its saved envelope is ever resent, so turning grants off never strands a grant in flight [C5].

**Turning grants on** (owner go): set `USDC_GRANT_SINCE` to the moment grants start, then `USDC_GRANT_MODE=signup`, in Production only, and redeploy. Check one fresh sign-up on Horizon and in the app.

**Turning grants off:** set `USDC_GRANT_MODE=off`, or remove it, and redeploy. Submitted rows keep settling. Never delete or truncate `usdc_grants`: a paid row is the only record of a treasury payment.

**After a Testnet reset:** bump `USDC_GRANT_EPOCH`. New grants are new rows in the new epoch, and earlier rows stay as the audit trail [C7]. A row of another epoch that is still `submitted` keeps being reconciled by the sweep and before any grant to that user. A new grant for that user waits until it settles. An earlier epoch's row that retires stays `pending` in its epoch: the app builds only in the current one.

**Treasury funding** (DESIGN §1.7) is run by the owner, or by an operator with the owner's explicit OK, never by an agent.

## 4. Treasury health

The daily admin snapshot route (`/api/cron/admin-snapshot`) returns `usdcGrants` [C30]:

- `treasury`: USDC available, whether the line is authorized, XLM available, and `num_sponsoring`;
- `grants`: rows open in this epoch, rows `failed` in this epoch, and grants paid in the last 24 h.

It never includes the treasury key. A failed read is reported as `ok: false` and never fails the snapshot.

The repository is public, so the `Admin account snapshot` and `USDC grant sweep` workflow logs print pass/fail lines only. The snapshot log says whether the treasury could be read, with a warning when it could not or when a grant row is `failed`, and no figures. To see the figures, an operator calls the route with the cron secret:

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://salapi.app/api/cron/admin-snapshot | jq .usdcGrants
```

## 5. Limitations

- This is Testnet USDC only. Testnet balances have no real-world value and are wiped by a Testnet reset.
- Circle can freeze any USDC holder. A frozen treasury line stops both flows with `treasury_unfunded`.
- Referral qualification uses the current market estimate, so a referred account's qualifying state can change with the XLM/USDC quote.
- An unknown Horizon outcome stays pending. The treasury lease is then left to expire, about 3 minutes, so nothing else is built on the same sequence meanwhile.
- A wallet whose custodial key cannot be decrypted keeps a `pending` row. Each sweep tries it again and then moves it to the back of the queue (`updated_at`), so it never blocks other wallets.
- Local development has no treasury, so both paths stay unavailable there.
