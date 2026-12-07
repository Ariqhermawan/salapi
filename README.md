# Salapi

**Crowdfunding where doing good can be a living, and cross-border sending by
`@username`.** Salapi lets anyone raise money for people, animals and nature,
with every donation and payout on a public Stellar receipt. Organizers set
their own fee from 0% to 5%. Sending money to someone takes only their
`@username`, with no wallet addresses or crypto knowledge needed.

> **Status: live Testnet preview.** The app and its Soroban contracts run on
> Stellar Testnet. There is no mainnet deployment, no real money, and no live
> user or revenue metric to report.

| Public entry point | Link |
|---|---|
| Live app | https://salapi.app |
| Reviewer documentation | https://salapi.app/docs |
| Transparency dashboard | https://salapi.app/transparency |
| Source repository | https://github.com/Ariqhermawan/salapi |

## Why Salapi exists

A lot of good work depends on people who organize it: the neighbor who runs a
medical fundraiser, the volunteer who feeds street animals, the group that
cleans a river. Today most of them do it unpaid, on top of a full-time job, so
they burn out or never start. Fewer organizers means fewer people, animals and
places get help.

Salapi lets an organizer set a fee of 0% to 5% on their cause, shown to every
donor before they give. That makes organizing a cause something a person can
earn a living from. The more organizers who can afford to do this work, the
more causes get run, and the more get helped.

Trust comes from the chain, not from the organizer's word. Donations are held
in a Soroban contract and released stage by stage after the organizer posts
proof, and every donation, fee and payout has a Stellar receipt anyone can
check.

The second half of Salapi is sending money across borders. A family member in
Manila or Jakarta should be able to send to `@username` the way they send a
chat message, without knowing what a wallet or a blockchain is. The goal is
that money goes in and comes out through local channels people already use
(e-wallets, QR payments, bank transfers), and Salapi handles everything in
between.

## What you can do today

| Capability | Status |
|---|---|
| Start a cause for people, animals or nature, with an organizer fee of 0–5% | Live on Testnet |
| Donate to a cause, see the full split before paying, get a public receipt | Live on Testnet |
| Staged payouts: each stage is released after the organizer posts proof and at least three donors approve it; if a cause stalls, donors can claim back what has not been released | Live on Testnet |
| Send money by `@username` | Live on Testnet |
| Disaster Vault, funded by 1% of every cause donation, with a public transparency page | Live on Testnet |
| Add money: Testnet USDC faucet, or a transfer from another Stellar wallet | Live on Testnet |
| Withdraw to another Stellar wallet | Live on Testnet |
| Add money and cash out through local channels (GCash, QRIS, bank, card) | Goal: shown as "Coming soon", not connected |
| Four languages (English, Tagalog, Indonesian, Vietnamese) | Live |
| Arisan / paluwagan savings circles | Closed to new rooms; existing rooms stay open |
| Mainnet deployment | Roadmap |

How a cause donation is split, as enforced by the Cause contract: 1% goes to
the Disaster Vault, 1% to Salapi, and the organizer's chosen fee (0% to 5%, in
0.5-point steps) to the organizer. The rest counts toward the cause's goal.
Fees are held in escrow with the donation and paid out only when a stage is
released, so a refund returns the full amount given for any stage not yet
released, fees included.

## Why Stellar

- Low, predictable fees make small donations and small transfers practical.
- Soroban contracts hold the escrow, fee split, review and payout rules, so
  they don't depend on trusting Salapi or the organizer.
- The contracts take a token address, so the same rules work with Testnet XLM
  today, Testnet USDC, and later a regulated stablecoin.
- Stellar anchors (SEP-24) are the planned path for local cash in and cash
  out. No anchor is connected in the current preview.

## Architecture in one view

```text
PWA (Next.js) → server actions → Soroban RPC / Horizon → Stellar Testnet
                  validation       signing + contract calls
```

The application accepts a decimal string and display currency, validates it,
and converts it once to integer stroops. Contract calls receive only integer
`i128` token units; display formatting never becomes a contract argument.

