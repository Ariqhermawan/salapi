# Network fee sponsorship: users never hold or top up XLM

Owner request (Farrel, 7 Dec 2026): prepare for Mainnet by building, on Testnet, the model where a user's money moves in
USDC only and Salapi pays every Stellar network cost. Testnet only; nothing here touches Mainnet.

Status: built behind `NETWORK_FEE_SPONSOR_MODE`, default `off`. With `off` every path behaves exactly as before.

## 1. What was rejected

"Inject 0.1 XLM at sign-up and top it up when it drops to 0.05" was considered and dropped:

- injected XLM belongs to the user's account, so it can be spent or drained;
- a contract cannot watch balances by itself, so a top-up would be one more server job with its own race conditions;
- 0.1 XLM does not even cover the account's own reserve (2 base reserves = 1 XLM at today's 0.5 XLM base reserve).

## 2. The model

Two protocol features, both already on Testnet and Mainnet:

- **Fee-bump transactions (CAP-15).** The user's custodial key signs the inner transaction exactly as today: the user
  stays its source, so their sequence number, `require_auth`, Activity attribution and contract state are unchanged.
  Salapi's **fee-sponsor account** wraps it in a fee-bump and pays the fee. This works for classic and Soroban
  transactions alike; for Soroban the inner transaction's resource fee is carried into the outer fee.
- **Sponsored reserves (CAP-33).** A `beginSponsoringFutureReserves … endSponsoringFutureReserves` sandwich makes the
  sponsor pay the base reserves of what is created inside it: the new account itself (2 base reserves) and the USDC
  trustline (1 base reserve).

### 2.1 What is sponsored with `on`

| Write | Path | How |
|---|---|---|
| Every prepared, user-confirmed write: Send (XLM and USDC) and the organizer Tip, Cause v1/v2/v3 donate, create, edit, proof, rate, release, refund; vault contribute (USDC and XLM); Withdraw (XLM and USDC) | `submitPreparedContractCall(s)As`, `submitPreparedNativePaymentAs`, `submitPreparedUsdcPaymentAs` (`web/lib/server/stellar.ts`) | fee-bump |
| Writes signed directly with the user's key: vault guardian and partner actions, D4/Circle donate, Arisan, username register/rename | `invokeAs` | fee-bump |
| Enable USDC (manual trustline) | `setupUsdcTrustlineAs` | sponsored-reserve sandwich inside a fee-bump: inner source = user; ops `begin` (source sponsor) → `changeTrust` (user) → `end` (user); inner signed by user and sponsor |
| New wallet (first sign-in, wallet-setup retry) | `userWallet.readyBalance` → `createSponsoredAccountAs` | sponsor-sourced sandwich: `begin` → `createAccount(startingBalance 0)` → `end` (source user); signed by sponsor and user. No Friendbot. |

Already sponsored before this change, and left as it is: the 100 USDC grant creates the USDC trustline with the
**treasury** sponsoring its reserve and paying the fee (`usdcGrants.ts`, `referral-testnet-rewards.md` §3).

### 2.2 Not sponsored (yet)

- The Cause attestor (`attest_kyc_pass`, `attest_testnet_kyc_waiver`): a server-held account; it keeps paying its own
  fee (`invokeAs(…, { sourcePays: true })`) so it never counts against a daily limit.
- The shared demo signer (`invoke`, guests) and the demo "friends": server-held Testnet accounts.
- The referral screen's own trustline step (`setupReferralUsdcTrustline`, a direct Horizon submit). Owner question Q6.
- The grant path's Friendbot call for a wallet whose account does not exist yet (`usdcGrants.ts`, rare: sign-in creates
  the account first). Owner question Q6.
- Scripts (`web/scripts/*`) and cron jobs keep their own accounts.

## 3. Configuration (server-only, Vercel Production only)

Set these **only in the Vercel Production environment**, like the grant variables. With `NETWORK_FEE_SPONSOR_MODE=on`
on a Preview or Development deployment (`VERCEL_ENV` other than `production`) every sponsored write refuses.

| Variable | Meaning | Default |
|---|---|---|
| `NETWORK_FEE_SPONSOR_MODE` | `on` sponsors. Unset or anything else is `off`. | `off` |
| `NETWORK_FEE_SPONSOR_SECRET` | The fee-sponsor account's secret. Missing or malformed: sponsorship is unavailable and writes refuse. | unset |
| `NETWORK_FEE_SPONSOR_PUBLIC` | Optional. When set, the secret must derive it. | unset |
| `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS` | Highest outer fee offered for one envelope (1 to 100,000,000). | `2500000` (0.25 XLM, owner decision; Q2) |
| `NETWORK_FEE_SPONSOR_DAILY_LIMIT` | Sponsored envelopes per wallet in any 24 h (1 to 10,000). | `50` |
| `NETWORK_FEE_SPONSOR_MIN_XLM` | Whole XLM the sponsor keeps available above its reserve and liabilities. | `100` |

