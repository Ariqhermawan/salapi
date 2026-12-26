# Contract TTL keeper

Status (16 Dec 2026): payer **A** chosen (a fresh Friendbot account per run; Ariq left the choice to the Orchestrator,
about 13:50 WIB). The code defaults to `report`: it reads and alerts, and moves nothing on-chain until
`CONTRACT_TTL_KEEPER_MODE=extend` is set in Vercel Production. Stellar Testnet only.

## Why

Tip failed for every user from about 15 Dec 2026 until the Orchestrator extended the router by hand on 16 Dec around
13:00 WIB. The cause is a pattern every Salapi contract shares, not a bug in Tip:

- Each contract calls `env.storage().instance().extend_ttl(100_000, 500_000)` (and the same on its persistent entries)
  inside every call. Soroban's instance `extend_ttl` extends the instance **and the WASM code**.
- Once fewer than 100,000 ledgers (about 6 days) remain, the next caller's transaction pays the rent to push both to
  500,000 ledgers. For a code entry that is 16 to 51 Testnet XLM (table below).
- The fee sponsor refuses any envelope above `NETWORK_FEE_SPONSOR_MAX_FEE_STROOPS` (100 XLM in Production, owner
  decision 22 Dec 2026, 10 XLM earlier that day; 100 XLM is also the most `web/lib/server/stellar.ts` accepts). So the write is refused, for every user, until someone extends the contract.
- An archived instance or code is worse: a user's write then auto-restores it (protocol 23), at 14 to 19 XLM.

The keeper keeps every entry a user write can reach far above the 100,000-ledger line, so the contracts' own
self-extend never runs in a user's transaction.

## Inventory (16 Dec 2026, ledger 6,275,788, about 13:30 WIB)

Read with `node --experimental-strip-types scripts/contract-ttl.mts` (from `web/`; `getLedgerEntries` and simulation
only). Testnet settings read the same day: `maxEntryTTL` 3,110,400 ledgers (about 180 days), `minPersistentTTL` 120,960
(7 days). One day is about 17,280 ledgers. "Archived" means the RPC reports `liveUntilLedgerSeq` 0.

| Contract | Role now | Instance | Code | Holds | Keeper |
|---|---|---|---|---|---|
| First tip router `CCU6V6…M5CZW` | live (Tip) until 25 Dec 2026, now replaced by `CDOLKW…D2UOF2` (same code), which the keeper watches | 173.6 d | 173.6 d (`e22f349f`) | nothing | no longer watched |
| Username registry `CDDINU…WM4G3` | live (Send by @, sign-up) | 173.6 d | 173.6 d (`c1a40a40`) | names | watched |
| Cause v2 · USDC `CAJB74…TLBH` | live (Causes) | 106.2 d | 106.2 d (`5ac646be`, shared with Cause v2 · XLM) | 2,479.31 USDC | watched + campaigns |
| Disaster Vault · USDC `CCYTNW…LIU75` | live (Vault, Tip 1%) | 106.2 d | 106.2 d (`001feb5e`, shared with Vault · XLM) | 837.55 USDC | watched + spends, proposals |
| Cause v2 · XLM `CABBME…RD6Z` | archive (refunds, payouts) | 106.2 d | shared | 627,458.83 XLM | watched |
| Disaster Vault · XLM `CB76BB…C4VK` | archive | 106.2 d | shared | 29,170.85 XLM | watched |
| D4 campaigns `CC6D7P…37FU` | archive (QA Circles, `/campaigns?id=N`) | 106.2 d | 106.2 d (`c5c8df03`) | 221,726.34 XLM | watched |
| Cause v1 `CBXKHS…C2WD` | closed, `NextId` 1 (no campaign) | archived | archived | 0 | not watched |
| D5 recurring `CDI6V4…KK24` | closed, `NextId` 1 | archived | archived | 0 | not watched |
| Scheduled Arisan `CC6FH4…EMAL` | closed for good (8 Dec) | archived | archived | 0.60 XLM | not watched |
| Arisan prototype `CAMVA5…CSTM` | closed | archived | archived | 0 | not watched |
| XLM SAC / USDC SAC | tokens (not Salapi's) | 179.9 d / 173.9 d | built in | | not watched |

Added since: Cause v3 · USDC, Cause v5 · USDC and, on 26 Dec 2026, the Sprint 2 settlement pilot `CCW7XF…4RJB`, each with its
campaigns. The pilot's instance, code and two campaigns had about 172 days left that day. `trackedContracts()` in
`web/lib/server/contractTtl.ts` is the current list. The pilot's id is pinned in `CONTRACTS`, not read from the page's setting, so the
daily route on Vercel and the manual script, which reads no setting, both watch it.

The router and registry are at 173.6 d because of the Orchestrator's manual extension on 16 Dec (to 3,000,000 ledgers,
txs `cc268bbb…` and `f0eab03c…`, paid by a one-off Friendbot account). The other live entries are still on the
7 Dec extension (`docs/operations/deployments.md`).