The web layer is Next.js 16 with `@stellar/stellar-sdk` 17. The Rust
workspace uses Soroban SDK 22 and has eleven contract packages under
`contracts/`: `cause-campaign-v2` (the current Cause contract) and
`cause-campaign`, `username-registry`, `disaster-v4` and `disaster`,
`arisan_rooms`, `paluwagan`, `smart-savings`, `donation-campaign`,
`recurring-campaign`, and `base-vault`.

Contract IDs, explorer links, deploy hashes, and the full transaction trail are
kept in [`docs/operations/deployments.md`](docs/operations/deployments.md) and
summarized for reviewers at [salapi.app/docs](https://salapi.app/docs).

## Testnet honesty and security boundaries

- Testnet XLM and Testnet USDC have no real-world value and are not funds
  under management.
- User wallets are custodial testnet wallets; secrets are AES-256-GCM encrypted
  at rest. A shared demo wallet is used only when no session is present.
- Contracts are currently immutable and have no admin rotation or upgrade
  entry point.
- D4 records separate campaign escrows, proof-bound 2-of-3 approvals and
  full donor-claimed refunds. Its immutable creator share is not a platform fee.
  D3/D4 authenticated controls never use the shared anonymous demo wallet.
- D3 adds contract-level 2-of-3 approval, a rolling cap and timelock. Its
  operational signer set and live-app cutover must be verified separately;
  the historical single-admin contract is not D3 evidence. Independent key
  custody and an external audit remain prerequisites for real-value use.
- The commit-reveal draw still has documented last-revealer and predictable
  no-reveal fallback trade-offs; see `SECURITY.md` before any mainnet use.
- No third-party security audit, fiat anchor, or mainnet pilot is claimed.

The detailed security model is in [`SECURITY.md`](SECURITY.md).

## Roadmap

1. Connect local cash in and cash out (GCash, QRIS, bank transfer) through a
   licensed partner or SEP-24 anchor sandbox, and verify PHP/IDR test
   transactions end to end.
2. Independent security review of the Cause and Disaster Vault contracts.
3. Run a deliberately small mainnet pilot after security, custody, and
   compliance review.

These are roadmap items, not current product claims.

## Run locally

The repository contains Soroban contracts and a Next.js web app.

```bash
# Web app
cd web
npm install
npm run dev       # http://localhost:3000
```

Create `web/.env.local` with any Testnet contract overrides (`PALUWAGAN_CONTRACT`,
`SMARTSAVINGS_CONTRACT`, `ARISAN_ROOMS_PROTOTYPE_CONTRACT`, `DISASTER_CONTRACT`) and server secrets
(`SALAPI_DEMO_SECRET`, `WALLET_ENC_KEY`, and the Supabase values). Arisan uses its pinned
prototype-compatible Testnet deployment by default. Set
`NEXT_PUBLIC_SITE_URL` when deploying under a different origin. Never commit a
secret file.

D4 defaults to the verified public Testnet deployment recorded in the D4 report.
Set `DONATION_CAMPAIGN_CONTRACT` only to deliberately override it with another
compatible deployment. This public ID does not require a new wallet encryption
key or changes to existing users' wallets.

For contract work, install Rust, the `wasm32v1-none` target (what CI builds
with), and the Stellar CLI, then run:

```bash
stellar contract build
cargo test --workspace --locked
```

## Public evidence

- Week 1 D1 report: [`docs/instawards/week-1-d1.md`](docs/instawards/week-1-d1.md)
- Week 2 D2 report: [`docs/instawards/week-2-d2.md`](docs/instawards/week-2-d2.md)
- D3 controls, tests, and deployment status: [`docs/instawards/week-3-d3.md`](docs/instawards/week-3-d3.md)
- D4 release/refund controls, raw receipts and self-review: [`docs/instawards/week-4-d4.md`](docs/instawards/week-4-d4.md)
- Deployment and transaction trail: [`docs/operations/deployments.md`](docs/operations/deployments.md)
- Security model: [`SECURITY.md`](SECURITY.md)
- Reviewer guide: https://salapi.app/docs

## License

MIT. The Soroban contracts and web application are open source in this
repository.