The fee-sponsor is a **separate account from the treasury** (default; owner question Q1): its key is used on every
user write, so it should hold only fee money, never USDC. Fee-bumps never use the sponsor's sequence number (the inner
transaction's sequence is the user's), so concurrent users never collide on it. Only sponsored account creation uses
the sponsor's sequence (it is the source); a collision there answers "retry wallet setup".

## 4. Policy, checked before the sponsor signs anything

Order for each envelope (`submitUserSigned` in `stellar.ts`, `authorizeSponsoredEnvelope` in
`web/lib/server/networkFeeSponsor.ts`):

1. **Switch and key.** `off` → the old path, untouched. `unavailable` → refuse.
2. **Fee cap.** The fee-bump's outer fee is deterministic: `BASE_FEE × (inner ops + 1) + inner Soroban resource fee`
   (i.e. the reviewed inner fee + 100 stroops for a one-operation write). Above `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS`
   → refuse.
3. **Sponsor floor.** Horizon: the sponsor's available XLM (native − reserve, which already counts `num_sponsoring`,
   − selling liabilities) must cover `NETWORK_FEE_SPONSOR_MIN_XLM` + this fee + any new reserves (2 for an account, 1
   for a trustline). Unreadable or short → refuse.
4. **Daily limit, recorded before submission.** `reserve_network_fee_sponsorship` (migration
   `20261207130000_network_fee_sponsorships.sql`) takes a per-wallet advisory lock, counts that wallet's rows of the
   last 24 h and inserts `(outer_hash, inner_hash, wallet, kind, fee)`. `limited` → refuse; `existing` (same outer
   hash) → a retry of the identical envelope, not counted twice.
5. Only then does the sponsor sign the fee-bump, and it is submitted once.

A refusal answers before anything is submitted, with copy that says nothing was sent:
"Salapi can't cover the network fee right now. Nothing was sent. Try again later." (or the daily-limit variant). The
fee-cap refusal, "The network fee for this transaction is higher than Salapi covers. Nothing was sent.", does not
suggest retrying: the same write costs the same fee. **There is no fallback to the user's own XLM**, ever. The old
opt-in `invokeSponsored` (`SALAPI_SPONSOR_SECRET`) fell back to the user silently; it is now a deprecated alias of
`invokeAs`.

## 5. Prepare → Confirm → Reconcile

- **Prepare** is unchanged: the user reviews the exact inner transaction and its fee. With `on` the screens show
  "Network fee · Paid by Salapi" instead of an XLM figure, and no flow checks the fee against the user's XLM.
- **Confirm.** Flows that save a recovery hash before submission (`preparedContractCallHashAs` /
  `…CallsHashAs`, Cause v1/v2/v3) now get the **fee-bump's hash** while sponsored. It is computed from the same
  deterministic fee-bump the submit builds (the inner Ed25519 signatures are deterministic too), so the saved hash is
  the submitted hash. `TxResult.hash` is that outer hash (RPC and Horizon index the transaction by it, and Activity
  and stellar.expert links use it); `TxResult.innerHash` names the user-signed transaction inside.
- **Reconcile.** A saved outer hash is read from RPC as before. If a hash RPC does not know turns out to be the inner
  hash of a fee-bump, `submittedTransactionStatus` asks Horizon (which answers `/transactions/<hash>` for either hash)
  for the outer hash and reads that; the row in `network_fee_sponsorships` keeps the same mapping. Reconcile never
  signs or submits.
- **Timeouts.** An unknown outcome stays pending on its hash and is never resubmitted before its status is known, as
  before. A second fee-bump of the same inner transaction could never land twice anyway: the inner sequence number
  allows exactly one.

## 6. UI

Only the network-fee rows change, in all four languages (en/tl/id/vi):

- Send (USDC): Review and receipt rows read "Network fee · Paid by Salapi" (`SendScreen`, flag passed by
  `app/send/page.tsx`).
- Cause v3 donate: the fee hint and the Review line (`CauseV2DonationScreen`).
- USDC vault contribute: the fee hint (`TransparencyScreen`).
- USDC organizer Tip: the fee check and the Review fee row (`TipScreen`, flag passed by
  `app/organizer/[username]/tip/page.tsx`). Before, a wallet with 0 XLM could not reach Review.
- Home: the balance card's "Network fees are running low" warning (`walletState` in `app/actions.ts` reads no XLM
  figure while sponsored, and Home warns only on a figure). Before, every new sponsored wallet (0 XLM) saw it and was
  sent to support.

The flag reaches the client as `networkFeeSponsored: true` on `/api/account/spending` (left out entirely while `off`).
Other copy that mentions XLM fees (the Send form note, Top up, legacy XLM screens) is unchanged by request; see Q7.

## 7. Reserves when an account is closed

Sponsored reserves return to the sponsor when the sponsored entry goes away:

- removing the USDC trustline (`changeTrust` limit 0, only possible at a 0 USDC balance) releases its 0.5 XLM;
- merging a sponsored account (`accountMerge`, only possible with no subentries) releases its 1 XLM, and its native
  balance (0) goes to the merge destination.

