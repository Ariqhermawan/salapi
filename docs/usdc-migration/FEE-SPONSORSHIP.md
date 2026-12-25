# Network fee sponsorship: users never hold or top up XLM

Owner request (Farrel, 7 Dec 2026): prepare for Mainnet by building, on Testnet, the model where a user's money moves in
USDC only and Salapi pays every Stellar network cost. Testnet only; nothing here touches Mainnet.

Status: built behind `NETWORK_FEE_SPONSOR_MODE`, default `off`. With `off` every path behaves exactly as before.
**On in Production since 8 Dec 2026, about 17:28 WIB** (owner decision: Testnet only, no real money at stake), with a
2.5 XLM fee cap, raised to 10 and then 100 XLM on 22 Dec 2026 (Q2). The first sponsored Send and Cause v3 donation are verified on Testnet, also from a 0 XLM
wallet (section 9).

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
| Every prepared, user-confirmed write: Send (XLM and USDC) and the organizer Tip, Cause v1/v2/v3 donate, create, edit, proof, rate, release, refund; vault contribute (USDC and XLM); Withdraw (USDC) | `submitPreparedContractCall(s)As`, `submitPreparedUsdcPaymentAs` (`web/lib/server/stellar.ts`) | fee-bump |
| Writes signed directly with the user's key: vault guardian and partner actions, D4/Circle donate, Arisan, username register/rename | `invokeAs` | fee-bump |
| Enable USDC (manual trustline) | `setupUsdcTrustlineAs` | sponsored-reserve sandwich inside a fee-bump: inner source = user; ops `begin` (source sponsor) → `changeTrust` (user) → `end` (user); inner signed by user and sponsor |
| New wallet (first sign-in, wallet-setup retry, and the 100 USDC grant when the account is missing) | `userWallet.readyBalance` (the grant through `ensureWalletAccount`) → `createSponsoredAccountAs` | sponsor-sourced sandwich: `begin` → `createAccount(startingBalance 0)` → `end` (source user); signed by sponsor and user. No Friendbot. |

Already sponsored before this change, and left as it is: the 100 USDC grant creates the USDC trustline with the
**treasury** sponsoring its reserve and paying the fee (`usdcGrants.ts`, `referral-testnet-rewards.md` §3).

### 2.2 Not sponsored (yet)

- The Cause attestor (`attest_kyc_pass`, `attest_testnet_kyc_waiver`): a server-held account; it keeps paying its own
  fee (`invokeAs(…, { sourcePays: true })`) so it never counts against a daily limit.
- The shared demo signer (`invoke`, guests) and the demo "friends": server-held Testnet accounts.
- The referral screen's own trustline step (`setupReferralUsdcTrustline`, a direct Horizon submit). Nobody can reach it:
  inviting friends is hidden since 22 Dec 2026 (Ariq's decision, `REFERRAL_HIDDEN` in `web/lib/referral.ts`), and the
  server refuses the step too. Question Q6.
- Scripts (`web/scripts/*`) and cron jobs keep their own accounts.

## 3. Configuration (server-only, Vercel Production only)

Set these **only in the Vercel Production environment**, like the grant variables. With `NETWORK_FEE_SPONSOR_MODE=on`
on a Preview or Development deployment (`VERCEL_ENV` other than `production`) every sponsored write refuses.

| Variable | Meaning | Default |
|---|---|---|
| `NETWORK_FEE_SPONSOR_MODE` | `on` sponsors. Unset or anything else is `off`. | `off` |
| `NETWORK_FEE_SPONSOR_SECRET` | The fee-sponsor account's secret. Missing or malformed: sponsorship is unavailable and writes refuse. | unset |
| `NETWORK_FEE_SPONSOR_PUBLIC` | Optional. When set, the secret must derive it. | unset |
| `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS` | Highest outer fee offered for one envelope (1 to 1,000,000,000). | `2500000` (0.25 XLM) in code. Production sets `1000000000` (100 XLM, owner decision 22 Dec 2026, evening; `100000000`, 10 XLM, that morning; `25000000`, 2.5 XLM, from 8 Dec; Q2) |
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
   for a trustline). Unreadable or short → refuse. A new account needs 1,000 XLM to stay available instead (owner
   decision, 22 Dec 2026): sign-ups stop first, and people who already have a wallet keep their fees.
