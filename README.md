# Salapi

**Raise money for people, animals and nature on Stellar. Organizers can be paid, and donors see the fee before they give.**

[![CI](https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml?query=branch%3Amain)
[![E2E](https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml?query=branch%3Amain)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Network: Stellar Testnet](https://img.shields.io/badge/network-Stellar%20Testnet-orange)](#proof-on-stellar)

Behind every donation drive, someone does the organizing: telling the story,
asking for donations, keeping donors updated. In the terms of the [seven donation
platforms we checked](#how-other-platforms-handle-it), we found no built-in fee
for that work.

On Salapi, the organizer can set a fee of 0% to 5%, and every donor sees it
before giving. Smart contracts on Stellar hold the donations and enforce the
split, the stages and the refunds. You can also send USDC to someone with only
their `@username`.

Here is one full run by our team, with its own test accounts. Three donors gave
54 USDC: 50.22 went to the cause, 2.70 to the organizer, 0.54 to a shared fund
for disaster relief, and 0.54 to Salapi. In this test the cause and the organizer
share one team account. **[Check it on Stellar](#proof-on-stellar).**

> [!NOTE]
> Salapi runs on Stellar Testnet, a test network, so every amount is test money
> and nobody earns real income on it yet. No outside firm has audited the
> contracts, and [you still have to trust Salapi's server](#security-and-what-you-still-trust).

**Try it:** [Live app](https://salapi.app) · [Rules and contracts](https://salapi.app/docs) · [Disaster Vault transparency](https://salapi.app/transparency)

**On this page:** [Our vision](#our-vision) · [Organizers can be paid](#organizers-can-be-paid) · [Screens](#see-it-in-the-app) · [Proof on Stellar](#proof-on-stellar) · [Send by `@username`](#send-by-username-with-only-usdc) · [Full Orbit work](#built-during-full-orbit-14-to-29-december-2026) · [What works today](#what-works-today) · [Security](#security-and-what-you-still-trust) · [Mainnet plan](#mainnet-plan) · [Run it locally](#run-it-locally)

## Our vision

<p align="center">
  <img src="docs/readme/vision.webp" width="760" alt="Our vision: the more people join, the more people receive help. One person starts: an organizer with a phone gives a bag of food to a grandmother and a child. More people join: a driver, a shop owner and a student open Salapi on their phones. More people receive help: the organizer and many neighbors hand food and boxes to older people, with a dog beside them.">
</p>

<p align="center"><sub>A drawing of the goal, made with AI. The people in it are not real users.</sub></p>

**The more people join, the more people receive help.** You can join by giving to
a cause or by organizing one. We believe that when organizing can be paid, openly
and with a cap, more people can afford to keep doing it, and more people, animals
and places get help. That is the goal. We are at the start of it, on Testnet.

## Organizers can be paid

A phone, internet access and a Google account are enough to start. You need no
vehicle or property, and Salapi charges nothing upfront. Running a cause takes
time, a real need, and proof of delivery for each stage.

<p align="center">
  <img src="docs/readme/what-you-need-to-start.png" width="820" alt="What you need to start. Ride-hailing driver: a car or motorbike. Short-stay host: a place to host guests. Salapi organizer: just a phone.">
</p>

<p align="center"><sub>Typical needs; a vehicle can also be rented. The sketches are AI-generated.</sub></p>

Organizers choose the fee for each cause, and they also get the tips, less 2%.
Every donor sees the split before paying. For a $10 donation it looks like this:

| | Organizer fee 5% | Organizer fee 0% |
|---|---|---|
| Organizer | $0.50 | $0.00 |
| Salapi (1%) | $0.10 | $0.10 |
| Disaster Vault, a shared relief fund (1%) | $0.10 | $0.10 |
| **The cause gets** | **$9.30** | **$9.80** |

**Pay is not guaranteed.** It depends on what donors give. A percentage fee can
also tempt an organizer to exaggerate, so it is capped at 5%, shown before you
give, and claimable only after a stage has proof, ratings from at least three
donors, and a payout. Because proof comes first, an organizer may have to cover
costs until a stage is paid out. Cause v5, which lets organizers withdraw any
time, is built to change that. It is still a preview: only selected accounts can
create a v5 cause, and none has been created yet.

### How other platforms handle it

| | Donation platforms we checked (Dec 2026) | Salapi (Testnet) |
|---|---|---|
| Organizer pay | No built-in organizer fee found in their terms | Optional fee of 0% to 5%, set per cause, shown before you pay |
| Tips | On GoFundMe, WhyDonate and Ketto, tips go to the platform | Go to the organizer, less 1% to the Disaster Vault and 1% to Salapi |
| Proof | Platform records and organizer updates | A public Stellar receipt for each donation, fee, tip and payout |

<sub>Checked: the public terms of [GoFundMe](https://www.gofundme.com/c/terms), [Givebutter](https://givebutter.com/terms), [GoGetFunding](https://gogetfunding.com/terms-and-conditions/), [JustGiving](https://www.justgiving.com/about/info/terms-of-service), [Ketto](https://www.ketto.org/terms-of-use), [Milaap](https://milaap.org/about-us/terms-and-conditions) and [WhyDonate](https://whydonate.com/terms-and-conditions). Some platforms may allow organizer pay case by case.</sub>

Before real money, organizers will need to meet local fundraising rules, which
can include a permit, a registered organization and identity checks.

## See it in the app

Recorded in the live app as a guest on 22 December 2026. The causes are demos
and every amount is test money.

<p align="center">
  <img src="docs/readme/guest-tour.gif" width="32%" alt="Screen recording of a guest opening Donate from Home, choosing the school garden cause, and tapping the organizer fee. A sheet explains that the organizer chose the fee, from 0 to 5% of each donation, and that it pays them for running the cause.">
  <img src="docs/readme/screen-cause-organizer-fee.webp" width="32%" alt="A finished cause, Seed packets for a school garden in Garut. It shows the organizer fee of 5%, set by the organizer from 0 to 5%, and 50.22 USDC released to the payout wallet after donors rated the proof.">
  <img src="docs/readme/screen-contracts.webp" width="32%" alt="The Docs screen in the app, listing the contracts in use with their addresses and buttons to copy each one or open it in an explorer.">
</p>

<p align="center"><sub>Finding a cause and its organizer fee · A finished cause with a 5% fee · The contract list inside the app</sub></p>

## Proof on Stellar

All contracts run on **Stellar Testnet** and cannot be upgraded.

| Contract | ID (opens StellarExpert) | Status |
|---|---|---|
| [Cause, new causes](contracts/cause-campaign-v3) | [`CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55`](https://stellar.expert/explorer/testnet/contract/CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55) | In use, deployed 20 Dec 2026 |
| [Cause, earlier causes](contracts/cause-campaign-v2) | [`CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH`](https://stellar.expert/explorer/testnet/contract/CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH) | Existing causes only, deployed 4 Dec 2026 |
| [Disaster Vault](contracts/disaster-v4) | [`CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75`](https://stellar.expert/explorer/testnet/contract/CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75) | In use, deployed 4 Dec 2026 |
| [Tip router](contracts/tip-router) | [`CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW`](https://stellar.expert/explorer/testnet/contract/CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW) | In use, deployed 13 Dec 2026 |
| [Username registry](contracts/username-registry) | [`CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3`](https://stellar.expert/explorer/testnet/contract/CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3) | In use, deployed 19 May 2026 |

The Cause v5 contract, still in preview, and the older ones are in
[`docs/operations/deployments.md`](docs/operations/deployments.md).

**One full cycle on the new Cause contract.** The Salapi team ran this test on
20 December 2026 with its own test accounts. It is not user activity. You can
open [the same cause in the app](https://salapi.app/cause/v4-1).

| Step | Transaction |
|---|---|
| A donor gives 18 USDC (one of three donors, 54 USDC in total) | [`bfecb0a2`](https://stellar.expert/explorer/testnet/tx/bfecb0a24344efa60b8add5c00355c98206f48f4a98e7c9f3ec126f3b1a71807) |
| The organizer posts proof | [`1cef6171`](https://stellar.expert/explorer/testnet/tx/1cef617179e33b29b17b1e00749b6777220c16d2694bf6578717b136715f411c) |
| A donor rates the proof (one of three ratings) | [`298357cd`](https://stellar.expert/explorer/testnet/tx/298357cdddde7e3e724b560fc09958979da5ce74f5d33c0532218221e570b3ba) |
| Payout: 50.22 USDC to the cause's payout wallet, 0.54 to the Disaster Vault, 0.54 to Salapi | [`3b5f8b54`](https://stellar.expert/explorer/testnet/tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546) |
| The organizer claims the 5% fee: 2.70 USDC | [`37cd650f`](https://stellar.expert/explorer/testnet/tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba) |

In this test the payout wallet and the organizer are the same account. Dates are
Jakarta time (UTC+7).

## Send by `@username`, with only USDC

- **No address to copy.** You send to `@username` instead of a 56-character
  wallet address or a bank account number, which is hard to read, check or
  remember. The same name works across borders, whether or not the other person
  has used crypto before.
- **Checkable on chain.** Every username is also a Stellar federation address.
  Look up [`ariqhermawan*salapi.app`](https://stellar.expert/explorer/testnet/search?term=ariqhermawan*salapi.app)
  on StellarExpert with the network set to Testnet.
- **No XLM to buy.** Salapi pays the Stellar network fee and the reserve that
  opens a new account, so a new wallet starts with 0 XLM. The limits are 100 XLM
  per transaction, and 50 transactions or 200 XLM per wallet per 24 hours
  ([details](docs/usdc-migration/FEE-SPONSORSHIP.md)).

## Built during Full Orbit (14 to 29 December 2026)

Salapi existed before this hackathon. This is the main work merged in the
submission period:

- Organizer fee claimed separately from the cause money, in a new contract: [#611](https://github.com/Ariqhermawan/salapi/pull/611), [#614](https://github.com/Ariqhermawan/salapi/pull/614), [#615](https://github.com/Ariqhermawan/salapi/pull/615)
- Cause v5, where organizers withdraw any time (contract on Testnet, app screens in preview for selected accounts): [#624](https://github.com/Ariqhermawan/salapi/pull/624), [#630](https://github.com/Ariqhermawan/salapi/pull/630), [#650](https://github.com/Ariqhermawan/salapi/pull/650), [#663](https://github.com/Ariqhermawan/salapi/pull/663), [#664](https://github.com/Ariqhermawan/salapi/pull/664), [#673](https://github.com/Ariqhermawan/salapi/pull/673)
- Web version for computers, with quick donate and the Disaster Vault: [#453](https://github.com/Ariqhermawan/salapi/pull/453), [#463](https://github.com/Ariqhermawan/salapi/pull/463)
- A short story behind each fee, shown on the donate screen: [#584](https://github.com/Ariqhermawan/salapi/pull/584)
- Passkey wallet foundation for the Mainnet plan (switched off): [#582](https://github.com/Ariqhermawan/salapi/pull/582)

To list every merge:
`git log origin/main --first-parent --since=2026-12-14T16:00:00Z --until=2026-12-29T20:00:00Z`

## What works today

| Capability | Status |
|---|---|
| Start a cause, donate with the full split shown first, tip an organizer | Live on Testnet |
| Staged payouts: each stage can be paid out after the organizer posts proof and at least three donors to that stage rate it, whatever the stars. Salapi's server waits 24 hours after the third rating, and longer while a report about the cause is open | Live on Testnet |
| Refunds: if a cause misses its deadlines, donors can claim back everything given to stages not yet paid out, fees included | Live on Testnet |
| Send USDC by `@username`, receive it, or withdraw it to another Stellar wallet | Live on Testnet |
| Disaster Vault, funded by 1% of each cause payout and tip | Live on Testnet |
| Web version for computers | Live |
| App in English, Tagalog, Indonesian and Vietnamese | Live |
| Organizer cause wallets with withdraw to an exchange (Cause v5) | Preview on Testnet for selected accounts, no v5 cause created yet |
| Add money and cash out through GCash, QRIS, bank or card | Shown as "Coming soon", not connected |
| Wallets users hold themselves, and Mainnet | Planned |

## Security and what you still trust

- **The contract enforces** the fee split, the stages and the refunds.
- **On Testnet you still trust Salapi,** because one server holds both the user
  wallet keys (encrypted) and Salapi's approval key. Before Mainnet, that
  approval key must be held apart from the app server.
- **Three ratings are not proof of delivery.** The contract counts ratings; it
  cannot tell whether the proof is true. Organizer identity checks are waived on
  Testnet.
- **Disaster Vault payouts** need two of three Salapi signers and a short wait,
  with a cap of 20% of the pool per 24 hours.

The full model, with known tradeoffs, is in [`SECURITY.md`](SECURITY.md).

## Mainnet plan

Before real money, Salapi plans to move to wallets that users hold themselves,
built with [Turnkey](https://www.turnkey.com):

- The key would stay in Turnkey's secure hardware and be used only when the user
  approves with a passkey. Salapi's servers would no longer hold wallet keys, so
  a breach of them would not expose those keys.
- Each wallet would stay a classic Stellar account with a `G` address, so a user
  could send USDC to an exchange that supports USDC on Stellar and serves their
  country, and cash out there.
- We are confirming with lawyers what this means in Indonesia and the
  Philippines.

Next steps, in order: finish the Cause v5 preview and open it to everyone;
connect local cash in and out through a licensed partner or a Stellar anchor
sandbox; get an independent security review of the contracts; then run a small
Mainnet pilot.

## Why Stellar, and how it fits together

- **Users need no second token.** A Stellar fee bump lets Salapi's account pay
  the network fee, so people hold only USDC.
- **Rules run in contracts.** Soroban contracts hold the donations and enforce
  the split, stages and refunds, and anyone can read the result.
- **A path to local money.** Stellar anchors (SEP-24) are the planned route for
  cash in and out. None is connected yet.

```mermaid
flowchart LR
  A["Phone or computer<br/>Next.js web app"] --> B["Salapi server<br/>checks, signs, pays the fee"]
  B --> C["Stellar Testnet<br/>Soroban RPC, Horizon"]
  C --> E["Contracts<br/>Cause, Disaster Vault,<br/>Tip router, Usernames"]
  B --> D[("Supabase<br/>accounts, encrypted keys")]
```

## Run it locally

```bash
cd web
npm ci
cp .env.example .env.local   # fill in the Supabase values and server secrets
npm run dev                  # http://localhost:3000
```

For the contracts, install Rust, the `wasm32v1-none` target and the Stellar CLI:

```bash
stellar contract build
cargo test --workspace --locked
```

## Help and contributing

Report bugs in [GitHub Issues](https://github.com/Ariqhermawan/salapi/issues).
For a security problem, read [`SECURITY.md`](SECURITY.md) and keep the details
out of public issues. We are not taking outside code yet;
[`CONTRIBUTING.md`](CONTRIBUTING.md) explains why and how the team works. Older
milestone reports are in [`docs/instawards`](docs/instawards).

## License and trademarks

The web app and the contracts are open source under the [MIT license](LICENSE).

Salapi is independent software. It is not affiliated with, sponsored by or
endorsed by the Stellar Development Foundation, Circle or any other company
named here. Stellar is a trademark of the Stellar Development Foundation. USDC
is a trademark of Circle Internet Group, Inc. or its affiliates. All other
trademarks belong to their owners.