Data entries (same read):

- **Cause v2 · USDC campaigns** (`Campaign(1..18)`): 15 live with 5 to 25 days left, 3 archived (1, 12, 13). A
  campaign is written with the 7-day minimum TTL; if nobody touches it in its last ~1.2 days it archives.
- **Disaster Vault · USDC**: `Spends` 19.9 d; `Proposal(1..3)` archived.
- **Cause v2 · XLM** campaigns: 39 of 66 under 100,000 ledgers, most archived. **D4**: all 37 archived.
- **Usernames**: every `Name`/`Owner` entry sampled is archived, including `@sopranos`, registered on 8 Dec. The
  registry never extends anything, so each entry archives 7 days after it is written (see below).
- **Token balances held by contracts** (SAC `Balance` entries): 10 to 30 days. The SAC re-extends them on every
  transfer and restores cheaply; not watched.

## What a lapse costs a user's transaction (measured by simulation, 16 Dec 2026)

| Entry | Rent per day | Self-extend in a user write (400,000 ledgers) |
|---|---|---|
| Tip router instance + code | 0.682 XLM | **15.80 XLM** |
| Username registry instance + code | 0.138 XLM | **3.18 XLM** (if it extended; it does not) |
| Cause v2 instance + code | 1.929 XLM | **44.65 XLM** |
| Disaster Vault v4 instance + code | 2.199 XLM | **50.90 XLM** |
| D4 instance + code | 0.715 XLM | **16.56 XLM** |
| Any instance alone | 0.001–0.004 XLM | 0.02–0.08 XLM |
| One Cause v2 · USDC campaign | 0.012–0.022 XLM | 0.29–0.50 XLM |