4. **Daily limit, recorded before submission.** `reserve_network_fee_sponsorship` (migration
   `20261207130000_network_fee_sponsorships.sql`) takes a per-wallet advisory lock, counts that wallet's rows of the
   last 24 h and inserts `(outer_hash, inner_hash, wallet, kind, fee)`. `limited` → refuse; `existing` (same outer
   hash) → a retry of the identical envelope, not counted twice.
   The offers of one wallet's envelopes in the last 24 h, this one included, may not pass 200 XLM
   (`WALLET_DAILY_FEE_XLM`; owner decision, 22 Dec 2026, 20 XLM until that evening). Unreadable → refuse; above → the same refusal as the count.
   The figure is for Testnet and must be worked out again before Mainnet. It comes from Production's own records that
   day (693 envelopes of 105 wallets): the median offer was 0.012 XLM, the 99th percentile 0.237, the highest 0.615, and
   the most one wallet offered in 24 h was 1.726 XLM over 33 envelopes. That was at normal storage rent;
   the figure now lets two envelopes at the 100 XLM cap fit (Q2). The daily TTL keeper (its own Friendbot payer per run) and the treasury
   (grants and referral rewards, its own key and sequence) submit without the sponsor, so neither is counted. An account
   that does not exist yet when its grant runs is still created by the sponsor, as at sign-in.
5. Only then does the sponsor sign the fee-bump, and it is submitted once.

A read of step 3 or 4, or the record, that gives no answer (an error, or nothing within 4 s) is asked once more before the
write is refused; the record is safe to ask twice because of `existing`. An answer that refuses is never asked again, and
no answer never counts as a yes. At worst the check takes 16 s. Every refusal of steps 3 and 4 is in the server log
(`[fee-sponsor]`) with its reason, and in `app_error_logs` as `network_fee` unless it is the wallet's own daily limit.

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
  `app/send/(form)/page.tsx`).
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

Keys are custodial, so a user cannot close their account without Salapi. The app's Delete account (`/delete-account`)
returns the wallet's Testnet USDC to the treasury and deletes the account, but does not merge the Stellar account, so its
reserve stays locked. Before Mainnet a full close is needed (Q5): move the user's USDC out to an address they choose, remove the trustline, merge the account into the
sponsor. `revokeSponsorship` can also hand a reserve back to the user if they ever hold XLM themselves.

## 8. Mainnet notes

- **Cost per user, locked:** account 2 × 0.5 = 1 XLM + USDC trustline 0.5 XLM = **≈ 1.5 XLM per user**, returned only
  when the account is closed (section 7). 10,000 users ≈ 15,000 XLM locked.
- **Fees:** classic writes cost 100 stroops per operation (+100 for the bump). Soroban writes cost their resource fee
  (Testnet, 7 days to 8 Dec 2026: Cause v3 USDC create at most 0.082 XLM, donate 0.034, USDC vault 0.029; the
  Production cap is 100 XLM each, Q2). One wallet's envelopes offer at most 200 XLM a day (section 4); in practice
  far less (the first sponsored Send was charged 0.00074 XLM, the first v3 donation 0.0093 XLM).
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

**Done on 8 Dec 2026** (Production, Stellar Testnet):

- Step 1: the migration is applied; the table and function exist.
- Step 2: the fee-sponsor is `GB7IAQUKOYYIGSPFTVLXU7EVLTQOQ4U6G7KA7DCIRMUJUYGW4WUZRJDU`, a separate account from the
  treasury, funded with 10,000 XLM by Friendbot. The owner generated the key and pasted the secret into Vercel himself.
- Step 3: `NETWORK_FEE_SPONSOR_SECRET` and `_PUBLIC` are set, `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS=25000000`,
  `NETWORK_FEE_SPONSOR_MODE=on`, Production only (none in Preview); the Production redeploy was created at 17:27 WIB and ready at 17:28 WIB. Daily limit and floor
  stay at their defaults. The owner set the secret and public key. An agent set the mode and the cap and redeployed, as an
  exception to this section's rule made at the owner's explicit request.
