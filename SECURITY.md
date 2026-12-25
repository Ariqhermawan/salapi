# Security & Design Tradeoffs

Salapi is a **testnet preview / grant-stage prototype**. It runs on the Stellar **test network**; users hold Testnet USDC, some older causes hold Testnet XLM, and neither has any value. Amounts shown in pesos, rupiah or other currencies are only a display. Nothing here custodies real money. This document states the deliberate tradeoffs so they are read as conscious design, not as undiscovered bugs, and lists what must change before any mainnet / real-value deployment.

## Secrets

- All real secrets live only in gitignored files (`web/.env.local`), never committed. This was verified by a full git-history secret scan (all commits, branches, and tags) before this repo was made public: no API keys, private keys, Stellar secret seeds, or service-role keys appear anywhere in the tree or history.
- Only `web/.env.example` (placeholders) is committed.

## Custodial wallet model (crypto-invisible)

- An authenticated user (Supabase session) gets their **own** custodial testnet wallet: generated on first use, opened by Salapi's fee sponsor with 0 XLM, and stored **AES-256-GCM encrypted at rest** (random IV per record, auth-tag verified on decrypt). Users never see a key or seed phrase. This is the "crypto-invisible" design.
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

## Cause v5 (withdraw any time, every new cause; on Testnet since 21 Dec 2026, redeployed 23 and 24 Dec 2026)

- **Status:** deployed as
  `CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL` and open
  to everyone: every new cause is a v5 cause
  (`SALAPI_CAUSE_V5=default`). Going back means `preview`, where only selected
  accounts create v5 causes and the existing ones still open by link. Never `off`,
  which would hide money in a cause from the organizer who may withdraw it.
  Causes on the older contracts keep their own rules. The two earlier v5
  deployments are no longer used: `CBQENVQP…L7OK` holds no cause, and
  `CBGICGUA…JJR2` one test cause and no money.
- `contracts/cause-campaign-v5` lets the creator take out money at any time.
  Every take-out needs two signatures: the creator's, and a fresh attestor
  permit. The permit is valid for 5 minutes, works once, and is bound to the
  cause, its withdrawal index, the amount and the note.
- Both signatures sit on one server today. Wallets are custodial, so the
  managed-wallet service can decrypt every creator's key, and the server also
  creates each `cause_wallet`. The same server holds the attestor key (see
  Authority below), so a breach of that server could sign permits for every
  live v5 cause. It could then take out each remaining pool, less the 1% + 1% fees,
  to cause wallets the server also controls. It could also take the organizer
  fees and tips: `post_proof` with any hash unlocks them, and `claim_income`
  pays them to the creator key the server holds. The attestor permit adds no
  protection against that attacker.
- The attestor key is fixed per deployment and cannot be rotated. A leaked key
  stays valid until the causes move to a new deployment. A lost key stops all
  take-outs; donors still get refunds from deadline + 60 days.
- **Authority (Ariq, 20, 23 and 24 Dec 2026): as Cause v3 and K14, with its own
  attestor and no Disaster Vault.** Token: the
  USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. The
  constructor's `vault`, "the Vault" in this section, is Salapi's second fee
  wallet: `GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA`.
  Salapi receiver: `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT`. Attestor:
  `GDUBGYHO…JLJO`, a key only v5 uses; the app signs with it as
  `CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET`.
- **Blast radius of the attestor keys.** The v5 key signs only v5 create and
  withdraw permits, so a leaked v2 to v4 key opens nothing here, and the other
  way round. Both keys and the custodial creator keys still sit on the same
  server. Whoever holds that server holds both halves of every gate in all
  these contracts: every live v5 pool (less 1% + 1%) and all v5
  income, plus whatever the v2/v3 attestations unlock. Acceptable on Testnet,
  where the tokens have no value. **Not acceptable on Mainnet:** there the
  attestor must be a separate key, held apart from the app server and the
  managed-wallet service.
- **Fees go straight to two Salapi G accounts.** Every take-out, tip and
  refund (except from a frozen cause) pays 1% to each. If the USDC trustline
  of either is removed or deauthorized, those transfers trap, so refunds, withdraws and tips fail until the line is back.
  The app checks both trustlines (`causeV5FeeWalletsReady` in
  `web/lib/server/causeCampaignV5.ts`), and each `G…` recipient's (the
  exchange, the donor), before it prepares a withdraw or refund, and again
  before it sends a withdraw. For a tip it checks both before it sends.
