<p align="center">
  <a href="https://salapi.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.webp">
      <img src="docs/readme/banner-light.webp" width="100%" alt="Salapi. Crowdfunding that can pay its organizers, in the open. Beside the words are two screens of the live app: a cause that shows its 5% organizer fee, and Home with a Testnet wallet and open causes.">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://salapi.app"><b>Live app</b></a> &nbsp;·&nbsp;
  <a href="https://salapi.app/docs"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="https://salapi.app/transparency"><b>Transparency</b></a>
</p>

<p align="center">
  <a href="https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/Ariqhermawan/salapi/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml?query=branch%3Amain"><img src="https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml/badge.svg?branch=main" alt="E2E status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="#proof-on-stellar"><img src="https://img.shields.io/badge/network-Stellar%20Testnet-orange" alt="Network: Stellar Testnet"></a>
</p>

# Salapi

Salapi raises money for people, animals and nature on Stellar. An organizer can
charge 0% to 5% for the work and receive tips, and donors see the split before
they give. Smart contracts hold the donations. You can also send USDC to someone
with only their `@username`.

**The more people join, the more people receive help.** That is the goal: when
organizing can be paid, openly and with a cap, more people can afford to do it.
A phone, internet and a Google account are enough to start.

> [!NOTE]
> Salapi runs on Stellar Testnet, so every amount is test money. No outside firm
> has audited the contracts, and you still [trust Salapi's server](#security).

## Try it

1. **Look around** at [the open causes](https://salapi.app/causes). No account needed.
2. **Continue with Google.** A new account gets a wallet and 100 test USDC. There is no XLM to buy.
3. **Give to a cause, or send to a `@username`,** then open the receipt on Stellar.

## How the money moves

A $10 donation to a cause with a 5% organizer fee:

```mermaid
flowchart TD
  D["Donor gives $10"] --> C["Cause contract<br/>on Stellar"]
  C -->|"proof, then<br/>3 donor ratings"| O["Payout"] --> P["Cause $9.30<br/>Organizer $0.50<br/>Vault $0.10<br/>Salapi $0.10"]
  C -->|"deadline<br/>missed"| R["Refund to donors"]
  classDef main fill:#2547d0,stroke:#2547d0,color:#ffffff
  class C,O main
```

Salapi and the Disaster Vault, a shared relief fund, get 1% each. With no
organizer fee, the cause gets $9.80. Organizer pay is not guaranteed: it depends
on what donors give. [How it works](docs/how-it-works.md) has the full rules and
what we found in the terms of seven other donation platforms.

## See it in the app

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-fee-dark.webp"><img src="docs/readme/card-fee-light.webp" width="144" alt="The fee, before you give. A cause page explains that the organizer chose the fee, from 0 to 5% of each donation."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-money-dark.webp"><img src="docs/readme/card-money-light.webp" width="144" alt="What the money bought. A cause lists two withdrawals of 31.50 and 15.00 dollars with their notes, and a photo."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-receipt-dark.webp"><img src="docs/readme/card-receipt-light.webp" width="144" alt="A receipt for every payout. One payout shows 50.22 to the cause, 0.54 to the Disaster Vault and 0.54 to Salapi."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-docs-dark.webp"><img src="docs/readme/card-docs-light.webp" width="144" alt="Contracts you can open. The Docs screen lists each contract with buttons to copy its address or open it."></picture>
</p>

<p align="center"><sub>The live app on 23 December 2026. Demo causes, test money.</sub></p>

## Proof on Stellar

Two full runs by the Salapi team, with its own test accounts. They are tests, not
user activity. Each link opens the transaction on StellarExpert.

| Cause | Gift | Proof | Money out | Organizer paid |
|---|---|---|---|---|
| [School garden](https://salapi.app/cause/v4-1), 20 Dec<br>Paid in stages | 54 USDC from 3 donors ([one of them](https://stellar.expert/explorer/testnet/tx/bfecb0a24344efa60b8add5c00355c98206f48f4a98e7c9f3ec126f3b1a71807)) | [Proof](https://stellar.expert/explorer/testnet/tx/1cef617179e33b29b17b1e00749b6777220c16d2694bf6578717b136715f411c), [3 ratings](https://stellar.expert/explorer/testnet/tx/298357cdddde7e3e724b560fc09958979da5ce74f5d33c0532218221e570b3ba) | [50.22](https://stellar.expert/explorer/testnet/tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546) | [2.70](https://stellar.expert/explorer/testnet/tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba) |
| [Village library](https://salapi.app/cause/v5-1), 23 Dec<br>Withdraw any time (preview) | [50 USDC and a 2 USDC tip](https://stellar.expert/explorer/testnet/tx/ded68d89b05af8e4ceea9883ffdf5ba391f6d9dbbb1c173921c4185a8c1c3c4a) | [Proof](https://stellar.expert/explorer/testnet/tx/eb8f90a607135e867b1ce1705c87b3cf105a097fe8e20abccc8d3cefa83cc517) | [15.00](https://stellar.expert/explorer/testnet/tx/0942d0b9e9bce02cea2896d2538ca975d8e47b683fcdd0afad32a5e30340fd2f), then [31.50](https://stellar.expert/explorer/testnet/tx/4bd48bf97a0ac187a5817f54142a918ae25ad5a9b5c6dbbbf9fe45f8ac9b4c2a) | [4.46](https://stellar.expert/explorer/testnet/tx/680f64c21076719fc2063af2c20952360cdf81df64bd6de5b145e76c174274b8), fee and tip |

The contracts run on Testnet and cannot be upgraded:

| Contract | Source | On StellarExpert |
|---|---|---|
| Cause, for new causes | [`cause-campaign-v3`](contracts/cause-campaign-v3) | [`CAMC4NZI…PV55`](https://stellar.expert/explorer/testnet/contract/CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55) |
| Cause v5, withdraw any time (preview) | [`cause-campaign-v5`](contracts/cause-campaign-v5) | [`CBGICGUA…JJR2`](https://stellar.expert/explorer/testnet/contract/CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2) |
| Disaster Vault | [`disaster-v4`](contracts/disaster-v4) | [`CCYTNWES…IU75`](https://stellar.expert/explorer/testnet/contract/CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75) |
| Tip router | [`tip-router`](contracts/tip-router) | [`CCU6V62O…5CZW`](https://stellar.expert/explorer/testnet/contract/CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW) |
| Username registry | [`username-registry`](contracts/username-registry) | [`CDDINUQX…M4G3`](https://stellar.expert/explorer/testnet/contract/CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3) |

<details>
<summary>Full contract IDs to copy</summary>

```text
Cause               CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55
Cause v5 (preview)  CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2
Disaster Vault      CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75
Tip router          CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW
Username registry   CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3
```

Earlier contracts are in [the deployment record](docs/operations/deployments.md).

</details>

## What works today

| Feature | Status |
|---|---|
| Start a cause, donate, tip an organizer | Live on Testnet |
| Payouts after proof and three donor ratings, refunds when deadlines are missed | Live on Testnet |
| Send USDC by `@username`, receive it, withdraw it to another Stellar wallet | Live on Testnet |
| Disaster Vault, a shared relief fund that gets 1% of each cause payout and tip | Live on Testnet |
| Phone and computer versions, in English, Tagalog, Indonesian and Vietnamese | Live |
| Cause v5: organizers withdraw any time, also to an exchange address | Preview, selected accounts |
| Add money and cash out with GCash, QRIS, bank or card | Not connected yet |
| Wallets that users hold themselves, and Mainnet | Planned |

## Why Stellar

- **People hold only USDC.** Salapi pays the network fee with a Stellar fee bump and opens new accounts with a sponsored reserve, [within daily limits](docs/usdc-migration/FEE-SPONSORSHIP.md).
- **The rules are public code.** Soroban contracts hold the donations and enforce the split and the refunds.
- **Usernames work outside Salapi.** Each one is a Stellar federation address, such as [`ariqhermawan*salapi.app`](https://stellar.expert/explorer/testnet/search?term=ariqhermawan*salapi.app).
- **A route to local cash.** Stellar anchors (SEP-24) are the planned way in and out. None is connected yet.

## Built during Full Orbit (14 to 29 December 2026)

Salapi existed before this hackathon. This is the main work merged in the submission period:

| Work | Pull requests |
|---|---|
| Cause v5: contract, app screens, refunds, its own signing key and a full test run | [#624](https://github.com/Ariqhermawan/salapi/pull/624), [#653](https://github.com/Ariqhermawan/salapi/pull/653), [#664](https://github.com/Ariqhermawan/salapi/pull/664), [#673](https://github.com/Ariqhermawan/salapi/pull/673), [#695](https://github.com/Ariqhermawan/salapi/pull/695), [#696](https://github.com/Ariqhermawan/salapi/pull/696) |
| Organizer fee claimed apart from the cause money, in a new contract | [#611](https://github.com/Ariqhermawan/salapi/pull/611), [#614](https://github.com/Ariqhermawan/salapi/pull/614), [#615](https://github.com/Ariqhermawan/salapi/pull/615) |
| Payout safety: a 24-hour wait, a hold while a report is open, daily fee limits | [#662](https://github.com/Ariqhermawan/salapi/pull/662), [#666](https://github.com/Ariqhermawan/salapi/pull/666) |
| Web version for computers | [#453](https://github.com/Ariqhermawan/salapi/pull/453), [#463](https://github.com/Ariqhermawan/salapi/pull/463), [#474](https://github.com/Ariqhermawan/salapi/pull/474) |
| Donate on one screen, each fee explained, amounts in local currency | [#584](https://github.com/Ariqhermawan/salapi/pull/584), [#585](https://github.com/Ariqhermawan/salapi/pull/585), [#684](https://github.com/Ariqhermawan/salapi/pull/684) |
| New landing page that follows one coin from donor to village | [#697](https://github.com/Ariqhermawan/salapi/pull/697) |
| Faster first visit, and shared links with their own preview | [#648](https://github.com/Ariqhermawan/salapi/pull/648), [#670](https://github.com/Ariqhermawan/salapi/pull/670), [#643](https://github.com/Ariqhermawan/salapi/pull/643) |
| Passkey wallet for the Mainnet plan, open to test accounts only | [#582](https://github.com/Ariqhermawan/salapi/pull/582), [#583](https://github.com/Ariqhermawan/salapi/pull/583) |
| Contract keep-alive, and checks that stop repeated mistakes and leaked secrets | [#472](https://github.com/Ariqhermawan/salapi/pull/472), [#689](https://github.com/Ariqhermawan/salapi/pull/689), [#691](https://github.com/Ariqhermawan/salapi/pull/691) |

Every merge: `git log origin/main --first-parent --since=2026-12-14T16:00:00Z --until=2026-12-29T20:00:00Z`

## Security

- **The contracts enforce** the fee split, the payout rules and the refunds.
- **You still trust Salapi on Testnet.** One server holds the encrypted wallet keys and Salapi's approval keys. They must be separated before Mainnet.
- **Ratings are not proof of delivery.** The contract counts them; it cannot tell whether a photo is true. Organizer identity checks are waived on Testnet.

The full model, with known tradeoffs, is in [`SECURITY.md`](SECURITY.md).

## What comes next

1. Finish the Cause v5 preview and open it to everyone.
2. Connect local cash in and out through a licensed partner or a Stellar anchor sandbox.
3. Get an independent security review of the contracts.
4. Move to wallets that users hold themselves, built with [Turnkey](https://www.turnkey.com): a passkey approves each payment, and Salapi's servers no longer hold wallet keys.
5. Run a small Mainnet pilot, once lawyers confirm what it needs in Indonesia and the Philippines.

## Run it locally

```bash
cd web
npm ci
cp .env.example .env.local   # fill in the Supabase values and server secrets
npm run dev                  # http://localhost:3000
```

The contracts need Rust, the `wasm32v1-none` target and the Stellar CLI. Build
them with `stellar contract build` and test them with `cargo test --workspace --locked`.

Found a bug? Open an [issue](https://github.com/Ariqhermawan/salapi/issues). For
a security problem, read [`SECURITY.md`](SECURITY.md) first and keep the details
out of public issues. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how the team works.

## License

[MIT](LICENSE), for the web app and the contracts.

<sub>Salapi is independent software, not affiliated with or endorsed by the Stellar Development Foundation, Circle or any other company named here. Stellar is a trademark of the Stellar Development Foundation. USDC is a trademark of Circle Internet Group, Inc. or its affiliates. All other trademarks belong to their owners.</sub>
