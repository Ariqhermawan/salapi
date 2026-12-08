# USDC migration: handoff context

Read this first if you are picking up the USDC migration (a person or a new Claude session).
Last updated 7 Dec 2026, afternoon WIB (after PR #237). Update the "Where it stands" and "Next" sections as gates pass.

## Where things are

| What | Where |
|---|---|
| Design (architecture, PRs, runbook §3, gates §4, risks §5, owner questions §6) | [`DESIGN.md`](DESIGN.md) |
| Review folded into the design as `[C1]`–`[C31]` | [`CRITIQUE.md`](CRITIQUE.md) |
| Gate status table | [`README.md`](README.md) |
| Backfill runbook (G4.5) | [`../operations/usdc-backfill.md`](../operations/usdc-backfill.md) |
| Grant mechanics | [`../operations/referral-testnet-rewards.md`](../operations/referral-testnet-rewards.md) §3 |
| Network fee sponsorship (Salapi pays users' network fees and new wallets start with 0 XLM; `NETWORK_FEE_SPONSOR_MODE` on in Production since 8 Dec 2026) | [`FEE-SPONSORSHIP.md`](FEE-SPONSORSHIP.md) |
| Contract ids, deploy and TTL evidence | [`../operations/deployments.md`](../operations/deployments.md) |
| How to work in this repo (rules, CI, PR flow) | [`../../CLAUDE.md`](../../CLAUDE.md) |
| Original working folder (supporting notes `contracts.md`, `money.md`, `reads.md`, `provision.md`, `tests.md`, deploy logs, specs) | Farrel's machine: `~/Documents/Job/salapi-r2/_work/usdc/` (not in the repo) |

The claude.ai artifact "Salapi USDC Migration Plan" named at the top of DESIGN.md is not reachable from Farrel's
account. DESIGN.md carries its content.

## Key facts

- Testnet only. USDC is Circle Testnet USDC, SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
- USDC deployments, pinned in code (`web/lib/server/stellar.ts`), never chosen by env:
  - Disaster Vault v4 · USDC `CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75` (registry `usdc-v4`)
  - Cause Campaign v2 · USDC `CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH` (route prefix `v3`)
- XLM deployments become read-only archives at the flip: Cause v2 `CABBME…RD6Z`, Vault v4 `CB76…C4VK`, D4 `CC6D7P…37FU`,
  Cause v1 `CBXKHS…C2WD`. Refund, release, proof and history must keep working there.
- The switch: `SALAPI_USDC_ROLLOUT` = `off` (default) · `preview` (only ids in `SALAPI_USDC_ROLLOUT_OWNERS`) ·
  `default` (the flip). Code: `web/lib/server/usdcRollout.ts`. Grants: `USDC_GRANT_MODE` and the other `USDC_GRANT_*`.
  All Vercel **Production** only; redeploy after each change. Values in DESIGN.md §3.7.
- Rollback is an env change plus a redeploy of the current build, never Vercel Instant Rollback past PR-06 (DESIGN §3.7).

## Where it stands (7 Dec 2026)

- `origin/main` includes [#239](https://github.com/Ariqhermawan/salapi/pull/239) (no XLM except the network fee once a viewer is on USDC, incl. after the flip). Merged earlier: PR-01 to PR-17b, the seed tool [#232](https://github.com/Ariqhermawan/salapi/pull/232),
  the unpause tool [#234](https://github.com/Ariqhermawan/salapi/pull/234), the G3 step tool
  [#236](https://github.com/Ariqhermawan/salapi/pull/236) (`web/scripts/usdc-g3-steps.mts`: `enable-usdc`, `vault-payout`)
  and [#237](https://github.com/Ariqhermawan/salapi/pull/237): a USDC viewer sees earlier XLM movements in dollars at the
  time only, and a v3 gift reads "Donated · <cause>". Checked on salapi.app as @jamamam and as a guest.
- **Owner decisions (Farrel, 7 Dec; Ariq agreed to all, as relayed by Farrel):**
  - No XLM amount or price on any screen; XLM appears only as the network fee. PR #237 did this for USDC viewers; a
    follow-up PR covers what still shows XLM after the flip (old vault Activity tab, legacy cause pages, catalog cards,
    Home Prices row).
  - No per-user owner list beyond G3: everyone moves to USDC with the flip (`default`). A database-backed owner list was
    considered and dropped (it would make `usdcForUser` async across ~15 money-path call sites for a short phase).
  - Ariq gave the go for G4.5 (grants, then the backfill) and G5. Env changes stay with Ariq and Farrel; the backfill was
    run by the agent on Farrel's OK (see "Backfill done").
- **Flipped to `default` on 7 Dec** (Farrel and Ariq set `SALAPI_USDC_ROLLOUT=default` and redeployed, about 08:00 UTC;
  build `2ec9b57`). Checked the same day:
  - Guest at 375 px: `/causes` shows every amount in USDC; v3 causes 1-12 sit first in each category, the XLM copies
    v2-42..66 still show (as "≈ … USDC, market estimate") until they are unlisted, and their pages read "Legacy cause … takes
    no new donations". The Trending carousel still picks XLM copies (v2-61, v2-66, v2-64) because they have raised more;
    unlisting fixes that. `/vault` is the USDC vault ($1.60, payout of $0.40 listed).
  - Signed in as @salapiapp2: Home "100.00 USDC" with "9,998.99 XLM for network fees" as the only XLM; Send says the fee is
    paid in XLM; Vault and You show no XLM.
  - Gap: Activity labels the grant "Received from Stellar wallet" and shows the Friendbot XLM as "Top up from Stellar
    wallet · Value unavailable". Needs a follow-up fix.
  - E2E on salapi.app (workflow_dispatch, head `2ec9b57`):
    [run 47779240700](https://github.com/Ariqhermawan/salapi/actions/runs/47779240700) passed.
- **Treasury refilled, 7 Dec** (Farrel's ask): +10,000 USDC, now 15,200 USDC and 9,329 XLM (about 150 grants). No treasury
  key was used: a throwaway Testnet account (Friendbot) bought USDC through the Testnet XLM/USDC pool with
  `pathPaymentStrictReceive` (10 × 1,000 USDC, 0.413 XLM per USDC), paid the treasury
  [cbed2dc7…](https://stellar.expert/explorer/testnet/tx/cbed2dc71b2518f65203eb993566f8d4572267db5bc2e4e1764ee147cd6caeca),
  then removed its trustline and merged into the treasury
  [8d9d4b53…](https://stellar.expert/explorer/testnet/tx/8d9d4b53154946c879e1c562eb1637e05b96711d00186a5f3a7f48e796b3a961).
  Refill the same way next time.
- **After the flip, 7 Dec:** [#243](https://github.com/Ariqhermawan/salapi/pull/243) labels the grant "Welcome USDC · from
  Salapi" and hides the Friendbot XLM row for USDC viewers; [#244](https://github.com/Ariqhermawan/salapi/pull/244) removes
  the XLM network-fee text for USDC viewers (low fee balance now says "Network fees are running low. Contact Salapi
  support."). Checked on salapi.app as @salapiapp2 (build `3ba84ab`, deployed E2E green). Still mentioning XLM: the notes
  under the Activity list, Learn articles, and the admin activity view.
- **Backfill done (G4.5 step 2), 7 Dec:** `backfill-usdc-grants.mts --apply` in batches of 20 paid 107 existing wallets
  100 USDC each; each tx was checked on Horizon (one payment of exactly 100 USDC, successful), 0 bad. Four batches
  stopped on a transient "unavailable" (RPC/Horizon/database); each time the row was still `pending`, attempt 0, no tx and
  no USDC on chain, and the next batch from the printed cursor paid it. Run by the agent with Farrel's OK (Ariq agreed),
  with `web/.env.backfill` written by Farrel and never read; the file was deleted after. Treasury after: 5,200 USDC and
  3,407.44 XLM, so about 50 more grants before a refill (swap XLM for USDC on the Testnet DEX, owner's job).
  This note first said 108: that count took in @salapiapp2's sign-up grant. On 8 Dec the database and Horizon both
  showed 109 payments of 100 USDC from the treasury to 109 wallets: 107 backfill, 1 sign-up, 1 sweep.
- **Sign-up grants are on** since 7 Dec (G4.5 step 1): `USDC_GRANT_MODE=signup`, `USDC_GRANT_SINCE=2026-12-07T06:45:00Z`,
  `USDC_GRANT_EPOCH=1`, `USDC_GRANT_DAILY_CAP=200`, `USDC_GRANT_TREASURY_MIN_XLM=50` (Production).
  - Lesson: SINCE was first set to `08:00:00Z` (meant as local time), so a 07:01 UTC sign-up was silently "not
    eligible" (no `usdc_grants` row at all). It was moved back to when grants went live, and the sweep paid that
    sign-up at 09:43 UTC. SINCE is always UTC with `Z`.
  - Checked with a fresh sign-up, @salapiapp2 `GALOFV…D5K7`: row `paid`, `origin signup`, `with_trustline true`; one
    transaction [d1bc1b03…](https://stellar.expert/explorer/testnet/tx/d1bc1b033f1cf0c1eb1cdb2eaa8398f68a3aa9064dc5370b28b3e20caa169512)
    opened the USDC trustline sponsored by the treasury and paid 100 USDC, 10 s after the account was created.
  - Two earlier test sign-ups with salapiapp@gmail.com (@salapiapp, @salapiapps) were deleted from Supabase Auth on
    Farrel's OK; their Friendbot wallets stay on chain, keys gone.
- **Production is in `preview`** since 7 Dec (~03:40 UTC): `SALAPI_USDC_ROLLOUT=preview`, owners @ariqhermawan and
  @jamamam (grants: see above). Checked: @jamamam sees the USDC vault; a guest still sees the XLM vault and the XLM catalog.
- Read-only verify (`web/scripts/verify-usdc-deployments.mts`) on 7 Dec: 30 PASS, 0 FAIL.
- Treasury `GBZMVF…XIQDPE` is **funded**: 16,000 USDC and 3,458.95 XLM (Horizon, 7 Dec).
- USDC vault is **unpaused** (epoch 1, proposal #1 executed 7 Dec). Its guardians are the load-test accounts @qa_dini_d6ed4b (`GCKPTUOI…`),
  @qa_carlo_818aa1 (`GAYGDYJR…`) and @qa_bea_8bdddc (`GCCQUSAR…`), each with ~9,999 XLM for fees. Nobody on the team
  holds their passwords, so `web/scripts/vault-usdc-unpause.mts` runs the app's own guardian actions with their
  custodial wallets (propose, approve ×2, execute: the contract does not count the proposer as an approval).
  Run on 7 Dec by the agent with Farrel's OK: propose
  [c2466395…](https://stellar.expert/explorer/testnet/tx/c24663958e66dad579ef8d6907d217e78a2d9fe75a8d87b2b569d7eb14465d61),
  approvals [18beee30…](https://stellar.expert/explorer/testnet/tx/18beee30ebf8c3a28242c4444179fa928fca3598c50a437becc72725d8548a12)
  and [de4b3904…](https://stellar.expert/explorer/testnet/tx/de4b39046ad3576bca9619ba68a104226e9b35857c28b0c8656ed5a0bf3f2461),
  execute [b9295149…](https://stellar.expert/explorer/testnet/tx/b9295149d1eee0383ce607d1aec7b006fa109e2242ed58b1a5075ae43d2deec7).
- TTLs extended on 7 Dec to ledger ~8.11M (about mid-April 2027) for both USDC deployments and the four XLM archives.
  Evidence in `deployments.md`. Extend again before then; a fresh Friendbot account can pay, no privilege needed.
- **G4 seed done** (7 Dec, run `usdc-9ab022f2`, by the agent with Farrel's OK): v3 campaigns 1-12, one per photo cause, each by
  its organizer below; a second dry run reads all 12 as already published. Log: `web/scripts/seed/seed-log-usdc.json` on
  Farrel's machine (gitignored). Run before G3 finished, on Farrel's call, so owners have causes to donate to.
  v3 causes reach the catalog only at `default` (CDN-shared); in preview an owner opens `/cause/v3-<n>`.
  - Owner decisions (Farrel, 7 Dec), superseding DESIGN PR-16's lists:
    - 12 v3 causes, one per photo cause, with no "example" label.
    - Each cause's organizer is the simulation account of its v2-55..66 XLM copy (`USDC_ORGANIZERS` in `web/scripts/seed/plan.ts`).
    - After flip + 72 h, `--unlist-xlm-copies` hides **v2-42..66** (25, including history cause v2-54). v2-6..41 were already unlisted on 4 Dec.
  - None of the 12 organizers has a USDC trustline yet: this blocks only a later release, not create or donate.
  - `seed-cause-history.mts` and the donation boost are left out of PR-16 (DESIGN R20).
    - Note: local logs on Farrel's machine show both already ran on Cause v2 XLM (history cause v2-54; boosted donations
      on v2-42..53).
- Owner ids: `bc8416bc-4ddf-4055-b849-e735ba28b5cf` (@ariqhermawan), `7175a32f-0dbc-4ac3-96cf-b95f1f5fead6` (@jamamam).
  Ratings need at least 3 donor owners: add the team's own test accounts, never real users.
- Enable USDC lives on Top up (`/topup?method=usdc-faucet&cur=usdc`), not `/receive`. The Circle faucet
  (faucet.circle.com → Stellar Testnet) sends 20 USDC per 2 h.
- @jamamam's wallet `GBNLHGO5…C47SAT` is also the fee wallet, so its USDC balance mixes test money and platform fees.
- **G3 so far (7 Dec, @jamamam, all checked on chain):**
  - faucet 20 USDC in;
  - Send $2 to @ariqhermawan (no trustline) refused with "can't receive USDC yet", nothing signed;
  - vault contribute $2: [ca4f451d…](https://stellar.expert/explorer/testnet/tx/ca4f451d39ef555a828e42f0f80f8c000ff41a9928d40108ea1f60a04ba9e5de),
    vault 2.0000000 USDC, fee in XLM;
  - donate $2 to v3-1: [c43b79f7…](https://stellar.expert/explorer/testnet/tx/c43b79f787c7bd3245ca251c39ccc0705fc72ef8430471b539fd48773cd4e02c),
    split 1.96 / 0.02 vault / 0.02 platform, fees held per stage until release.
  - Send $1 to @adityapratama (trustlined): [8dde3b89…](https://stellar.expert/explorer/testnet/tx/8dde3b89ba433de0a7f9e201e98a5b168b52558898aae1f0fc3e0892add5bae6).
  - `usdc-g3-steps.mts enable-usdc` (agent, Farrel's OK) for @ekofirmanto, @intanlestari and @adityapratama, through the
    app's `enableWalletUsdc`.
  - Vault payout `relief-2026-12-07` to @ekofirmanto and @intanlestari (`usdc-g3-steps.mts vault-payout`, agent,
    Farrel's OK): assign [2a1d4325…](https://stellar.expert/explorer/testnet/tx/2a1d4325ec0924f6a60bb9ff6108c9bdbf90d8506fbdc2441c286d94190fad2f),
    executed [c23f59c7…](https://stellar.expert/explorer/testnet/tx/c23f59c719e958a7c634ca89b8bc70c83ef28f78387ad8cb5f5ca1bc050d5ac5),
    both partners accepted, release proposed, approved ×2, executed after the 20-ledger timelock
    [ebe67c1f…](https://stellar.expert/explorer/testnet/tx/ebe67c1ffbedcfc1763f53a2e9eaf7b464b3199f1e078bd253373fd815402a43):
    0.2 USDC each, vault 2.0 → 1.6 USDC.
  - **Still open:** 3 donor ratings and `release_testnet` (donor owners so far: @jamamam; @juniarorafi
    `e7b83d64-8b6b-45bb-8d97-0649cce1c644` is Farrel's second account and is not yet in the owners list), refund after
    deadline, the negative release, and the sign-up grant. If the flip goes first, these are recorded as not verified,
    and the ratings and release can be done on v3 by any donor after the flip.
  - Known label gap: the Circle faucet top-up reads "Received from Stellar wallet". The sender `GAYF33NN…CMHKU` also
    forwards USDC elsewhere, so it is not safe to map it as a top-up.
- Supabase org (Free plan) is over quota: cached egress 14.46 / 5 GB, another metric 1.45 / 1 GB. Supabase restricts
  the project from 3 Jan 2027 unless usage drops or the plan is upgraded. Billing is Ariq's call.

## Next, in order (DESIGN §4)

| Step | Who | How |
|---|---|---|
| Preview env | Ariq (Vercel access) | Values under "Where it stands", Production only, redeploy. More ids: `select string_agg(user_id::text, ',' order by username) from public.wallets where username in (...)` in the Supabase SQL editor |
| Finish G3 | @ariqhermawan (Enable USDC, faucet) plus a third donor owner; agent drives and verifies | The open items under "Where it stands" |
| After 72 h stable: unlist the XLM copies v2-42..66, PR-19 remove CoinGecko | Farrel runs, agent verifies | `--unlist-xlm-copies --execute --network testnet --flipped-at <ISO>`; DESIGN Addendum |

## Rules that do not bend

- An agent never holds or types the treasury secret, `WALLET_ENC_KEY`, or a guardian's key, and never funds the
  treasury. Recorded exceptions (Farrel, 7 Dec, Ariq agreed): an agent ran `vault-usdc-unpause.mts --execute`,
  `seed-cause-v2.mts --deployment v3 --execute` and `usdc-g3-steps.mts` with `--env-file=.env.local`, and the G4.5
  backfill with `web/.env.backfill` that Farrel wrote, never reading either file. Anything else that loads the custody
  key or the treasury needs a new explicit OK.
- Ask Ariq before Production data migrations, new contract deployments or authority changes (`CLAUDE.md` §0).
- Never report a simulated or sandbox result as real; never generate cause history, ratings or proof.