Keys are custodial, so a user cannot close their account without Salapi. No close flow exists yet. Before Mainnet one is
needed (Q5): move the user's USDC out to an address they choose, remove the trustline, merge the account into the
sponsor. `revokeSponsorship` can also hand a reserve back to the user if they ever hold XLM themselves.

## 8. Mainnet notes

- **Cost per user, locked:** account 2 × 0.5 = 1 XLM + USDC trustline 0.5 XLM = **≈ 1.5 XLM per user**, returned only
  when the account is closed (section 7). 10,000 users ≈ 15,000 XLM locked.
- **Fees:** classic writes cost 100 stroops per operation (+100 for the bump). Soroban writes cost their resource fee
  (Testnet, 7 days to 8 Dec 2026: Cause v3 USDC create at most 0.082 XLM, donate 0.034, USDC vault 0.029; the cap
  above is 0.25 XLM each). At 50 writes per user per day the cap bounds a user at 12.5 XLM/day; in practice far less.
- **Surge pricing:** the outer inclusion fee is the network minimum so the saved hash stays deterministic. Under
  Mainnet surge pricing that may not land. The fix is to read `fee_stats` once at Prepare and bake the inclusion fee
  into the inner transaction the user reviews (the outer then stays deterministic). Not built (Q9).
- **No Friendbot:** account creation is sponsor-only with `on`. Concurrent sign-ups share the sponsor's sequence; on
  Mainnet use a small pool of channel accounts as the transaction source for creation (the sponsor still sponsors).
- **Key handling:** the sponsor key is a hot key in a server environment. Keep its balance small (days of fees and
  reserves), top it up from a cold account, alert on the floor. Circle USDC on Mainnet has a different issuer.
- **RPC vs Horizon:** RPC indexes fee-bumps by the outer hash only; the inner→outer lookup uses Horizon and the
  `network_fee_sponsorships` table. If Horizon is retired, use the table.

## 9. Production steps (owner; never an agent)

1. Apply migration `web/supabase/migrations/20261207130000_network_fee_sponsorships.sql` (additive; while `off` it
   is read only for a movement the network shows as a fee-bump). Check with a read-only query that the table and function exist.
2. Create the fee-sponsor account on Testnet (a fresh keypair funded by Friendbot gives 10,000 XLM) and keep its secret
   out of chat and the repo. Funding is the owner's job.
3. In Vercel **Production only**: `NETWORK_FEE_SPONSOR_SECRET` (and optionally `NETWORK_FEE_SPONSOR_PUBLIC`); leave the
   cap, limit and floor at their defaults unless decided otherwise. Then `NETWORK_FEE_SPONSOR_MODE=on` and redeploy.
4. Verify with one Send, one v3 donation and one Enable USDC from a wallet with 0 XLM available: each transaction on
   stellar.expert shows a fee-bump whose fee account is the sponsor, and a row per envelope in
   `network_fee_sponsorships`.
5. Rollback: `NETWORK_FEE_SPONSOR_MODE=off` and redeploy. Pending hashes keep reconciling (they are outer hashes RPC
   knows). Never delete rows from `network_fee_sponsorships`: a tip sent as a fee-bump is still matched to its review
   through them (`lib/server/organizerTips.ts`), so an Anonymous tip stays anonymous after the rollback.

## 10. Open owner questions

- **Q1.** A separate fee-sponsor account (built default), or the existing treasury?
- **Q2.** Limits: daily limit 50 per wallet and sponsor floor 100 XLM. Keep? **Fee cap decided** (Ariq, 8 Dec 2026):
  0.25 XLM (2,500,000 stroops) per envelope, up from 0.1 XLM. Measured on Testnet over the 7 days to 8 Dec: Cause v3
  USDC create at most 0.082 XLM, donate 0.034, USDC vault 0.029; only archived XLM v2 writes went higher. Arisan is
  being closed for good (owner decision, 8 Dec 2026), so Arisan funding writes (their buffered resource fee adds at
  least 0.1 XLM) are out of scope for the cap.
- **Q3.** With `on`, new wallets start with 0 XLM (no Friendbot). Legacy XLM-only flows (Arisan, D4, XLM Send, Cause
  v1/v2 XLM donate) cannot move XLM for them. Acceptable after the USDC flip, or should Testnet keep Friendbot for new
  wallets and sponsor only fees?
- **Q4.** Sponsor every user-signed write (built), or only the USDC flows?
- **Q5.** Account closing and reserve reclaim (section 7): when, and where do a closing user's USDC go?
- **Q6.** Also sponsor the referral trustline step and the grant path's account creation?
- **Q7.** While `on`, change the remaining XLM-fee copy (Send form note, Top up, legacy screens)? Home's low-fee
  warning and Tip's fee check were not copy but blocks for a 0 XLM wallet; both are fixed (section 6).
- **Q8.** What to tell a user who hits the daily limit (support path, or a higher limit for verified users)?
- **Q9.** Mainnet surge fee policy (section 8).
