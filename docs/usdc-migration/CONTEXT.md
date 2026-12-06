# USDC migration: handoff context

Read this first if you are picking up the USDC migration (a person or a new Claude session).
Last updated 7 Dec 2026, night WIB. Update the "Where it stands" and "Next" sections as gates pass.

## Where things are

| What | Where |
|---|---|
| Design (architecture, PRs, runbook §3, gates §4, risks §5, owner questions §6) | [`DESIGN.md`](DESIGN.md) |
| Review folded into the design as `[C1]`–`[C31]` | [`CRITIQUE.md`](CRITIQUE.md) |
| Gate status table | [`README.md`](README.md) |
| Backfill runbook (G4.5) | [`../operations/usdc-backfill.md`](../operations/usdc-backfill.md) |
| Grant mechanics | [`../operations/referral-testnet-rewards.md`](../operations/referral-testnet-rewards.md) §3 |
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

- `origin/main` = `d7957c2`. Merged: PR-01 to PR-17b, all dark (`SALAPI_USDC_ROLLOUT` unset). PR-16 tool merged as
  [#232](https://github.com/Ariqhermawan/salapi/pull/232), docs as [#231](https://github.com/Ariqhermawan/salapi/pull/231).
- Read-only verify (`web/scripts/verify-usdc-deployments.mts`) on 7 Dec: 30 PASS, 0 FAIL.
- Treasury `GBZMVF…XIQDPE` is **funded**: 16,000 USDC and 3,458.95 XLM (Horizon, 7 Dec).
- USDC vault is **paused**, balance 0. Its guardians are the load-test accounts @qa_dini_d6ed4b (`GCKPTUOI…`),
  @qa_carlo_818aa1 (`GAYGDYJR…`) and @qa_bea_8bdddc (`GCCQUSAR…`), each with ~9,999 XLM for fees. Nobody on the team
  holds their passwords, so `web/scripts/vault-usdc-unpause.mts` runs the app's own guardian actions with their
  custodial wallets (propose, approve ×2, execute: the contract does not count the proposer as an approval).
  Dry run on 7 Dec: the contract accepts `propose(Unpause)` from @qa_dini_d6ed4b. Cause v3 `NextId` 1 (no USDC cause yet). Preview has never run in Production.
- TTLs extended on 7 Dec to ledger ~8.11M (about mid-April 2027) for both USDC deployments and the four XLM archives.
  Evidence in `deployments.md`. Extend again before then; a fresh Friendbot account can pay, no privilege needed.
- PR-16 tool is merged (`web/scripts/seed-cause-v2.mts --deployment v3`). Nothing seeded yet; v3 still has 0 causes.
  - Owner decisions (Farrel, 7 Dec), superseding DESIGN PR-16's lists:
    - 12 v3 causes, one per photo cause, with no "example" label.
    - Each cause's organizer is the simulation account of its v2-55..66 XLM copy (`USDC_ORGANIZERS` in `web/scripts/seed/plan.ts`).
    - After flip + 72 h, `--unlist-xlm-copies` hides **v2-42..66** (25, including history cause v2-54). v2-6..41 were already unlisted on 4 Dec.
  - None of the 12 organizers has a USDC trustline yet: this blocks only a later release, not create or donate.
  - `seed-cause-history.mts` and the donation boost are left out of PR-16 (DESIGN R20).
    - Note: local logs on Farrel's machine show both already ran on Cause v2 XLM (history cause v2-54; boosted donations
      on v2-42..53).
- Preview owners chosen (Farrel, 7 Dec), waiting for Ariq to set Vercel Production env:
  - `SALAPI_USDC_ROLLOUT=preview`
  - `SALAPI_USDC_ROLLOUT_OWNERS=bc8416bc-4ddf-4055-b849-e735ba28b5cf,7175a32f-0dbc-4ac3-96cf-b95f1f5fead6`
    (@ariqhermawan, @jamamam). Add the team's own test donor accounts (at least 3, for ratings), never real users.
  - `USDC_GRANT_MODE=off`, then redeploy.
- Each owner then enables USDC on `/receive` and takes test USDC from the Circle faucet before donating.
- Supabase org (Free plan) is over quota: cached egress 14.46 / 5 GB, another metric 1.45 / 1 GB. Supabase restricts
  the project from 3 Jan 2027 unless usage drops or the plan is upgraded. Billing is Ariq's call.

## Next, in order (DESIGN §4)

| Step | Who | How |
|---|---|---|
| Preview env | Ariq (Vercel access) | Values under "Where it stands", Production only, redeploy. More ids: `select string_agg(user_id::text, ',' order by username) from public.wallets where username in (...)` in the Supabase SQL editor |
| Unpause the USDC vault | Farrel (needs `WALLET_ENC_KEY`) | `node --env-file=.env.local --experimental-strip-types scripts/vault-usdc-unpause.mts`, then the same with `--execute`. Resumes an open proposal; prints each tx link. (Or two guardians in `/vault?vault=usdc-v4`, DESIGN §3.5) |
| G3 preview acceptance | Team on Testnet; an agent can verify on chain and in the app | DESIGN §4 G3 list |
| G4 seed run | Farrel (needs `SUPABASE_SERVICE_ROLE_KEY` and `WALLET_ENC_KEY`) | Dry run, then `--deployment v3 --execute --network testnet` (PR #232 "Production steps") |
| G4.5 grants, then backfill | Operator with Ariq's dated go (Q5) | `usdc-backfill.md`; never from an agent session |
| G5 flip, PR-18 docs | Farrel or Ariq flips; agent verifies and writes PR-18 | DESIGN §3.7 and §4 |
| After 72 h stable: unlist the XLM copies v2-42..66, PR-19 remove CoinGecko | Farrel runs, agent verifies | `--unlist-xlm-copies --execute --network testnet --flipped-at <ISO>`; DESIGN Addendum |

## Rules that do not bend

- An agent never holds or types the treasury secret, `WALLET_ENC_KEY`, or a guardian's key, and never runs the backfill
  or the treasury funding.
- Ask Ariq before Production data migrations, new contract deployments or authority changes (`CLAUDE.md` §0).
- Never report a simulated or sandbox result as real; never generate cause history, ratings or proof.
