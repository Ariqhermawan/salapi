# Salapi

[![CI](https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml?query=branch%3Amain)
[![E2E](https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml?query=branch%3Amain)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Network: Stellar Testnet](https://img.shields.io/badge/network-Stellar%20Testnet-5b3fd6?logo=stellar&logoColor=white)](docs/operations/deployments.md)
[![Live app: salapi.app](https://img.shields.io/badge/live%20app-salapi.app-0152e3)](https://salapi.app)

**Crowdfunding that turns organizing good causes into a job anyone with a
phone can do.** Salapi lets anyone raise money for people, animals and nature.
Unlike other crowdfunding apps, the organizer can earn from the work: they set
their own fee from 0% to 5%, shown to every donor before they give, and donors
can also send them a tip. Every donation, fee, tip and payout has a public
Stellar receipt. Sending money to someone takes only their `@username`, with no
wallet addresses or crypto knowledge needed.

> **Status: live Testnet preview.** The app and its Soroban contracts run on
> Stellar Testnet. There is no mainnet deployment, no real money, and no live
> user or revenue metric to report.

| Public entry point | Link |
|---|---|
| Live app | https://salapi.app |
| Reviewer documentation | https://salapi.app/docs |
| Transparency dashboard | https://salapi.app/transparency |
| Source repository | https://github.com/Ariqhermawan/salapi |

## Contents

- **See it:** [Screens from the live app](#see-it-in-the-app) · [What you can do today](#what-you-can-do-today)
- **Why:** [Why Salapi exists](#why-salapi-exists) · [Organizers can earn](#what-makes-salapi-different-organizers-can-earn) · [Lowest barrier to entry](#a-new-job-with-the-lowest-barrier-to-entry) · [More people helped](#why-more-organizers-means-more-people-helped)
- **Payments:** [Sending by `@username`](#cross-border-sending-by-username) · [Only USDC needed](#only-usdc-needed-salapi-pays-the-network-fee) · [Non-custodial wallets, planned](#coming-with-mainnet-wallets-users-hold-themselves)
- **Under the hood:** [Why Stellar](#why-stellar) · [Architecture](#architecture-in-one-view) · [Security boundaries](#testnet-honesty-and-security-boundaries) · [How to run](#how-to-run)
- **Project:** [Roadmap](#roadmap) · [Public evidence](#public-evidence) · [Contributing](#contributing) · [License](#license)

## See it in the app

Real screens from [salapi.app](https://salapi.app), opened as a guest at phone
size on 22 December 2026. The app runs on Stellar Testnet, so these are demo
causes and every amount is test money.

<p align="center">
  <img src="docs/readme/screen-home.webp" width="32%" alt="Salapi Home for a guest: a wallet card marked Testnet, buttons for Top up, Withdraw, Send and Receive, three causes with their progress, and the Disaster Vault.">
  <img src="docs/readme/screen-cause-organizer-fee.webp" width="32%" alt="A finished cause, Seed packets for a school garden in Garut. It shows the organizer fee of 5%, set by the organizer from 0 to 5%, and a Released label: the money went to the payout wallet after donors rated the proof.">
  <img src="docs/readme/screen-disaster-vault.webp" width="32%" alt="The Disaster Vault: the shared pool balance in Testnet USDC, 1% in from every cause gift once it is paid out, 20% out to two aid groups when a disaster hits, and two of three guardians signing each payout.">
</p>

<p align="center"><sub>Home · A finished cause with its 5% organizer fee · The Disaster Vault. The news cards link to CNN Indonesia, whose name and logo belong to their owner.</sub></p>

A short guest tour: open Donate, choose a cause, then tap the organizer fee to
see what it pays for.

<p align="center">
  <img src="docs/readme/guest-tour.gif" width="260" alt="Screen recording of a guest opening Donate from Home, choosing the school garden cause, and tapping the organizer fee. A sheet explains that the organizer chose the fee, from 0 to 5% of each donation, and that it pays them for running the cause.">
</p>

## Why Salapi exists

A lot of good work depends on people who organize it: the neighbor who runs a
medical fundraiser, the volunteer who feeds street animals, the group that
cleans a river. On today's crowdfunding platforms most of them do it unpaid, on
top of a full-time job, so they burn out or never start. Fewer organizers means
fewer people, animals and places get help.

### What makes Salapi different: organizers can earn

| | Most crowdfunding platforms | Salapi |
|---|---|---|
| Organizer income | None; organizing is volunteer work | Organizer fee of 0% to 5%, set per cause, plus tips from donors |
| What the donor sees | The total raised | The exact split of every donation, before they pay |
| Proof that money moved | The platform's word | A public Stellar receipt for every donation, fee, tip and payout |

A $10 donation, as the donor sees it before paying:

| | Organizer fee 5% | Organizer fee 0% |
|---|---|---|
| Organizer | $0.50 | $0.00 |
| Salapi (1%) | $0.10 | $0.10 |
| Disaster Vault (1%) | $0.10 | $0.10 |
| **The cause gets** | **$9.30** | **$9.80** |

### A new job with the lowest barrier to entry

The gig economy opened new jobs, but each one asks for something up front:
Grab and Uber drivers need a car or a motorbike, and Airbnb hosts need a
property. A Salapi organizer needs just a phone.

<p align="center">
  <img src="docs/readme/lowest-barrier-to-entry.png" width="900" alt="Start earning with Salapi, the lowest barrier to entry. Uber: drivers need a car or motorbike. Airbnb: hosts need a property. Salapi: organizers need just a phone. Organizers raise and deliver funds for a cause and keep a 0 to 5% fee for their work.">
</p>

<p align="center"><sub>The Uber and Airbnb names and logos belong to their owners. Salapi is not affiliated with or endorsed by them. The sketches are AI-generated.</sub></p>

Anyone with a phone can start a cause, tell its story, and earn a fee and tips
for running it well. No vehicle, no property, no capital.

### Why more organizers means more people helped

The organizer's income and the cause's impact grow together:

1. An organizer can earn from running causes, so more people start and keep
   running them instead of burning out.
2. More organizers means more causes reach people, animals and places that
   nobody was raising money for before.
3. The organizer only earns when donors give, and donors see the fee and the
   receipts, so the way to earn more is to run causes people trust.
4. Every donation also puts 1% into the shared Disaster Vault, so each new
   organizer and each new cause also grows the fund for the next disaster.

The more people join as organizers and benefit, the more people receive help.

Trust comes from the chain, not from the organizer's word. Donations are held
in a Soroban contract and released stage by stage after the organizer posts
proof, and every donation, fee and payout has a Stellar receipt anyone can
check.

### Cross-border sending by `@username`

The second half of Salapi is friendly cross-border payments. Today, sending
money means copying a 56-character crypto wallet address or a bank account
number, where one wrong character can lose the money. People already find
each other online by username on social media, so Salapi uses the same idea:
you send to `@username`.

- **For everyone.** Crypto users and people who have never touched crypto use
  the same `@username`, in any country, with no address to copy.
- **Checkable on chain.** Every Salapi username is also a Stellar federation
  address, `username*salapi.app`, served from
  [salapi.app/.well-known/stellar.toml](https://salapi.app/.well-known/stellar.toml).
  Look it up on StellarExpert with the **Testnet** network selected and it opens
  the account behind the name. Try
  [`ariqhermawan*salapi.app`](https://stellar.expert/explorer/testnet/search?term=ariqhermawan*salapi.app).
  On the Public network the same search finds nothing, because Salapi runs only
  on Testnet.
- **Local money, later.** The goal is that money goes in and comes out through
  local channels people already use (e-wallets, QR payments, bank transfers),
  and Salapi handles everything in between.

### Only USDC needed: Salapi pays the network fee

To donate, tip, send or withdraw, a user needs only USDC and does not have to
buy XLM first. Salapi wraps these transactions in a Stellar fee bump and pays
the network fee in XLM itself. It also pays the reserve that opens a new
account, so a new wallet starts with 0 XLM. Stellar makes this affordable
because its fees are small and transactions settle in seconds.

The sponsorship has two limits today:

- **A cap.** Salapi covers up to 2.5 XLM per transaction and 50 transactions
  per wallet per 24 hours. Above that, a transaction is refused before it is
  sent and is never charged to the user.
- **One step it does not cover.** The referral screen has its own button to
  switch on USDC for a wallet, and that step still pays its fee from the user's
  own XLM. Wallets that received the sign-up USDC already have USDC switched on.

What is sponsored, and what is not, is listed in
[`docs/usdc-migration/FEE-SPONSORSHIP.md`](docs/usdc-migration/FEE-SPONSORSHIP.md).

### Coming with Mainnet: wallets users hold themselves

On Testnet, Salapi creates each wallet and keeps its key encrypted on its
server. Before real money, Salapi plans to move to non-custodial wallets built
with [Turnkey](https://www.turnkey.com):

- **The user holds their own money.** The wallet key is generated and kept in
  Turnkey's secure hardware and is used only when the user approves with their
  own passkey (face, fingerprint or screen lock). Salapi cannot move a user's
  USDC on its own.
- **No pile of keys to steal.** Salapi's servers no longer hold wallet keys,
  so a breach of Salapi cannot drain user wallets.
- **A normal Stellar address.** Turnkey wallets are classic Stellar accounts,
  whose addresses start with `G`, not smart-contract accounts starting with
  `C`. Exchanges such as Binance accept deposits to `G` addresses, so a user
  can withdraw USDC to an exchange and cash out to their local currency.
- **Clearer for regulation.** A platform that does not hold users' keys is not
  custodying their funds; Salapi is confirming with lawyers what this means in
  Indonesia and the Philippines before Mainnet.

Status: the passkey wallet foundation is in the code but switched off; it is
not open to users yet.

## What you can do today

| Capability | Status |
|---|---|
| Start a cause for people, animals or nature, with an organizer fee of 0–5% | Live on Testnet |
| Donate to a cause, see the full split before paying, get a public receipt | Live on Testnet |
| Tip an organizer; a tip shows on the donation receipt | Live on Testnet |
| Staged payouts: each stage is released after the organizer posts proof and at least three donors approve it; if a cause stalls, donors can claim back what has not been released | Live on Testnet |
| Send money by `@username`, also found as `username*salapi.app` on Stellar | Live on Testnet |
| Donate, tip, send and withdraw with only USDC: Salapi pays the network fee, [within limits](#only-usdc-needed-salapi-pays-the-network-fee), and the new account reserve | Live on Testnet |
| Disaster Vault, funded by 1% of every cause donation, with a public transparency page | Live on Testnet |
| Add money: Testnet USDC faucet, or a transfer from another Stellar wallet | Live on Testnet |
| Withdraw to another Stellar wallet | Live on Testnet |
| Organizer cause wallets with withdraw to an exchange (Cause v5) | Contract deployed on Testnet; app screens in progress |
| Add money and cash out through local channels (GCash, QRIS, bank, card) | Goal: shown as "Coming soon", not connected |
| Four languages (English, Tagalog, Indonesian, Vietnamese) | Live |
| Non-custodial wallets with Turnkey (user holds the key, `G` address) | Planned for Mainnet; foundation in code, switched off |
| Mainnet deployment | Roadmap |

How a cause donation is split, as enforced by the Cause contract: 1% goes to
the Disaster Vault, 1% to Salapi, and the organizer's chosen fee (0% to 5%, in
0.5-point steps) to the organizer. The rest counts toward the cause's goal.
A tip goes to the organizer after 1% to the Disaster Vault and 1% to Salapi.
Fees are held in escrow with the donation and paid out only when a stage is
released, so a refund returns the full amount given for any stage not yet
released, fees included.

## Why Stellar

- Low, predictable fees make small donations, tips and transfers practical.
  Salapi also pays that fee for its users, within set limits.
- Soroban contracts hold the escrow, fee split, review and payout rules, so
  they don't depend on trusting Salapi or the organizer.
- The contracts take a token address, so the same rules work with Testnet USDC
  today and later a regulated stablecoin.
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

The web layer is Next.js 16 with `@stellar/stellar-sdk`. The Rust workspace
uses the Soroban SDK. The main contracts under `contracts/` are the Cause
contracts (`cause-campaign-v2`, and `cause-campaign-v5` for organizer
withdrawals), `username-registry` and `disaster-v4`. Older packages from
earlier milestones stay in the workspace for history and existing records.

Contract IDs, explorer links, deploy hashes, and the full transaction trail are
kept in [`docs/operations/deployments.md`](docs/operations/deployments.md) and
summarized for reviewers at [salapi.app/docs](https://salapi.app/docs).

## Testnet honesty and security boundaries

- Testnet XLM and Testnet USDC have no real-world value and are not funds
  under management.
- User wallets are custodial testnet wallets; secrets are AES-256-GCM encrypted
  at rest. A shared demo wallet is used only when no session is present.
- Contracts are immutable and have no upgrade entry point. Cause v5 adds one
  admin key that can only freeze a reported cause.
- D4, the older campaign contract, records separate campaign escrows,
  proof-bound 2-of-3 approvals and full donor-claimed refunds. Its immutable
  creator share (up to 10%) is not a platform fee. Causes today use the Cause
  contracts, which cap the organizer fee at 5%.
  D3/D4 authenticated controls never use the shared anonymous demo wallet.
- D3 adds contract-level 2-of-3 approval, a rolling cap and timelock. Its
  operational signer set and live-app cutover must be verified separately;
  the historical single-admin contract is not D3 evidence. Independent key
  custody and an external audit remain prerequisites for real-value use.
- No third-party security audit, fiat anchor, or mainnet pilot is claimed.

The detailed security model is in [`SECURITY.md`](SECURITY.md).

## Roadmap

1. Finish organizer cause wallets: withdraw donations to an exchange (USDC on
   Stellar), with the fee and tips held until the organizer posts proof.
2. Connect local cash in and cash out (GCash, QRIS, bank transfer) through a
   licensed partner or SEP-24 anchor sandbox, and verify PHP/IDR test
   transactions end to end.
3. Independent security review of the Cause and Disaster Vault contracts.
4. Run a deliberately small mainnet pilot after security, custody, and
   compliance review.

These are roadmap items, not current product claims.

## How to run

The fastest way to try Salapi is the live app at https://salapi.app: sign in
with Google and you get a Testnet wallet, with the network fee paid by Salapi.

To run the web app locally:

```bash
cd web
npm ci
cp .env.example .env.local   # fill in the Supabase values and server secrets
npm run dev                  # http://localhost:3000
```

Set `NEXT_PUBLIC_SITE_URL` when deploying under a different origin. Never
commit a secret file.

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

## Contributing

Salapi is not accepting outside code contributions yet. Bug reports are
welcome in [GitHub Issues](https://github.com/Ariqhermawan/salapi/issues), and
security problems should be reported privately as described in
[`SECURITY.md`](SECURITY.md). [`CONTRIBUTING.md`](CONTRIBUTING.md) explains
what to include in a report and how the team works.

## License

MIT, see [`LICENSE`](LICENSE). The Soroban contracts and web application are
open source in this repository.
