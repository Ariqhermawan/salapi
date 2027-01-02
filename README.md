<p align="center">
  <a href="https://salapi.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.webp">
      <img src="docs/readme/banner-light.webp" width="100%" alt="Salapi. Crowdfunding that can pay its organizers, in the open. Beside the words are two screens of the app on 23 December 2026: a cause that shows its 5% organizer fee, and Home with a Testnet wallet and open causes.">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://salapi.app"><b>Live app</b></a> &nbsp;·&nbsp;
  <a href="https://youtu.be/Aojg6eSni3Y"><b>Watch the film</b></a> &nbsp;·&nbsp;
  <a href="https://salapi.app/docs"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="docs/how-it-works.md"><b>How it works</b></a> &nbsp;·&nbsp;
  <a href="#how-to-run"><b>How to run</b></a> &nbsp;·&nbsp;
  <a href="#built-during-full-orbit-since-14-december-2026"><b>Built during Full Orbit</b></a>
</p>

<p align="center">
  <a href="https://github.com/Ariqhermawan/salapi/actions/workflows/main.yml?query=branch%3Amain"><img src="https://github.com/Ariqhermawan/salapi/actions/workflows/main.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml?query=branch%3Amain"><img src="https://github.com/Ariqhermawan/salapi/actions/workflows/e2e.yml/badge.svg?branch=main" alt="E2E status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="#proof-on-stellar"><img src="https://img.shields.io/badge/network-Stellar%20Testnet-orange" alt="Network: Stellar Testnet"></a>
</p>

# Salapi

Salapi raises money for people, animals and nature on Stellar. Smart contracts
hold the donations, donors see how their gift is split before they give, and the
person who does the work can be paid for it. A phone, internet and a Google
account are enough to start.

