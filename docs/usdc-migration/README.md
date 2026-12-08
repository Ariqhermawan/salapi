# USDC migration: design record

These are the design documents behind the `feat(usdc)` PRs (PR-01 to PR-19), copied
unchanged from the working folder where they were written on 4–5 December 2026 so the
plan is not lost with a local folder or an agent session.

- [`DESIGN.md`](DESIGN.md): target architecture, ordered PRs, deploy runbook (§3),
  rollout gates G0–G5 (§4), risks (§5) and owner questions (§6). Its opening
  "Status: design only" line describes the day it was written; current status is below.
- [`CONTEXT.md`](CONTEXT.md): handoff for whoever picks this up next (start here).
- [`CRITIQUE.md`](CRITIQUE.md): the review whose fixes are tagged `[C1]`–`[C31]` in DESIGN.md.

Operator runbooks that live elsewhere: [`../operations/usdc-backfill.md`](../operations/usdc-backfill.md)
(G4.5) and the USDC deployment record in [`../operations/deployments.md`](../operations/deployments.md).

## Status on 7 December 2026

| Gate | State |
|---|---|
| G0 owner answers Q1–Q4 | Done (used in the 4 Dec deployments) |
| G1 deploy | Done; read-back on 6 Dec: 27 PASS, 0 FAIL |
| G2 wired, dark | PR-01 to PR-15 and PR-17b merged with `SALAPI_USDC_ROLLOUT` off |
| G3 preview acceptance | In progress: faucet, Send (refused and successful), vault contribute, v3 donate and vault payout pass; ratings, cause release and refund open (CONTEXT.md) |
| G4 seed | Done 7 Dec: v3 campaigns 1-12 (run `usdc-9ab022f2`) |
| G4.5 grants and backfill | Done 7 Dec: sign-up grants on (@salapiapp2 paid); backfill paid 107 wallets, every tx checked on Horizon; the sweep paid the one sign-up that SINCE missed, so 109 wallets hold the grant (database and Horizon, 8 Dec) |
| G5 flip | Done 7 Dec (`SALAPI_USDC_ROLLOUT=default`), checked on salapi.app and by the deployed E2E; PR-19 after 72 h stable |

Update this table, not DESIGN.md, as gates pass.
