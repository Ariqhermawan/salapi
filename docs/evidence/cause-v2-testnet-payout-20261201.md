# Cause v2 Testnet QA evidence

Date: 2026-12-01
Network: Stellar Testnet (`Test SDF Network ; September 2015`)
Contract: `CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z`
Campaign ID: `3`
Token: native Stellar asset contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`

## ABI and `Option<BytesN<32>>`

The live contract spec reports `rate.comment_hash` as `Option<bytes_n:32>`. Stellar CLI's generated command accepts `--comment_hash null`. A no-send simulation with a nonexistent campaign reached the contract's `Missing` error (`HostError: Error(Contract, #1)`), showing argument decoding passed. On campaign 3, all three distinct-donor `rate` transactions succeeded with `--comment_hash null`; their `rated` event data displayed `"void"` for `comment_hash`, confirming `None` is represented by SCV_VOID. No `scvVec([])` value was used.

## Campaign and payout

The campaign was created with a 2,000,000-stroop net goal and 500 bps organizer fee. Three distinct donors each contributed 1,000,000 stroops. The campaign then had 3,000,000 gross escrow, 2,790,000 net funding, and 3 ratings. Proof was submitted and the stage became approved before the 30-day deadline.

`release_testnet(id: 3)` succeeded. Its events recorded a Testnet waiver and transfers of 30,000 stroops to the vault, 30,000 to Salapi, 150,000 to the organizer, and 2,790,000 to the beneficiary. Post-call reads showed campaign state `Released`, current stage `1`, escrow `0`; `testnet_kyc_waived(3, 0, beneficiary)` returned timestamp `1796066755`; `kyc_passed(beneficiary)` returned `null`. Beneficiary balance increased by exactly 2,790,000 stroops.

## Transaction hashes

- Create: `52534ef1418037e331d635b5fe50db26b7eefd58753efacec5ffc4dc7453255a`
- Donate 1: `9f00e6677279718589af295343cfb30391c276d9df6f73bc9c32845b5751f350`
- Donate 2: `2ddb89468eaf233cf6621e5d6c74e0da5d52ef2e9e417e6720e44120eb2d0766`
- Donate 3: `2f670fd4b2b2ad91f6387dd7abbdc43a00c801aa77cc2a303eeb8d4a09987ffc`
- Submit proof: `e7068027dadd98408cfab9f203d3262a7177d5cabc736a4d6f7d446eea2d9ab1`
- Rate 1 (`None`): `ac64259841d76466c6c8c20ce3d2cc3477628cfb9800ba7d16a10b0efc91415b` (fetched result: SUCCESS)
- Rate 2 (`None`): `e47b8616713e6f87e1f57cf95c12c33f1be542d307faa5923a4a0e2d2439091f`
- Rate 3 (`None`): `c47ac199c9cf1e35a5d84f41bb04389a4c430564ba95a52d125a42261eaab858`
- `release_testnet`: `2140538af5b88b4a8f5d6b87409af6407d7e0fe9fbbf86ed90c8f11178e7faba`
