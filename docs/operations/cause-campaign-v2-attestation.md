# Cause Campaign v2 Testnet payout

Cause v2 is deployed on Stellar Testnet and pinned as the app contract. Legacy
`CAUSE_CAMPAIGN_V2_CONTRACT_ID` environment values are ignored so they cannot
select an older v2 deployment without the Testnet payout method. V1 remains
separately addressable; its contract, balances, and refund path are unchanged.

| Item | Value |
|---|---|
| Contract | [`CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z`](https://stellar.expert/explorer/testnet/contract/CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z) |
| Version | 2 |
| WASM SHA-256 | `5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851` |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| WASM upload transaction | [`da47667677c200218b54dabd49bf9a2ffbfad2e81bf1e1fe09aa39f765b06f33`](https://stellar.expert/explorer/testnet/tx/da47667677c200218b54dabd49bf9a2ffbfad2e81bf1e1fe09aa39f765b06f33) |
| Deployment transaction | [`3bc0147799c3172c5d72d26ffd20124dba229dabea7e01247b844365bc8047e7`](https://stellar.expert/explorer/testnet/tx/3bc0147799c3172c5d72d26ffd20124dba229dabea7e01247b844365bc8047e7) |

## Payout paths

`release(id, attestation, signature)` remains available for a KYC pass signed
by the immutable attestor key. This path requires
`CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET`, which must match the contract's pinned
public key. Didit runs the identity check (see [production-settings.md](production-settings.md));
do not configure a real KYC claim path with a Sandbox credential.

For this Testnet release, an organizer can explicitly select the Testnet-only
waiver in the claim review. `release_testnet(id)` accepts only Stellar Testnet,
requires organizer authorization, an approved proof and three distinct donor
ratings, and records the waiver separately from `kyc_passed`. It transfers the
stage's beneficiary amount and fixed fee shares atomically. It does not verify
identity and is not valid for Mainnet. Do not present this waiver as KYC.

The waiver checkbox is unchecked by default. A claim proceeds only after the
organizer selects it and confirms the Testnet transaction. The app reads back
the release and waiver records before showing a confirmed receipt.

## Verified Testnet flow

[Cause v2 Testnet payout evidence](../evidence/cause-v2-testnet-payout-20261201.md)
records the exact campaign, proof, ratings, Testnet waiver, balance changes,
and transaction hashes. Campaign 3 was funded by three distinct wallets,
received an approved proof and three ratings, then released 2,790,000 stroops
to the beneficiary. The contract atomically transferred 30,000 stroops each
to the vault and Salapi and 150,000 stroops to the organizer. The final state
was `Released` with zero escrow. The `kyc_passed` record remained empty.

All amounts and wallets in that acceptance run are disposable Testnet QA;
XLM from Friendbot has no real-world value. The run verifies the contract payout
path, not hosted Supabase session behavior or a real-world payout partner.

## Contract behavior and refund boundary

The contract retains the v1 campaign accounting model: staged allocations,
fixed fee destinations, donor proof review, and gross refunds for unreleased
stages. Three distinct donor ratings unlock an approved payout stage. The
30-day KYC window remains the limit for refunds: if there is no on-time KYC
pass or Testnet waiver, unreleased gross allocations become refundable. A
released stage remains final. Existing v1 escrow is not migrated or moved.

`rate.comment_hash` is `Option<BytesN<32>>`; Soroban `None` is encoded as
`SCV_VOID`, not an empty vector. The app now uses the correct encoding for both
prepared and confirmed rating calls.

The Rust contract suite covers successful Testnet payout, fee transfers,
required proof and ratings, organizer authorization, Mainnet rejection, and the
refund deadline. The contract has not had an independent security audit.