- Step 4, in part. A Send of 1 USDC (outer `cfb5d80f80a2d68af9f07f311fc5064daa0e2e7ddb0f37f03578d6f8e685444a`) and a
  Cause v3 donation of 1 USDC (outer `698e081714495dccbc2098ae1dace6b49da1e99ca1342bffd2cb7faefb8c0c69`) are fee-bumps
  whose fee account is the sponsor. They were charged 7,401 and 93,333 stroops, and each has its row in
  `network_fee_sponsorships`. The signing wallet's XLM did not change, Home showed no low-fee warning, and Activity
  lists both. They came from an existing wallet that still holds XLM.
- Step 4, a new 0 XLM wallet (8 Dec 2026, 22:53 to 23:00 WIB). A new Google sign-up, @sopranos
  (`GDIATEZO5OFLY7Q6565EPOZ3R2WH2DJ23NLLZZ6G5G5TSMIIONDQQYA7`):
  - The sponsor created the account with a starting balance of 0 XLM
    (`24b583b0b8912d67b14ab1a7f584ef276ffddc18b666e58422926efe8abf093b`, 300 stroops). The sponsor's `num_sponsoring`
    went from 0 to 2, the account's 2 base reserves (1 XLM).
  - The treasury sponsored the USDC trustline and paid the 100 USDC grant
    (`5ca54e1f73f7a8830ada7a25e7c03aac27ab7c41c6ee22f0a0cede1ebd4c95e3`).
  - The username registration is a fee-bump whose fee account is the sponsor
    (`f374769a034298e5f5df26214517f867727f4ad3797a3ecf607d496b74383bfc`, 70,768 stroops).
  - A Send of 1 USDC to @ariqhermawan is a fee-bump whose fee account is the sponsor
    (`6c3b1b1e4f676d6bf111bc8e6c269c5acc409bceee94c8d54c00822f43574571`, 7,401 stroops). Review showed "Paid by
    Salapi".
  - After the Send the wallet holds 0 XLM and 99 USDC. The three sponsor envelopes each have their row in
    `network_fee_sponsorships` and show on the admin Gas fee page (`admin.salapi.app/?section=gas-fee`).
- Step 4, a v3 donation from the same 0 XLM wallet (9 Dec 2026, 01:38 WIB). @sopranos gave 1 USDC to Cause v3-5,
  anonymously. The donation is a fee-bump whose fee account is the sponsor
  (`120e59bc705a4c7e59bbc8b431d04bbd96769f6d016944df09ea89ddccb4ef07`, inner
  `76b8d7ee55a4ee3c146d552ab3536dd3280bd399a14e7c5bc1adca88b777cfb0`, ledger 6146287, 94,478 stroops). After it the
  wallet holds 0 XLM and 98 USDC, the envelope has its row in `network_fee_sponsorships`, and the cause's activity shows
  the donor as Anonymous. An earlier attempt a few minutes before (outer
  `680e23af8514a15a623378b966fccca7b3593f58a3a726918a583481106adf22`) never reached a ledger: it was confirmed 116 s into
  its 120 s review and was submitted 2 s before its time bound. Nothing moved; the sponsor was charged nothing.
- **Not yet checked:** Enable USDC (manual trustline, `setupUsdcTrustlineAs`) from a 0 XLM wallet. The sign-up
  trustline above is the treasury's grant path, not Enable USDC.
- **Closed gap (9 Dec 2026):** the 100 USDC grant path (`web/lib/server/usdcGrants.ts`, step 4) asked Friendbot when the
  wallet's account was missing on Horizon, so a wallet the grant reached before sign-in had created its account would
  start with 10,000 Testnet XLM. It now creates the account by sign-in's rule (`userWallet.ensureWalletAccount`): the
  sponsor with `on`, `unavailable` (and no faucet) when the sponsor is unusable, Friendbot only with `off`.
  @sopranos never hit the gap (the sponsor created its account at sign-in).

0 XLM wallets now exist (the first is @sopranos, 8 Dec 2026), so `off` leaves them without XLM for fees (Q3).

## 10. Open owner questions

- **Q1.** A separate fee-sponsor account (built default), or the existing treasury? **In use:** a separate account
  (section 9).