- **`post_proof` accepts any non-zero 32-byte hash.** The contract cannot tell
  a real receipt from noise; the app decides which proof is posted, and one
  proof unlocks all held income. While a report on the cause is open the app
  posts no proof, for at most 23 days from the oldest open report (Ariq, 21, 23
  and 24 Dec 2026): organizer wallets are server-held, so a reported organizer
  cannot rush a fake proof through the app to turn held income into
  claimable income before a freeze.
- **Soft freeze:** from the moment the team marks a report as under review until
  it closes that report, the server signs no withdraw permit and sends nothing on
  from the cause's wallet (Ariq, 23 Dec 2026). Reports it cannot read stop both
  too. It stops take-outs but opens nothing.
- **Admin freeze (Ariq, 20 Dec 2026).** A dedicated Testnet admin account,
  separate from the attestor, is set once in the constructor (`admin()` reads
  it back). Its only power is `freeze(id)`: one way (no unfreeze, a second
  freeze is an error), any time before the sweep, even after a refund window
  closed (that reopens refunds for a year). A frozen cause takes no gifts,
  take-outs, proofs or edits, and cannot be unlisted (so a reported organizer
  cannot hide it). Refunds open at once for one year with no 1% + 1% cut,
  then the sweep sends what is left to the Vault. Of the income still held
  (never proven), each held tip goes back to the donor who gave it, and each
  organizer fee goes to the donors whose money its take-out took, in
  proportion to their pool share at that moment (Ariq, 21 Dec 2026). The
  cause's `config.creator` address gets none of it: the fee on its own taken
  money and its own tips go to the Vault. Another account the organizer
  controls is an ordinary donor to the contract, so it can receive a fee
  part, but only the fee on its own money that take-outs really took: that
  is 5% at most of money the organizer already paid 2% to take out, and it
  never comes out of an honest donor's part beyond rounding dust: a donor who
  gives again after a take-out is settled early, so the last claimer can get
  up to about 1 stroop less (the cap in `fee_part` keeps the total within the
  held fee).
  - **Freeze only, it cannot move funds.** `freeze` transfers nothing, and the
    admin is never a payee: money still only reaches donors (refunds), the
    creator or the fixed Vault. Income already claimable (proven) but not yet
    claimed when a cause is frozen stays the creator's, and `claim_income`
    keeps working after a freeze (Ariq, 21 Dec 2026, fixed for this
    deployment). A leaked admin key can freeze every live v5 cause
    (organizers lose take-outs, donors get early refunds) but take nothing:
    a gift made just before a freeze, from the admin's address or any other,
    gets exactly its pool part back and no held income (see the split
    below). A lost key only loses the freeze.
  - **Custody.** The key lives in the WSL Stellar CLI keystore as
    `salapi-cause-v5-admin-20261220` (created and Friendbot-funded 20 Dec 2026
    with Ariq's approval), public address
    `GDAFWOMNJCODYTZAYOPECGV53OZUECOJA2N6FYTNHJRHLWLTKRXWRLCI`, the v5
    constructor's `admin` argument. The secret never enters the repo, a log or chat.
    Ariq keeps it only in his own Stellar CLI, on his computer, and deliberately
    did not put it on the server. No server code reads or uses it, so
    admin.salapi.app has no freeze button: Ariq freezes a cause himself, with the
    commands its report page writes out
    (`docs/operations/cause-v5-money-rules.md`, "Stopping a cause for good").
    What the panel can do is hold a cause off chain and release it again: the
    app then prepares and sends no gift to it and no money to its organizer, and
    refunds go on. The contract's own freeze stays Ariq's command.
  - **How the split works (Ariq, 21 Dec 2026).** A split of all held income
    by lifetime gifts (the first version, 20 Dec) let anyone give a large gift
    just before a freeze: a frozen refund has no cut, so the gift came back
    whole and took nearly all held income with it (the review of 21 Dec
    showed 9,948 of 9,950 stroops, from the admin's address and from a fresh
    one). The next version credited each fee to the gifts already in, by
    lifetime size. That still let a gift that a take-out had already emptied
    keep its full weight in every later fee: a second account cycled once
    took 95,454 of the 550,000 held on the third review's case, where its own
    money paid 50,000. Now each donor records the pool money take-outs took
    from it since the last proof (`fee_taken`): the drop in its pool value
    between two touches (`value_mark`). Only take-outs, and an epoch end's
    forfeited dust, lower a donor's value. Others' gifts and refunds round in
    the stayers' favour, and the donor's own gifts and refunds re-mark it.
    The cause counts the fees held since the last proof (`fee_held`) and the
    money those take-outs took (`fee_base`, gross plus forfeited dust), and a
    donor's fee part is `fee_held * fee_taken / fee_base`, rounded down. Each
    fee is charged at one rate on its take-out, so this is the fee on the
    donor's taken money: on the third review's case the second account now
    gets exactly 50,000 and the honest donor exactly 500,000. A gift made
    after a take-out gets nothing of its fee, and a gift taken out in full
    shares only in the fees of the take-outs that took it. The creator's
    money counts in the base, so a 1-stroop outside gift on a cause only the
    creator funded gets nothing (the second review's L2, closed). Fee parts
    can drift from the exact per-take-out split by under a stroop per
    take-out (each fee rounds down, and forfeited dust carries no fee), and a
    part is also capped at the held fees not yet paid, so the parts never sum
    past `fee_held`. Tips do not go through that count: each donor's held
    tips (the 98% kept) are recorded on the donor (`tips_held`) and come back
    to that donor as themselves. Sharing tips by gift size let an early gift
    from a second account of the organizer take most of later donors' tips
    at no cost (the second review of 21 Dec showed 82%). A proof moves all
    held income to the creator and restarts both counts: the cause keeps the
    pool and its shares at the latest proof (`proof_mark`), so a donor not
    touched since restarts from its value then, and tips and fees from before
    the last proof never come back. The `donor` getter returns the record
    brought up to date the same way. The held income is kept apart from the
    refund pool and its shares. A frozen refund pays two parts, each at most
    once: the pool part (refund shares, no cut) and the income part. The
    income part also reaches donors whose shares an emptied pool wiped out
    and donors who took a normal refund before the freeze; those call
    `refund` again for the income part alone. The creator's fee parts and
    held tips, rounding dust and any income part never claimed go to the
    Vault at the sweep; the `swept` event reports them inside `unclaimed`,
    next to the pool remainder.
- **TTL: no user call extends the instance or code.** In Soroban,
  `instance().extend_ttl` also extends the WASM code, which costs tens of
  Testnet XLM (about 45 XLM measured for Cause v2), far over the fee sponsor's
  2.5 XLM cap; Tip died for every user on 15-16 Dec 2026 for that reason
  (`docs/operations/contract-ttl.md`). v5 extends instance and code only in
  its constructor, to the network's maximum TTL (the deployer pays), so a
  missed keeper day cannot archive them, and the daily keeper
  (`web/lib/server/contractTtl.ts`, which gets a v5 entry on the day of
  deploy) keeps them alive after that. If the keeper fails long enough for
  instance or code to archive, the next user write pays the restore (14 to 19
  XLM) and fails under the cap; the keeper alerts at 1,000,000 ledgers (about
  58 days) left. User calls still extend the data entries they read or write
  (Campaign, Donor, Proof, Rating) below 150,000 ledgers to 500,000, which
  is above Testnet's 120,960-ledger minimum, so a new entry is extended at
  birth. The crate's cost test puts the costliest user transaction
  (`rate`) at about 1.4 XLM, under the 2.5 XLM cap.

## Contract upgradeability

- The contracts are currently **immutable**: no `set_admin` / `transfer_admin` and no WASM upgrade entry point. A lost admin key cannot be rotated. This is an intentional simplicity/immutability tradeoff for the prototype.
- **Mainnet plan:** for value-bearing contracts, decide explicitly between (a) keeping them immutable as a security feature, or (b) adding guarded admin rotation + upgrade behind a multisig.

## Web application security

- Per-request **nonce-based CSP** with `strict-dynamic` (no `script-src 'unsafe-inline'`), plus HSTS, `X-Frame-Options: SAMEORIGIN` with CSP `frame-ancestors 'self'` (`'none'` on the wallet host and `/landing`), `nosniff`, a strict `Referrer-Policy`, and a locked-down `Permissions-Policy`. The static `/landing` route keeps its own scoped CSP.
- Every server action **re-validates input** on the server (amounts, usernames, codes) because server actions are reachable by direct POST; the client gate is never trusted.
- `dangerouslySetInnerHTML` is used only for the constant, nonce-stamped boot scripts in `web/app/layout.tsx`, never for user or API text; `target="_blank"` links carry `rel="noreferrer"` (which implies `noopener`) or `rel="noopener noreferrer"`; the OAuth callback has an open-redirect guard.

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
