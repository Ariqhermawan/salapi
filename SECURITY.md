# Security & Design Tradeoffs

Salapi is a **testnet preview / grant-stage prototype**. It runs on the Stellar **test network**; the "pesos" and "rupiah" shown in the UI are a cosmetic display layer over valueless testnet XLM. Nothing here custodies real money. This document states the deliberate tradeoffs so they are read as conscious design, not as undiscovered bugs, and lists what must change before any mainnet / real-value deployment.

## Secrets

- All real secrets live only in gitignored files (`web/.env.local`), never committed. This was verified by a full git-history secret scan (all commits, branches, and tags) before this repo was made public: no API keys, private keys, Stellar secret seeds, or service-role keys appear anywhere in the tree or history.
- Only `web/.env.example` (placeholders) is committed.

## Custodial wallet model (crypto-invisible)

- An authenticated user (Supabase session) gets their **own** custodial testnet wallet: generated on first use, Friendbot-funded, and stored **AES-256-GCM encrypted at rest** (random IV per record, auth-tag verified on decrypt). Users never see a key or seed phrase. This is the "crypto-invisible" design.
- With no Supabase env or no session, the signer falls back to **one shared demo wallet** so the public demo works without sign-in. This is intentional, testnet-only, and not how an authenticated user's funds are handled.
- Once a user is authenticated, a failed wallet decrypt deliberately **throws** rather than silently falling back to the demo signer (which would misattribute funds).
- The demo "friends" helpers (used to animate paluwagan / arisan circles in the public demo) sign with **throwaway testnet keypairs** held only for the demo. Before any value-bearing deployment they must be gated behind a demo flag or removed.

## Randomness (arisan / lottery draw)

- The draw uses a participant **commit-reveal** protocol. Each eligible member
  first submits `SHA-256(contract || room || round || participant || secret)`;
  after the commit window closes, they reveal the 32-byte secret. The contract
  verifies every reveal, combines valid secrets in immutable roster order, and
  selects only from members who revealed. The caller never supplies a winner
  or random index.
- Commitments are bound to the contract, room, round, and participant, so a
  reveal cannot be replayed across deployments, rooms, rounds, or accounts.
  Duplicate and out-of-phase actions are rejected on-chain.
- A committer who withholds their reveal cannot win that round. However, a
  last revealer can still observe earlier reveals and choose to forfeit the
  round, so this is manipulation-resistant rather than formally unbiasable.
- If nobody reveals, a deterministic hash of immutable round context selects
  from all unwon members. This fallback is predictable by design: it preserves
  liveness and releases the prefunded pot, but it must not be presented as
  unpredictable randomness.
- A third-party VRF or threshold-randomness source remains an optional mainnet
  enhancement if formally unbiasable output is required.

## Disaster-relief vault

- Historical deployments used one admin. D3 replaces that implementation with
  exactly three immutable signers, two explicit authenticated approvals,
  a 20-ledger payout timelock starting at quorum, and a 20% rolling-24-hour
  cap evaluated against the actual balance at execution. Pause and unpause
  each need quorum; an epoch prevents replay of stale control proposals.
- Initial state is paused. Donations remain possible; payout execution is
  blocked. Missing history fails closed. No direct admin payout, signer
  rotation, public initialization, or upgrade entrypoint exists.
- The current managed-wallet service can decrypt user keys. Contract-level
  2-of-3 does not imply three independently custodied keys. Losing two keys
  freezes the vault, while two colluding signers can approve permitted payouts.
- Deployment, tests, custody limits, and the live-cutover checklist are in
  [the D3 report](docs/instawards/week-3-d3.md). Do not treat historical vault
  receipts or a disposable acceptance-test deployment as operational D3 cutover.

## Cause v5 (withdraw any time, not deployed)

- `contracts/cause-campaign-v5` lets the creator take out money at any time.
  Every take-out needs two signatures: the creator's, and a fresh attestor
  permit. The permit is valid for 5 minutes, works once, and is bound to the
  cause, its withdrawal index, the amount and the note.
- Both signatures sit on one server today. Wallets are custodial, so the
  managed-wallet service can decrypt every creator's key, and the server also
  creates each `cause_wallet`. If v5 is signed by the same server that holds
  the attestor key, a breach of that server could sign permits for every live
  v5 cause. It could then take out each remaining pool, less the 1% + 1% fees,
  to cause wallets the server also controls. It could also take the organizer
  fees and tips: `post_proof` with any hash unlocks them, and `claim_income`
  pays them to the creator key the server holds. The attestor permit adds no
  protection against that attacker.
- The attestor key is fixed per deployment and cannot be rotated. A leaked key
  stays valid until the causes move to a new deployment. A lost key stops all
  take-outs; donors still get refunds from deadline + 60 days.
- The server can stop take-outs by refusing to sign (a soft freeze). Opening
  refunds early needs an admin freeze key, which is still undecided.
- **Ariq's choice before deploy:** a separate attestor key for v5, held apart
  from the app server and the managed-wallet service, or the Cause v2/v3
  attestor key.

## Contract upgradeability

- The contracts are currently **immutable**: no `set_admin` / `transfer_admin` and no WASM upgrade entry point. A lost admin key cannot be rotated. This is an intentional simplicity/immutability tradeoff for the prototype.
- **Mainnet plan:** for value-bearing contracts, decide explicitly between (a) keeping them immutable as a security feature, or (b) adding guarded admin rotation + upgrade behind a multisig.

## Web application security

- Per-request **nonce-based CSP** with `strict-dynamic` (no `script-src 'unsafe-inline'`), plus HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict `Referrer-Policy`, and a locked-down `Permissions-Policy`. The static `/landing` route keeps its own scoped CSP.
- Every server action **re-validates input** on the server (amounts, usernames, codes) because server actions are reachable by direct POST; the client gate is never trusted.
- No `dangerouslySetInnerHTML`; all `target="_blank"` links carry `rel="noopener noreferrer"`; the OAuth callback has an open-redirect guard.

## Before mainnet / real value (hardening checklist)

1. Call `extend_ttl` on the persistent entries each round depends on, across all contracts, sized past the real cadence, and add a long-horizon TTL test.
2. Independently audit the commit-reveal draw; add a VRF or threshold-randomness
   source if the production threat model requires stronger last-revealer
   resistance.
3. Independently audit D3 and adopt an appropriate independent signer-custody/recovery design.
4. Gate or remove the demo "friends" helpers.
5. Add on-chain min/max length and charset validation to username register/rename.
6. Do peso to stroop money-math in integer/bigint space (avoid floating point).
7. Add rate limiting to public write endpoints (e.g. the circles waitlist).

## Responsible disclosure

This is a testnet prototype with no real funds at risk. If you find a security issue, please open a private report rather than a public issue.
