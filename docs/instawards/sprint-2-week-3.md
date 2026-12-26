# Sprint 2 Week 3 · USDC settlement

The Dec. 10, 2026 implementation decision uses Circle USDC on Stellar Testnet for contributions, escrow, settlement and refunds. Stellar network fees use XLM. The Sprint 2 SOW specifies native XLM for settlement. Record this asset change alongside the USDC receipts in the Week 3 submission.

The settlement pilot runs on Production at [`/sprint-2/settlement`](https://salapi.app/sprint-2/settlement). Anyone can read its campaigns there without signing in; only listed accounts can act on them. It has its own immutable contract on Stellar Testnet, `CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB` ([deployment record](../operations/deployments.md)). The contract pays the organizer and Salapi treasury their individually rounded-down shares and pays the remainder to the beneficiary. Release requires two distinct configured approvals on the same proof. The funding and review boundaries use the ledger timestamp in seconds. A refund returns the entire recorded USDC contribution to the original donor.

## Run checks

```sh
cargo test --locked -p sprint2-campaign
cargo build --locked -p sprint2-campaign --release --target wasm32v1-none
cd web
npm run test:sprint2-settlement
npm run test:campaign
npx tsc --noEmit
```

## Configure the pilot

Record the written agreement on the pilot treasury, platform basis points, combined cap and approved Sprint 2 baseline. Use dedicated test identities with active Circle USDC trustlines and enough XLM for network fees. The treasury, beneficiary and organizer must be distinct.

With the approved public treasury and fee values set in your shell, build and deploy the new WASM to Testnet using a funded **Testnet identity alias**.

```sh
stellar contract deploy --network testnet --source-account "$STELLAR_TESTNET_ALIAS" \
  --wasm target/wasm32v1-none/release/sprint2_campaign.wasm -- \
  --treasury "$SPRINT2_SETTLEMENT_TREASURY" \
  --platform_fee_bps "$SPRINT2_SETTLEMENT_PLATFORM_BPS" \
  --combined_cap_bps "$SPRINT2_SETTLEMENT_CAP_BPS"
```

Read `settings` from the new contract before opening the pilot. Verify its token is the Circle Testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Set the three values above, the new ID as `SPRINT2_SETTLEMENT_CONTRACT` and the listed accounts as `SPRINT2_SETTLEMENT_OWNERS` in Production, after the migrations named in [production-settings.md](../operations/production-settings.md). A new deployment also changes `CONTRACTS.settlementPilotUsdc` in `web/lib/server/stellar.ts` to the new ID, in a PR merged before the pilot opens: the daily TTL keeper watches that ID, not the setting, and nothing compares the two. The application checks the full configuration against the on-chain settings before a review or submission.

## Hosted acceptance

1. Create a campaign with a nonzero organizer share. Record the three recipient balances, fund the campaign, submit its proof after funding closes, and approve the same hash from two separately signed-in wallets. Release and record each recipient's exact USDC delta, the release receipt, and zero recorded escrow.
2. Fund another campaign from at least two donor accounts and let the review deadline pass without quorum. Use each donor's account to claim the recorded contribution. Save the refund receipts, donor USDC deltas and final escrow. Track network fees separately in XLM.
3. Archive the deployment hash, WASM checksum, read-back settings, PR, CI and both hosted flows. Label local fixtures and hosted Testnet results separately.

The initial receipt records the owner's reviewed action and the expected transaction hash before submission. An unknown outcome keeps that hash and blocks the wallet from starting another submission in this pilot. The owner can query its status by the saved receipt. Expired-envelope recovery, result verification and restricted exports are in [Week 4](sprint-2-week-4.md).
