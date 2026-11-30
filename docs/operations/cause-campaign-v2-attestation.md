# Cause Campaign v2 payout attestation

`cause-campaign-v2` is an isolated Soroban package. It copies the v1 campaign
state machine, funding, fees, staged allocation, donor review, direct escrow,
and gross-refund rules. Its only settlement change is that `release` also
requires a valid payout attestation. The existing v1 source, deployed contract,
read interface, and funds are untouched; there is no v1-to-v2 state migration.
V2 has no application adapter or deployment script and has not been deployed.
Escrow remains held directly by the V2 contract. It pays stage fees and the
beneficiary only through an attested release; the copied refund path returns
gross allocations for unreleased stages under the existing deadlines. This
clone has not had an independent security audit.

## Attestation interface

V2 pins an Ed25519 public key at construction. The key has no setter. The
organizer still authorizes `release`; the second requirement is a signature
over `PayoutAttestation`, encoded as the Soroban contract type's canonical
`ScVal` XDR:

| Field | On-chain check |
|---|---|
| `domain` | Exactly `salapi:cause:v2:payout:1` |
| `network_id` | Equals the current ledger network ID |
| `contract_id` | Equals this contract's address |
| `campaign_id` | Equals the release argument |
| `stage_index` | Equals the current stage |
| `payout_wallet` | Equals the campaign's immutable beneficiary |
| `issued_at` | Not in the future and no more than 300 seconds old |
| `expires_at` | Strictly later than now and no more than 300 seconds after issue |
| `nonce` | Nonzero and unused by this contract |

`payout_attestation_message(attestation)` returns the exact XDR bytes the
signer must sign. `release(id, attestation, signature)` repeats the contextual
checks, verifies the Ed25519 signature with the constructor-pinned key, and
reserves the nonce before the existing transfers. Nonce reservation and token
transfers are atomic. A signature failure traps in the Soroban crypto host call
and fails closed; contextual and replay failures return contract errors.

The nonce marker is retained in persistent storage with the same TTL policy as
campaign state. Its 300-second expiry also makes the exact signed message
unusable after expiry, even if its marker is later pruned. The signing service
must generate a fresh cryptographically random nonce for every attestation and
must never reuse a nonce in a newly signed message.

## KYC boundary and required integration

This contract verifies that the pinned attestor approved the exact payout
wallet. It cannot verify a Sumsub applicant or distinguish Sandbox from
production evidence. A trusted backend signer must bind the verified applicant
to that wallet and issue only after the required KYC check. Sumsub Sandbox
approvals are test evidence only and must never cause a production attestation.
Use a test-only key for Sandbox on a test deployment and a different,
production-controlled key for production; do not share key material, secrets,
or signing paths between those environments. The deterministic private key in
the Rust unit tests is a fixture and must never be used outside tests.

Before using V2, the application/backend still needs to:

1. Read V2 state and confirm the campaign is approved and the payout wallet is
   the wallet tied to the organizer's production KYC record.
2. Request a short-lived signature from the environment-specific attestor,
   binding the current network, contract, campaign, stage, and wallet.
3. Submit the signature with the organizer-authorized V2 `release` call and
   handle an expired signature by requesting a new attestation.
4. Configure and independently review production key custody, rotation by
   redeployment, audit logging, rate limits, and recovery procedures.

There is no V2 deployment, backend signer, migration, or app integration in
this change. Until those pieces exist, no V2 payout can be attested or released.