> [!NOTE]
> Salapi runs on Stellar Testnet, so every amount is test money. No outside firm
> has audited the contracts, and you still [trust Salapi's server](#security).

## Watch the film

<p align="center">
  <a href="https://youtu.be/Aojg6eSni3Y"><img src="docs/readme/film.webp" width="100%" alt="Watch the film, 2 minutes 55 with sound. Give with proof, send by name. Beside the words are two screens of the live app: a cause for a day-care reading corner, and Send money with a username typed in."></a>
</p>

<p align="center"><sub>A payment by <code>@username</code>, every fee before you give, and the receipt on Stellar. Recorded on the live app in December 2026, with test money. <a href="https://github.com/Ariqhermawan/salapi/releases/tag/sprint-2-film">Chapters, transactions and downloads</a></sub></p>

## Why Salapi

<a href="https://salapi.app/landing"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/highlight-send-still.webp"><img src="docs/readme/highlight-send.webp" width="400" align="right" alt="A coin flies from New York, then Sydney, then Dubai to a woman on the same globe, labelled @juliet."></picture></a>

### Send across borders by `@username`

Type a name and an amount. No bank details, and no 56-character wallet address to copy. It works the same from any country, and Salapi takes no fee for it.

The USDC arrives in the other person's Salapi wallet. Sending it on to a real bank account is not connected yet.

<br clear="all">

<a href="https://salapi.app/landing"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/highlight-gas-still.webp"><img src="docs/readme/highlight-gas.webp" width="400" align="left" alt="A driver with one big USDC coin stops at Salapi's fuel pump. XLM coins run into the car, the pump stays at $0, and the driver says: USDC is all I need."></picture></a>

### USDC is all you need

Every Stellar transaction costs a little XLM, like gas. Salapi wraps yours in a [fee bump](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions) and pays that XLM, so nobody has to buy or hold a second coin.

Fee bumps are built into Stellar: one account can pay the fee for a transaction another account has signed. It covers sending, donating, tipping and withdrawing, [within daily limits](docs/usdc-migration/FEE-SPONSORSHIP.md). Withdrawing to another Stellar wallet has a separate $0.25 Salapi fee.

<br clear="all">

<a href="https://salapi.app/landing"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/highlight-job-still.webp"><img src="docs/readme/highlight-job.webp" width="400" align="right" alt="Driving asks for a vehicle, hosting asks for a spare room, an office job often asks for a diploma. Running a cause asks for a phone."></picture></a>

### A job that starts with a phone

Gig work has an entry price. Driving for Uber or Grab takes a vehicle, and hosting on Airbnb takes a home or a spare room. Starting a cause takes a phone. Running it takes your time and a real need. Donations can be withdrawn before you buy, so you don't have to pay first.

Organizers can earn from their time and effort: a fee of 0% to 5% that donors see first, plus tips (a fixed 2% comes off each tip). That is the new kind of gig work we want to open up. The income is not guaranteed, and on Testnet nobody has earned real money yet.

<br clear="all">

<a href="https://salapi.app/landing"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/highlight-help-still.webp"><img src="docs/readme/highlight-help.webp" width="400" align="left" alt="One organizer with a box inspires three more, and each of them brings a box to a family."></picture></a>

### More organizers, more people helped

**The more people join, the more people receive help.** Someone who sees one organizer do this work, and get paid for it in the open, can start the next cause.

This is the goal Salapi is built around, not a result we can show yet.

<br clear="all">

## What makes Salapi different

GoFundMe and Kitabisa showed that people will give online. Salapi is not a copy of them. It starts from the person who does the work: organizers set their own fee, and donors who want to help the organizer too can add an optional tip. Donors see both before they give.

| | Salapi (Testnet) | GoFundMe | Kitabisa |
|---|---|---|---|
| Pay for the organizer | **0% to 5%, set by the organizer, shown before you give** | None built in that we found | Operating costs, by written agreement |
| Optional tip | **Goes to the organizer**, less the fixed 2% | Goes to GoFundMe | None that we found |
| Where it pays out | A USDC wallet, the same in every country | 20 countries, none in Southeast Asia | Indonesia |
| Proof | Photos first, then the organizer's pay. Public receipts on Stellar | Updates from the organizer | Updates from the organizer |
| Platform fee | 2%. On Mainnet, adding money and cashing out will cost extra | 2.9% + $0.30 (US) | 5%, plus payment costs |

<sub>From each platform's public pages, December 2026: GoFundMe [fees](https://www.gofundme.com/c/pricing), [terms](https://www.gofundme.com/c/terms) and [countries](https://support.gofundme.com/hc/en-us/articles/360001972748-Countries-supported-on-GoFundMe), Kitabisa [fees](https://kitabisa.zendesk.com/hc/en-us/articles/63750178332953) and [rules for organizers](https://kitabisa.zendesk.com/hc/en-us/articles/6838736566041). Kitabisa takes no 5% on zakat and natural disasters.</sub>

## The market

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/market-dark.webp"><img src="docs/readme/market-light.webp" width="100%" alt="People already give and send billions. More than 50 billion dollars raised on GoFundMe since 2010. About 45 million dollars, or 830 billion rupiah, sent to causes by Kitabisa in 2024. 729 billion dollars sent home by migrants in 2025. This is the market, not Salapi's results."></picture>
</p>

- **Giving online is already a habit.** [GoFundMe](https://www.gofundme.com/gofundme-2026-year-in-help) has raised more than $50 billion since 2010, with over 83 million donations in 2026. In Indonesia, [Kitabisa](https://kitabisa.com/about-us) sent about $45 million (Rp830 billion, at Rp18,500 to a dollar) to causes in 2024, from 8 million donors.
- **Sending money home is bigger still.** Migrants sent [$729 billion](https://www.ifad.org/en/w/news/remittances-nearly-doubled-in-a-decade-to-reach-us-729-billion-in-2025-new-ifad-report-finds) to low- and middle-income countries in 2025. Cash remittances to the Philippines were [$35.6 billion](https://www.bworldonline.com/top-stories/2026/02/16/730762/ofw-remittances-soar-to-all-time-high-35-63-billion-in-2025/), and migrant workers sent [$17.2 billion](https://www.fortuneidn.com/news/nilai-remitansi-pmi-capai-rp288-1-triliun-dampak-ke-kesejahteraan-masih-terbatas-00-ccw2k-0f4g80/amp) to Indonesia. The World Bank puts the average cost of sending money at [6.36%](https://remittanceprices.worldbank.org/).
- **Giving still runs into borders.** Salapi uses USDC, a digital dollar that works the same way in every country, so a donor in New York and an organizer in Manila can use the same app. Opening in a country still depends on its rules, so we plan to start with a small pilot in Indonesia and the Philippines.

### Made for people who have never used crypto

Donors and organizers should not have to learn crypto to use Salapi. Today you sign in with Google, see amounts in your own currency, send to a name, and never buy a second coin.

The next step is to make the two ends just as simple. Our goal for Mainnet is that adding money and cashing out feel like any payment app: top up with the methods people already use, such as QRIS in Indonesia or GCash in the Philippines, and withdraw to a bank account or an e-wallet. The lower the barrier to entry, the more people can give, send and earn.

This part is not ready yet. On Testnet it runs through the Stellar test anchor, with the bank side simulated. Real money needs a licensed partner, and none is connected.

## Try it

1. **Look around** at [the open causes](https://salapi.app/causes). No account needed.
2. **Continue with Google.** A new account gets a wallet and 100 test USDC. There is no XLM to buy.
3. **Give to a cause, or send to a `@username`,** then open the receipt on Stellar.

## How the money moves

New causes run on our newest contract, Cause v5. The organizer can withdraw the cause money first, and their own pay waits for proof. A $10 donation with a $1 tip, to a cause with a 5% organizer fee:

```mermaid
flowchart TD
  D["Donor gives $10<br/>and a $1 tip"] --> C["Cause contract<br/>on Stellar"]
  C -->|"any time,<br/>no proof first"| W["Withdrawal<br/>Cause $9.30<br/>Fixed 2% $0.20"] -->|"after proof"| O["Organizer claims<br/>Fee $0.50<br/>Tip $0.98"]
  C -->|"never<br/>withdrawn"| R["Refund to donors"]
  classDef main fill:#2547d0,stroke:#2547d0,color:#ffffff
  class C,W main
```

- **Withdrawals** go to the organizer's exchange address with a public note. On Testnet, a practice account stands in for the exchange. Each one needs a permit signed by Salapi's server, and the first to a new address is fixed at $15, or all that is left if that is less.
- **The fee and tip** stay in the contract until the organizer posts photos of what the money bought. No donor ratings are needed.
- **Refunds** open 60 days after the deadline. Donors take back their part of what was never withdrawn, less the fixed 2%. Money already withdrawn can't be refunded, nor can tips. If Salapi stops a cause, refunds open at once with nothing more taken off. Any fee and tips still held go back to donors too, and so does a withdrawal that had not left for the organizer's exchange, less the 2% it already paid.

The fixed 2% is $0.20 of the $10 and $0.02 of the $1 tip. All of it goes to Salapi, and so does what nobody claims
within the year that refunds are open. With no organizer fee, the cause gets $9.80.

**Older causes** keep the rules they started with. Each stage is paid out after proof and three donor ratings. If a deadline
is missed, donors can claim back what was not paid out yet, fees included. The fixed 2% is split in half between Salapi and a
shared fund for disasters.

[How it works](docs/how-it-works.md) has the full rules for both, and what we found in the terms of seven other donation
platforms.

## Who holds the keys

<a href="docs/how-it-works.md#wallets-on-mainnet"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/highlight-key-still.webp"><img src="docs/readme/highlight-key.webp" width="400" align="right" alt="A drawing of the plan. For now, Salapi keeps your key. Before Mainnet, Turnkey wallets are switched on, control of the key moves to its owner, and she approves a 5 dollar payment with her fingerprint. Salapi pays the network fee."></picture></a>

**Salapi does not intend to hold customer funds on Mainnet.** We are building it to be
non-custodial there: you will control your own wallet, and no payment will leave it without
your approval. Salapi will prepare each payment and cover the network fee.

Today Salapi runs on Testnet, where the money has no value, and its server still holds the
wallet keys. **Before Mainnet, we will switch on wallets that only you can sign with**, built
with [Turnkey](https://www.turnkey.com). You approve each payment with a passkey: your
fingerprint, your face or your screen lock. On Mainnet you will
start with a new wallet. Its key is new, Salapi's server has never held it, and so its
address is new too. Testnet money does not move with you.

We tried it on Testnet on 16 December 2026, from a computer: a wallet made with a passkey
[sent 5 USDC](https://stellar.expert/explorer/testnet/tx/ca740ab7339d7b62b4e0874689cc51f079e3a59465a4f6b8fec526a85c562d14)
and [gave 1 USDC to a cause](https://stellar.expert/explorer/testnet/tx/a3cbede7aa4697cdf2c5f6ef3e163bbf60b122bea3ea938993ad38f5c750fa3f),
and Salapi paid the fees. With this new wallet, sending, donating and withdrawing USDC are built
([#582](https://github.com/Ariqhermawan/salapi/pull/582), [#583](https://github.com/Ariqhermawan/salapi/pull/583),
[#740](https://github.com/Ariqhermawan/salapi/pull/740)), but not open to users yet.

<br clear="all">

| | Today, on Testnet | The plan for Mainnet |
|---|---|---|
| Your wallet key | On Salapi's server, encrypted | In Turnkey's secure hardware, used only when you approve |
| Who can sign | Salapi's server. The app asks you to confirm each payment | Only you, with a passkey |
| Who pays the XLM | Salapi | Still Salapi |
| Your address | Starts with `G` | A new one. It still starts with `G`, so you can send to an exchange that takes USDC on Stellar |

A payment in the new wallet goes like this:

```mermaid
flowchart TD
  A["Salapi prepares<br/>the transaction"] --> B["You approve it<br/>with a passkey"]
  B --> C["Turnkey signs it<br/>with your key"]
  C --> D["Salapi adds<br/>the fee bump"]
  D --> E["Stellar<br/>records it"]
  classDef you fill:#2547d0,stroke:#2547d0,color:#ffffff
  class B,C you
```

The fee bump wraps a transaction you have already signed. It pays the fee and
cannot change what is inside, so Salapi can cover the XLM without holding your key.

Still in progress: organizer wallets, wallet recovery and the legal review.
[The details](docs/how-it-works.md#wallets-on-mainnet)

## See it in the app

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-money-dark.webp"><img src="docs/readme/card-money-light.webp" width="144" alt="What the money bought. A cause lists two withdrawals of 31.50 and 15.00 dollars with their notes, and a photo."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-fee-dark.webp"><img src="docs/readme/card-fee-light.webp" width="144" alt="The fee, before you give. A cause page explains that the organizer chose the fee, from 0 to 5% of each donation."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-steps-dark.webp"><img src="docs/readme/card-steps-light.webp" width="144" alt="Proof before the payout, in an older cause. It lists its payout steps: funding, proof uploaded, at least three donor ratings, then funds released."></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/card-receipt-dark.webp"><img src="docs/readme/card-receipt-light.webp" width="144" alt="A receipt for every payout. One payout lists its three transfers: 50.22, 0.54 and 0.54 dollars."></picture>
</p>

<p align="center"><sub>The live app on 23 December 2026. Demo causes, test money. The first screen shows how new causes work: the organizer withdraws first. The other three show an older cause, paid after proof and ratings.</sub></p>

## Proof on Stellar

Three full runs by the Salapi team, with its own test accounts. They are tests, not
user activity. Each link opens the transaction on StellarExpert.

| Cause | Gift | Money out | Proof | Organizer paid |
|---|---|---|---|---|
| [Reading shelves](https://salapi.app/cause/v5-1), 24 Dec<br>Withdraw any time, on the contract every new cause uses. One test account ran the cause and gave to it | [50 USDC](https://stellar.expert/explorer/testnet/tx/0a9db40210bd87937215e4e82a33fe896f00616e0f5ed00354d65220f8a4d3e2) | [15.00](https://stellar.expert/explorer/testnet/tx/232cbfa7b3ed5c306b1f6694e8fb715f88a5a4a214adce40c7e30f8e6879ac8b), [20.00](https://stellar.expert/explorer/testnet/tx/c9659ae86ee9853563205e8ccfbb6885a4929556087be608153cb43187801c40), then [11.50](https://stellar.expert/explorer/testnet/tx/f9daaa4339a7eb3d15b338a6a19dac5fabc930474e568282d7fb39e247977e99) | [After the second](https://stellar.expert/explorer/testnet/tx/12f85b02ebe961bbc824d8171f27df01bca15ebfd97c1a5a93cfef3efaf36625) and [the last](https://stellar.expert/explorer/testnet/tx/c3a2c339f0710d610794bdca22d33b3043e90e561e2710b08567cd1b7a818c23) | [1.88](https://stellar.expert/explorer/testnet/tx/ecafbbd2f206cd93eca443072ea098885102b2a0b67bba2798e66cfa1e23a871) and [0.62](https://stellar.expert/explorer/testnet/tx/4a9f21dda31a77ce4417a4f345e8ed91c0edee08521dbc137d47d72f379c6405), the 5% fee |
| [Village library](https://stellar.expert/explorer/testnet/contract/CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2), 23 Dec<br>The same rules, with a tip. It ran on an earlier v5 contract, which still paid 1% to a shared disaster fund | [50 USDC and a 2 USDC tip](https://stellar.expert/explorer/testnet/tx/ded68d89b05af8e4ceea9883ffdf5ba391f6d9dbbb1c173921c4185a8c1c3c4a) | [15.00](https://stellar.expert/explorer/testnet/tx/0942d0b9e9bce02cea2896d2538ca975d8e47b683fcdd0afad32a5e30340fd2f), then [31.50](https://stellar.expert/explorer/testnet/tx/4bd48bf97a0ac187a5817f54142a918ae25ad5a9b5c6dbbbf9fe45f8ac9b4c2a) | [Proof](https://stellar.expert/explorer/testnet/tx/eb8f90a607135e867b1ce1705c87b3cf105a097fe8e20abccc8d3cefa83cc517) | [4.46](https://stellar.expert/explorer/testnet/tx/680f64c21076719fc2063af2c20952360cdf81df64bd6de5b145e76c174274b8), fee and tip |
| [School garden](https://salapi.app/cause/v4-1), 20 Dec<br>An older cause, paid in stages after proof and ratings | 54 USDC from 3 donors ([one of them](https://stellar.expert/explorer/testnet/tx/bfecb0a24344efa60b8add5c00355c98206f48f4a98e7c9f3ec126f3b1a71807)) | [50.22](https://stellar.expert/explorer/testnet/tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546) | [Proof](https://stellar.expert/explorer/testnet/tx/1cef617179e33b29b17b1e00749b6777220c16d2694bf6578717b136715f411c), [3 ratings](https://stellar.expert/explorer/testnet/tx/298357cdddde7e3e724b560fc09958979da5ce74f5d33c0532218221e570b3ba) | [2.70](https://stellar.expert/explorer/testnet/tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba) |

The contracts run on Testnet and cannot be upgraded:

| Contract | Source | On StellarExpert |
|---|---|---|
| Cause v5, for new causes | [`cause-campaign-v5`](contracts/cause-campaign-v5) | [`CD6VO6I6…WDIL`](https://stellar.expert/explorer/testnet/contract/CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL) |
| Cause v3, for causes made from 20 to 24 December | [`cause-campaign-v3`](contracts/cause-campaign-v3) | [`CAMC4NZI…PV55`](https://stellar.expert/explorer/testnet/contract/CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55) |
| Cause v2, for USDC causes made before 20 December | [`cause-campaign-v2`](contracts/cause-campaign-v2) | [`CAJB74NE…TLBH`](https://stellar.expert/explorer/testnet/contract/CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH) |
| Tip router | [`tip-router`](contracts/tip-router) | [`CDOLKWJ4…UOF2`](https://stellar.expert/explorer/testnet/contract/CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2) |
| Username registry | [`username-registry`](contracts/username-registry) | [`CDDINUQX…M4G3`](https://stellar.expert/explorer/testnet/contract/CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3) |

Full IDs and earlier contracts are in [the deployment record](docs/operations/deployments.md).

## What works today

| Feature | Status |
|---|---|
| Start a cause, donate, tip an organizer | Live on Testnet |
| Withdraw a cause's donations any time, with a public note, to an exchange address (a practice account on Testnet) | Live on Testnet |
| Claim the organizer fee and tips after proof | Live on Testnet |
| Refunds of what was never withdrawn, from 60 days after a cause's deadline or at once if Salapi stops it | Built and tested in code. None has opened yet |
| Older causes: payouts after proof and three donor ratings, refunds when deadlines are missed | Live on Testnet |
| Send USDC by `@username`, receive it, withdraw it to another Stellar wallet | Live on Testnet |
| Phone and computer versions, in English, Tagalog, Indonesian and Vietnamese | Live |
| Add money and withdraw in a local currency through the [Stellar test anchor](https://testanchor.stellar.org) (SEP-24). The USDC moves on Testnet, the bank side is simulated | Live on Testnet |
| Add money and cash out with real GCash, QRIS, bank or card payments | Not connected yet |
| [Non-custodial wallets](#who-holds-the-keys) | Tried on Testnet, and built for sending, donating and withdrawing USDC. Not open to users yet. We switch them on before Mainnet |
| Mainnet | Planned |

## Why Stellar

- **The rules are public code.** Soroban contracts hold the donations and enforce the split and the refunds.
- **Usernames work outside Salapi.** Each one is a Stellar federation address, such as [`ariqhermawan*salapi.app`](https://stellar.expert/explorer/testnet/search?term=ariqhermawan*salapi.app).
- **A route to local cash.** Stellar anchors (SEP-24) are the planned way in and out. Salapi's Add money and Withdraw work with the Stellar test anchor on Testnet. No partner that moves real local money is connected yet.

<a name="built-during-full-orbit-14-to-29-december-2026"></a>

## Built during Full Orbit (since 14 December 2026)

Salapi existed before this hackathon: sending USDC by `@username`, network fees paid by Salapi, and causes paid in stages after proof were already live on Testnet. This is the main work merged in the submission period:

| Work | Pull requests |
|---|---|
| Cause v5, the contract every new cause uses: organizers withdraw donations any time, their own pay waits for proof, and donors can take back what was never withdrawn. With its app screens, its own signing key and [a full test run on Stellar](#proof-on-stellar) | [#624](https://github.com/Ariqhermawan/salapi/pull/624), [#653](https://github.com/Ariqhermawan/salapi/pull/653), [#664](https://github.com/Ariqhermawan/salapi/pull/664), [#673](https://github.com/Ariqhermawan/salapi/pull/673), [#695](https://github.com/Ariqhermawan/salapi/pull/695), [#696](https://github.com/Ariqhermawan/salapi/pull/696), [#720](https://github.com/Ariqhermawan/salapi/pull/720), [#729](https://github.com/Ariqhermawan/salapi/pull/729), [#730](https://github.com/Ariqhermawan/salapi/pull/730) |
| Add money and withdraw in a local currency with the Stellar test anchor (SEP-10 and SEP-24). The USDC moves on Testnet ([in](https://stellar.expert/explorer/testnet/tx/ecdf9a2b1d14ffdcd923b96bf7cc4df544ecd83cec87147b05064f8325cbb822), [out](https://stellar.expert/explorer/testnet/tx/5cf2285aae48d224fd191d2c562c43fd1794bc4ccbf9741e32749c65981059f1)), the bank side is simulated | [#741](https://github.com/Ariqhermawan/salapi/pull/741), [#742](https://github.com/Ariqhermawan/salapi/pull/742) |
| [Non-custodial wallet](#who-holds-the-keys) with a passkey, tried on Testnet on 16 December and built for sending, donating and withdrawing USDC, not open to users yet | [#582](https://github.com/Ariqhermawan/salapi/pull/582), [#583](https://github.com/Ariqhermawan/salapi/pull/583), [#740](https://github.com/Ariqhermawan/salapi/pull/740) |
| Cause v3, the contract before v5: the organizer fee is claimed apart from the cause money | [#611](https://github.com/Ariqhermawan/salapi/pull/611), [#614](https://github.com/Ariqhermawan/salapi/pull/614), [#615](https://github.com/Ariqhermawan/salapi/pull/615) |
| One fixed 2% fee on new causes and profile tips, all of it to Salapi. The tip router was deployed again for it | [#707](https://github.com/Ariqhermawan/salapi/pull/707), [#727](https://github.com/Ariqhermawan/salapi/pull/727), [#745](https://github.com/Ariqhermawan/salapi/pull/745) |
| Payout safety: a report or a Salapi admin can put a cause's payouts on hold, older causes wait 24 hours after the third rating, a stopped cause's unsent withdrawal goes back to its donors, and each wallet has a daily limit on the network fees Salapi pays | [#662](https://github.com/Ariqhermawan/salapi/pull/662), [#666](https://github.com/Ariqhermawan/salapi/pull/666), [#710](https://github.com/Ariqhermawan/salapi/pull/710), [#724](https://github.com/Ariqhermawan/salapi/pull/724), [#760](https://github.com/Ariqhermawan/salapi/pull/760) |
| A daily job that extends the contracts' lifetime on Stellar before they expire | [#472](https://github.com/Ariqhermawan/salapi/pull/472) |
| More for organizers on Cause v5: change the exchange address while money still waits, send the fee and tips on to that address (a practice account on Testnet), pause, hide or end a cause, and correct a new one in its first 15 minutes | [#714](https://github.com/Ariqhermawan/salapi/pull/714), [#719](https://github.com/Ariqhermawan/salapi/pull/719), [#718](https://github.com/Ariqhermawan/salapi/pull/718), [#780](https://github.com/Ariqhermawan/salapi/pull/780) |
| Money history for each cause since Cause v2: every withdrawal that arrived, with its proof photos, also on the organizer's public profile | [#726](https://github.com/Ariqhermawan/salapi/pull/726) |
| A real ID and selfie check for organizers, with Didit | [#557](https://github.com/Ariqhermawan/salapi/pull/557), [#739](https://github.com/Ariqhermawan/salapi/pull/739) |
| Donate on one screen, each fee explained, amounts in local currency | [#584](https://github.com/Ariqhermawan/salapi/pull/584), [#585](https://github.com/Ariqhermawan/salapi/pull/585), [#684](https://github.com/Ariqhermawan/salapi/pull/684) |
| Web version for computers, a new landing page, faster first visit, previews for shared links | [#453](https://github.com/Ariqhermawan/salapi/pull/453), [#463](https://github.com/Ariqhermawan/salapi/pull/463), [#474](https://github.com/Ariqhermawan/salapi/pull/474), [#697](https://github.com/Ariqhermawan/salapi/pull/697), [#648](https://github.com/Ariqhermawan/salapi/pull/648), [#670](https://github.com/Ariqhermawan/salapi/pull/670), [#643](https://github.com/Ariqhermawan/salapi/pull/643) |
| A calmer phone app: a cause opens in a popup with all its photos, Activity is one list with each tip inside its gift, people can be tapped to see their profile, and Back is quick | [#759](https://github.com/Ariqhermawan/salapi/pull/759), [#777](https://github.com/Ariqhermawan/salapi/pull/777), [#785](https://github.com/Ariqhermawan/salapi/pull/785), [#786](https://github.com/Ariqhermawan/salapi/pull/786), [#788](https://github.com/Ariqhermawan/salapi/pull/788) |
| Less waiting: on a computer the donate popup is made ready before the click, Activity is loaded before the tap and kept on the device for seven days, and a comment you just posted can be opened right away | [#795](https://github.com/Ariqhermawan/salapi/pull/795), [#797](https://github.com/Ariqhermawan/salapi/pull/797), [#799](https://github.com/Ariqhermawan/salapi/pull/799), [#801](https://github.com/Ariqhermawan/salapi/pull/801), [#802](https://github.com/Ariqhermawan/salapi/pull/802) |
| The Proof tab of a cause in plain words: where the money is now, the photos and payments so far, and what happens next | [#803](https://github.com/Ariqhermawan/salapi/pull/803) |
| Clearer when something fails: a transfer with an unknown result is not paid a second time, data that could not be read is not shown as empty, and a withdrawal that failed after the USDC left stays in sight | [#778](https://github.com/Ariqhermawan/salapi/pull/778), [#779](https://github.com/Ariqhermawan/salapi/pull/779) |
| Checks that stop repeated mistakes and leaked secrets | [#689](https://github.com/Ariqhermawan/salapi/pull/689), [#691](https://github.com/Ariqhermawan/salapi/pull/691) |

Every merge: `git log origin/main --first-parent --since=2026-12-14T16:00:00Z`

## Security

- **The contracts enforce** the fee split, when refunds open and what they pay. New causes hold the organizer's fee and tips until a proof. Older ones pay out only after a proof and three donor ratings.
- **Salapi's server enforces the rest:** that a proof has photos, the $15 first withdrawal, and the pauses after a report. A Salapi admin can also hold a cause: until it is released, the app takes no gifts for it and pays nothing out to its organizer. A hold does not open refunds, and it does not block them.
- **You still trust Salapi on Testnet.** One server holds the encrypted wallet keys and Salapi's approval keys. [Moving the wallet keys out](#who-holds-the-keys) comes before Mainnet.
- **Photos and ratings are not proof of delivery.** The contract cannot tell whether a photo is true, and in new causes nobody approves it before the organizer's pay opens. Since 24 December 2026, [Didit](https://didit.me) checks an organizer's real ID and selfie before a new cause starts. That check is about the organizer, not about who receives the help, and earlier causes started without it.

The full model, with known tradeoffs, is in [`SECURITY.md`](SECURITY.md).

## What comes next

1. Connect real local cash in and out through a licensed partner, in place of the Stellar test anchor.
2. Get an independent security review of the contracts.
3. Switch on [the wallet only you can sign with](#who-holds-the-keys).
4. Run a small Mainnet pilot, once lawyers confirm what it needs in Indonesia and the Philippines.

<a name="run-it-locally"></a>

## How to run

**The live app needs no setup.** Open [the causes on salapi.app](https://salapi.app/causes), or continue with Google
for a wallet and 100 test USDC. It runs on Stellar Testnet.

### The demo, with one command

You need [Node.js](https://nodejs.org) 22.12 or newer. There is no account to make, no secret and no `.env` file.

```bash
git clone https://github.com/Ariqhermawan/salapi.git
cd salapi/web
npm ci
npm run demo                 # http://localhost:3000
```

The demo is the app's own code with **sample data**. Nothing is sent to Stellar, and its receipts are made up. Good places to start:

| Open | What it shows |
|---|---|
| [`/cause/v5-1`](http://localhost:3000/cause/v5-1) | A cause, as donors see it: the organizer's fee, the gifts and the proof |
| [`/donate/v5-1`](http://localhost:3000/donate/v5-1) | How a gift is split, before you give |
| [`/manage/v5-1`](http://localhost:3000/manage/v5-1) | The organizer's side: withdraw, add photos, then claim the fee and tips |
| [`/send`](http://localhost:3000/send) | Sending to a `@username` |

The list beside the phone also opens screens that are not in the live app today. For real Testnet transactions, use the
live app or [the links above](#proof-on-stellar).

### The contracts

You need [Rust](https://rustup.rs). On Windows, use WSL. From the top folder:

```bash
rustup target add wasm32v1-none
cargo test --workspace --locked
cargo build --workspace --target wasm32v1-none --release --locked
```

To see that the contracts are live, this reads them from Stellar Testnet. It needs no secret and changes nothing. From `web/`:

```bash
node --experimental-strip-types scripts/contract-ttl.mts
```

### The full app, with your own services

Signing in and saved data need a [Supabase](https://supabase.com) of your own. Make a new project there, or run one on your
computer with [Docker](https://docs.docker.com/get-docker/). From `web/`:

```bash
npm ci
node scripts/fresh-database.mjs    # puts all the SQL in one folder, .database, in the order it has to run
```

Then run that SQL, one of these two ways:

```bash
# A new project on supabase.com. Its address is under Connect > Session pooler, and your database password goes in it
npx supabase@3.8.0 db push --workdir .database --remote="postgresql://..."

# A Supabase on your computer. It runs the SQL as it starts, and then shows its address and keys
npx supabase@3.8.0 start --workdir .database
```

And start the app:

```bash
cp .env.example .env.local         # then fill in the values below
npm run dev                        # http://localhost:3000
```

| Setting | What it is for |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase: its address, its public key and its secret key. Without them the app opens, but causes can't load |
| `WALLET_ENC_KEY` | Encrypts the wallet keys. Make one with `openssl rand -base64 32` |
| `SALAPI_USDC_ROLLOUT` | `default` uses USDC, as the live app does |

Every other setting is optional, and [`web/.env.example`](web/.env.example) explains each one.

To sign in, add a user with an email and a password in the Supabase dashboard (Authentication > Users; on your computer that
is http://127.0.0.1:54323), then open [`/signin?email=1`](http://localhost:3000/signin?email=1). The first time you sign in,
the app makes your Testnet wallet. Google sign-in needs a Google client of your own:
[Supabase explains how](https://supabase.com/docs/guides/auth/social-login/auth-google). On supabase.com you switch it on in the
dashboard; on your computer, under `[auth.external.google]` in `web/.database/supabase/config.toml`, and then you run the CLI's
`stop` and `start` again.

Your copy starts with no causes and no test USDC. It uses the same Testnet contracts as salapi.app, so a username you claim in
your copy is taken there too.

To update after a `git pull`, run `node scripts/fresh-database.mjs` again, and then the same `db push`, or on your computer
`npx supabase@3.8.0 migration up --workdir .database`. Only the new SQL runs.

**Creating a cause is not part of this setup.** It needs your own deployment of [the contract](contracts/cause-campaign-v5) and
changes to the code.

[A workflow](.github/workflows/fresh-install.yml) follows these steps on an empty machine whenever the SQL changes: a new person
signs in with an email, saves something, and finds it again on a second device. That test leaves out Google sign-in, a project
on supabase.com itself, photo uploads, donations and sending.

Found a bug? Open an [issue](https://github.com/Ariqhermawan/salapi/issues). For
a security problem, read [`SECURITY.md`](SECURITY.md) first and keep the details
out of public issues. [`CONTRIBUTING.md`](CONTRIBUTING.md) explains how the team works.

## License

[MIT](LICENSE), for the web app and the contracts.

<sub>Salapi is independent software, not affiliated with or endorsed by the Stellar Development Foundation, Circle or any other company named here. Stellar is a trademark of the Stellar Development Foundation. USDC is a trademark of Circle Internet Group, Inc. or its affiliates. All other trademarks belong to their owners.</sub>