- **Q2.** Limits: daily limit 50 per wallet and sponsor floor 100 XLM. Keep? (Both run at their defaults.) **Fee cap
  decided** (Ariq, 8 Dec 2026): **2.5 XLM** (25,000,000 stroops) per envelope, set in Production through
  `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS`. This replaces the 0.25 XLM decided earlier that day, which remains the code
  default.
  - **Raised to 10 XLM** (100,000,000 stroops) in Production: owner decision 22 Dec 2026,
    Testnet only. When a contract's storage rent comes due its caller pays it, and at 2.5 XLM that write was refused
    for everyone, as tips were on 15 to 16 Dec 2026 ([contract-ttl.md](../operations/contract-ttl.md)). The code
    default stays 0.25 XLM.
  - **Raised to 100 XLM** (1,000,000,000 stroops, the most the code and `network_fee_sponsorships` accept), and one
    wallet's day from 20 to 200 XLM: owner decision 22 Dec 2026, evening, Testnet only. That day Testnet's contract state
    passed its target size, so storage rent rose about 150 times. Simulated at 20:45 WIB with no transaction sent: a donor's first
    gift to a cause up to 34 XLM, a new Cause v4 51 XLM. At 10 XLM those writes were refused. Lower both once rent is
    normal again.
  - Why it changed on 8 Dec: the history of all 806 contract calls signed by Salapi's 109 wallets (declared inner fee) showed
    username registration above 0.25 XLM in 4 of 102 calls, up to 2.0 XLM, most recently on 2 Dec. A 0 XLM user stuck
    at that point would have no way to pay. On the archived XLM Cause v2, `set_unlisted` (which the archive keeps)
    reached 0.28 to 0.29 XLM on 7 Dec and one donate (now closed) 0.28 XLM. The archive keeps refund, release, proof
    and unlist (DESIGN.md §1); no v2 refund or release has run yet, so their fee is not measured.
  - Still above the 2.5 XLM cap of 8 Dec, by declared fee: D4 donate 40.38 XLM, legacy-v4 vault contribute 26.70, Cause v2 create
    22.76, D4 refund 11.84 (charged 10.29) and Smart Savings open_goal 2.76. All but the D4 refund are on paths that
    are now closed. Under `on` a write like that is refused with nothing sent.
  - Unchanged: Cause v3 USDC create at most 0.082 XLM, donate 0.034, USDC vault 0.029 (7 days to 8 Dec).
  - Arisan is closed for good (owner decision, 8 Dec 2026), so its funding writes are out of scope.
  - The cause of the username-registration spikes is not yet known.
- **Q3.** With `on`, new wallets start with 0 XLM (no Friendbot). Legacy XLM-only flows (Arisan, D4, XLM Send, Cause
  v1/v2 XLM donate) cannot move XLM for them. **Accepted implicitly** (Ariq switched `on` on 8 Dec 2026; no separate
  written answer): new wallets start with 0 XLM.
- **Q4.** Sponsor every user-signed write (built), or only the USDC flows? **Accepted as built, implicitly** (Ariq
  switched `on` on 8 Dec 2026; no separate written answer): every user-signed write.
- **Q5.** Account closing and reserve reclaim (section 7): when, and where do a closing user's USDC go?
- **Q6.** Also sponsor the referral trustline step and the grant path's account creation? Grant path: yes (Ariq,
  9 Dec 2026), done (section 9, closed gap). The referral trustline step stays unsponsored: Ariq hid inviting friends on
  22 Dec 2026 instead. Answer it again before the screen reopens.
- **Q7.** While `on`, change the remaining XLM-fee copy (Send form note, Top up, legacy screens)? Home's low-fee
  warning and Tip's fee check were not copy but blocks for a 0 XLM wallet; both are fixed (section 6).
- **Q8.** What to tell a user who hits the daily limit (support path, or a higher limit for verified users)?
- **Q9.** Mainnet surge fee policy (section 8).
- **Q10.** With `on`, Send (Review and receipt), Cause v3 donate (form hint and Review), USDC vault contribute (fee
  hint) and the USDC organizer Tip (Review) show "Network fee · Paid by Salapi" (section 6). Keep these rows, or match the v4.2 source's fee rows exactly?