Restores (protocol 23 auto-restore in the caller's write, or `RestoreFootprint`): a username's `Name` + `Owner`
0.0145 XLM; a campaign entry about 0.09 XLM; a call on archived Cause v1 or D5 (instance and code) 18.71 / 13.85 XLM.

So the code entries are what break features. Data entries stay far under the cap at normal rent even when they lapse; the keeper
extends them anyway so the sponsor, not the user's fee, stops paying their rent.

## Design

Files: `web/lib/contract-ttl-plan.ts` (policy, pure), `web/lib/server/contractTtl.ts` (read, restore, extend, alert),
`web/app/api/cron/contract-ttl/route.ts`, `.github/workflows/contract-ttl.yml`, `web/scripts/contract-ttl.mts`
(manual run), `web/scripts/contract-ttl.test.mts` (in `npm run test:admin`).

- **Schedule.** GitHub Actions calls `https://salapi.app/api/cron/contract-ttl` daily at 09:20 WIB with the existing
  `ARISAN_CRON_SECRET` bearer, the pattern of the other cron workflows. The route runs on Vercel, where the Telegram bot is.
- **Watched.** Instance and code of every contract in `trackedContracts()` (deduplicated: shared WASM is extended once),
  `Campaign(1..NextId-1)` of the USDC Causes and the settlement pilot, Vault · USDC `Spends` and `Proposal(1..NextId-1)`. Everything is
  enumerable from on-chain `NextId`; no database read.
- **Policy, in ledgers.** Below **2,000,000** (about 4 months) an entry is due; the keeper extends it to **3,000,000**
  past the current ledger (about 6 months, under the 3,110,400 maximum). Archived entries are restored first. Below
  **1,000,000** (about 2 months) an instance or code alerts. The test pins the contracts' own 100,000 threshold from
  the Rust sources, so the policy cannot silently drop under it.
- **Modes.** `CONTRACT_TTL_KEEPER_MODE=extend` on Vercel Production lets the route submit. Anything else, and every
  Preview or local deployment, is `report`: read, plan, alert. Nothing else changes between the two.
- **Transactions.** `RestoreFootprint` then `ExtendFootprintTTL`, 50 keys per transaction, at most 3 transactions per
  run (a backlog continues the next day). Both operations need no authority from the contract: the payer pays rent
  and gains nothing. A run is idempotent; after it the route reads back and alerts on what is still low.
- **Alerts.** Telegram (`sendTelegram`, the bot of the daily digest) when an instance or code is under 1,000,000
  ledgers, archived or missing, when a restore or extend fails, or when the ledger cannot be read. The GitHub run
  also fails (exit 1), and GitHub notifies whoever last changed the workflow's schedule. The public log shows counts only.

### Payer (A chosen, 16 Dec 2026)

| Option | Secret | Notes |
|---|---|---|
| **A. A fresh Friendbot account per run (chosen; implemented)** | none | Same method as the extensions of 7 and 16 Dec. 10,000 XLM per account against at most a few hundred per run. Its key lives only in memory for the run and is never logged. If Friendbot fails, the run fails with a Telegram alert and never falls back to another account; from the 2,000,000-ledger line there are about 58 days of daily retries before the 1,000,000 alert line and about 110 before the contracts' own 100,000. Testnet only. |
| B. A dedicated keeper account | new `CONTRACT_TTL_KEEPER_SECRET` in Vercel Production | Funded once by Friendbot (about 4 years of rent). The Mainnet shape. About 5 lines in `friendbotPayer()`. |
| C. The fee sponsor `GB7IAQ…RJDU` | existing | No new secret, but rent competes with user fees for the sponsor's balance and its key gets a new use. |

### Cost

Measured rates, so they move with the network's rent price: about **5.7 Testnet XLM a day** for all watched
instances and code (unique WASM counted once), about **170 XLM per 30 days**, plus about 0.4 XLM per live campaign per
30 days (about 7 XLM now). The first `extend` run catches up all 34 due entries: a dry `prepareTransaction` of the
keeper's exact footprints gave 0.41 XLM for the restore and 363.77 XLM for the extension. Testnet XLM has no value; a
Mainnet keeper needs option B with real XLM and a fresh measurement.

## Usernames: archived entries and how to restore them

- **Why they archive.** `contracts/username-registry` never calls `extend_ttl`, so every `Name` and `Owner` entry
  lives the network minimum (7 days) after its last write.
- **What still works.** `resolve` and `username_of` are read by simulation, which reads archived entries: Send by @
  and the home handle keep working.
- **A user's own rename or register restores what it touches.** Simulating `rename` for `@kingponzi69` and
  `@sopranos` (both archived) succeeds with protocol 23 auto-restore of the `Owner` entry, minimum resource fee
  0.0151 / 0.0147 XLM, well under the sponsor cap. This holds while the registry's instance and code stay live,
  which the keeper now watches. (Before 16 Dec they had about 2 days left; with them archived a rename would also
  have paid the code's restore.) The on-chain submission was not tested.
- **Restoring by hand** (one or many, any time):

  ```bash
  cd web
  node --experimental-strip-types scripts/contract-ttl.mts --username kingponzi69 --username sopranos            # read
  node --experimental-strip-types scripts/contract-ttl.mts --username kingponzi69 --username sopranos --execute  # restore + extend
  ```

  It restores `Name(username)` and `Owner(account)` (the owner is read from the archived `Name` entry), then extends
  them with everything else that is due, paid by a fresh Friendbot account. About 0.015 XLM per username to restore.
  A renamed account's older names stay archived aliases; they still resolve by simulation.
- **Not in the daily keeper:** the full username list lives in the database and the entries break nothing when
  archived. Add the `wallets` usernames to `watchedKeys()` if that changes.

## Rollout

1. Merge: the cron starts in `report` mode. Check the first run's Telegram and GitHub log.
2. Owner chooses the payer (A, B or C).
3. For A: set `CONTRACT_TTL_KEEPER_MODE=extend` in Vercel Production, redeploy, run the workflow by hand, and read back
   with `scripts/contract-ttl.mts`. Or run `scripts/contract-ttl.mts --execute` once from a laptop.

## Not covered

- A Testnet reset wipes every contract; no keeper helps.
- Contracts archived on purpose (Cause v1, D5, both Arisan) stay archived. Restoring one costs about 14 to 19 XLM
  (`RestoreFootprint` on its instance and code, then extend); add it to `trackedContracts()` if it comes back.
- The Arisan reminders cron has answered 503 every day since at least 14 Dec. Likely related: its keepalive refuses
  any restore and the Scheduled Arisan instance is archived. Not changed here.
