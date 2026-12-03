# Arisan v4.2 Testnet acceptance checkpoint

**Recorded:** 1 December 2026 (Jakarta)  
**Network:** Stellar Testnet  
**Scope:** isolated contract-level QA with four fresh disposable Testnet wallets. No existing participant wallet or hosted account was used.

## Deployment

| Item | Verified value |
| --- | --- |
| Contract | [`CA4AUVG4X6MO7BIIFF654AFI2T4A6TXKVRVVJ6DOYBZEUKYLHP4FZ5II`](https://stellar.expert/explorer/testnet/contract/CA4AUVG4X6MO7BIIFF654AFI2T4A6TXKVRVVJ6DOYBZEUKYLHP4FZ5II) |
| WASM hash | `a9fa990ad21cfdbf980fc89952c6a9492f7eddbcbd9eba2bbd3bacd83ea50021` |
| Constructor token | Testnet XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| `v42_draw_version()` | `1` |
| `prototype_rooms_version()` | `2` |
| `scheduled_only()` | `false` |

The constructor pinned the XLM SAC atomically. The public Testnet transactions
reported success at these ledgers:

| Step | Ledger | Transaction |
| --- | ---: | --- |
| WASM upload | 6007715 | [`aa558052…8fc5587`](https://stellar.expert/explorer/testnet/tx/aa558052cea5349e6d8c04417fdcf7ab31c4b4b626cf9261d77c46a898fc5587) |
| Constructor deployment | 6007736 | [`9cd33491…4fa5bdb`](https://stellar.expert/explorer/testnet/tx/9cd3349118ca2e8b59a24c4a549126a6ebb5ae3188c004bff3b177d154fa5bdb) |

## Draw and release

Room 1 used four funded QA members, weekly cadence, and the contract minimum
share of 89,230,769 stroops (8.9230769 XLM). Each member prefunded four shares
(356,923,076 stroops); total initial escrow was 1,427,692,304 stroops. The
configured draw timestamp was 1,796,062,744.

| Step | Ledger | Transaction |
| --- | ---: | --- |
| Create room | 6007773 | [`6757b562…b8a87c3`](https://stellar.expert/explorer/testnet/tx/6757b56290ca7971fcc1e6e3968b21571fd4b0639dc53595b17b3d807b8a87c3) |
| Member 1 joins and prefunds | 6007780 | [`0ffbda4c…1e82515`](https://stellar.expert/explorer/testnet/tx/0ffbda4c7241dc104684d341e3fb3375ce80ad42283a32235a46ba2eb1e82515) |
| Member 2 joins and prefunds | 6007782 | [`261693f7…df1a886`](https://stellar.expert/explorer/testnet/tx/261693f736868cec2798a5a44f86bc6c584665cfcfb5b3e6a574d083adf1a886) |
| Member 3 joins and prefunds | 6007784 | [`f2ee5834…b020db6e`](https://stellar.expert/explorer/testnet/tx/f2ee5834f09d4d312233fca50e988ca10abe8330f6fd969f6a07bd7bb020db6e) |
| Host starts room | 6007787 | [`239cb01a…aafcc999`](https://stellar.expert/explorer/testnet/tx/239cb01a654afb1ab26e9092b705124b643d49b4cc9e946b77ddd193aafcc999) |
| Non-master signer 1 commits | 6007826 | [`e5dcdf70…2993973a`](https://stellar.expert/explorer/testnet/tx/e5dcdf707a74b6e1d107e7665799766f6da67f049173ef49f60feb482993973a) |
| Non-master signer 2 commits | 6007827 | [`fb50dad0…362e27be`](https://stellar.expert/explorer/testnet/tx/fb50dad0413e28c6eefbd37c89d6a3252da6855a2abc994794326705362e27be) |
| Draw records held winner | 6007836 | [`b2e586f1…fc71d8afa`](https://stellar.expert/explorer/testnet/tx/b2e586f1fcaa9f00e4996b15c5acfdd8ce468ddfe5703c12a5d825ffc71d8afa) |
| Separate Release pays held winner | 6007857 | [`e7783fe1…04806e454`](https://stellar.expert/explorer/testnet/tx/e7783fe1662244c374bbc7b6c7fdf0bd03ff38cc7cf7bce523014e604806e454) |

The held receipt and per-round receipt both reported four eligible members,
selected index `0`, two signers, two revealed inputs and the same winner. A local
verification recomputed each commitment from its matching reveal, the eligible
roster hash, entropy hash, rejection-sampled selection index, and winner address
from the public receipt. The receipt hashes were:

- `eligible_hash`: `d6c50ab6a06003a0f790d0f8cd6471633ee2e48a1c86e8652483c200af9b6e0a`
- `entropy_hash`: `d1fe9872a26bba82a9b5a791e6c26676a13d31a5f986d01c62169fa649faac8b`

After Release, room 1 was `Active` at round 2, the round-1 receipt remained
queryable, and the winner was marked paid. Both the contract's XLM SAC balance
and `funding_state().pooled` were 1,070,769,228 stroops, exactly three unwon
allocations. The separate Release transfer was 356,923,076 stroops. Revealed
preimage files and local transaction logs were removed after verification.

## Fairness and custody limit

The signing action creates a commitment, while the server stores each preimage
encrypted. The managed backend can decrypt all signed preimages before Draw,
calculate the exact winner, and selectively delay or withhold Draw. The contract
validates that each supplied preimage matches its signed commitment and records
the fixed roster, entropy hash, selected index and winner, so the completed
selection can be checked from the public receipt. This proves consistency of
the committed inputs and on-chain result; it does **not** make the draw
independently unbiased. Product copy discloses this custodial trust assumption.

## Remaining application acceptance

This checkpoint used direct Stellar CLI signatures from the isolated QA
wallets. It does not verify production Supabase authentication, the web action's
encrypted-secret creation/read path, or browser receipt display against this
fresh contract. Before that hosted run, confirm the Vercel deployment uses
`ARISAN_ROOMS_V42_CONTRACT` set to the contract above and has the required
Supabase URL, anon key, service-role key, and `WALLET_ENC_KEY`. Provision
dedicated QA Supabase accounts and saved-wallet rows bound to controlled QA
wallets; do not substitute a real participant account. Then run an authenticated
browser flow and verify the public held and released receipt from the UI.

The existing local UI fixture covers normal and seven-day away-master quorum
flows; it is action-mocked and is not evidence of the hosted action path.

## Local verification

- `cargo test --locked -p arisan-rooms` — 71 passed.
- `cargo build --locked -p arisan-rooms --target wasm32-unknown-unknown --release --features production-cadences` — passed.
- `npm run verify:arisan-v42-abi` — passed; zero RPC reads or transaction submissions.
- `npm run test:arisan` — 118 passed.
- `npm run test:arisan-scheduled` — 99 passed.
- `E2E_BASE_URL=http://localhost:4847 npx playwright test e2e/arisan-v42-flow.spec.ts --reporter=line --workers=1` — 2 passed.
- `npx tsc --noEmit` — passed.
- `npm run lint` — 0 errors and 77 existing warnings.
