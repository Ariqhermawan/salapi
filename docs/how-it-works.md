# How Salapi works

The longer version of the [README](../README.md): the money rules, organizer
pay, sending by `@username` and how the parts fit together. Everything here runs
on Stellar Testnet with test money.

## The split

Organizers choose a fee of 0% to 5% for each cause. For a $10 donation to a new cause:

| | Organizer fee 5% | Organizer fee 0% |
|---|---|---|
| Organizer | $0.50 | $0.00 |
| Salapi (fixed 2%) | $0.20 | $0.20 |
| **The cause gets** | **$9.30** | **$9.80** |

A tip given with the donation goes to the organizer, less 2% to Salapi. A tip on
an organizer's profile runs through a separate contract and pays the same 2% to
Salapi.

## Withdrawals, proof and refunds

Every new cause runs on
[Cause v5](https://stellar.expert/explorer/testnet/contract/CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL).
The organizer can take out the cause money first, so they don't have to cover the
costs themselves. Their own pay waits for proof.

- **Withdraw any time.** Until refunds open, the organizer can withdraw $15 or more at
  a time, or all that is left if that is less, with a public note saying what it is
  for. Each withdrawal needs a permit signed by Salapi, which gives none while it
  reviews a report on the cause. The first one to a new address is fixed at $15, or
  all that is left if that is less, so a wrong address costs little. Only money whose
  payment did not go out can be sent whole to a changed address.
- **Proof opens the organizer's pay.** The fee and tips stay in the contract until
  the organizer posts photos of what the money bought. Nobody approves the photos
  first, and no donor ratings are needed. An open report holds the photos back, for
  at most 23 days.
- **Refunds.** From 60 days after the deadline, donors can take back their part of
  what was never withdrawn, less 2%. Refunds stay open for one year. Money already
  withdrawn and tips are not refunded.
- **If Salapi holds a cause,** the app takes no gifts for it and pays nothing to its
  organizer until an admin releases it. This works for older causes too. A hold does not
  open refunds or block them, and the contract's dates keep running.
- **If Salapi stops a cause,** refunds open at once, also for one year, with nothing
  more taken off. If no proof had opened them yet, donors also get back their part of the
  organizer's fee and 98% of their tips. The other 2% went to Salapi when they gave.
  A withdrawal that had not left for the organizer's exchange goes back too, to the
  donors whose money was in it, in proportion to their share at that moment, less the 2% it
  already paid and with no time limit.
- **What goes to Salapi.** The whole fixed 2%, from each withdrawal, each refund and
  each tip. After the refund year, so does what nobody claimed from the contract, and any fee or tip
  that no proof ever opened.

On 24 December 2026 the Salapi team tested the full cycle on this contract with
[one test cause](https://salapi.app/cause/v5-1): a gift of 50 USDC, three withdrawals
sent on to a practice account that stands in for an exchange, photos, and the
organizer's fee, once to that practice account and once to their own wallet. The gift
came from the organizer's own test account. A gift with a 2 USDC tip was tested on
23 December, on
[an earlier v5 contract](https://stellar.expert/explorer/testnet/contract/CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2),
which still paid 1% to the shared disaster fund. The contract in use now does not.

### Older causes

Causes made before Cause v5 opened keep the rules of their own contract:

- **The split.** The same amounts, but the fixed 2% is split in half: 1% for Salapi
  and 1% for a shared fund for disasters.
- **Paid in stages.** A stage can be paid out after the organizer posts proof
  and at least three donors to that stage rate it, whatever the stars. In
  causes made since 20 December 2026 the organizer claims the fee after the payout.
  In earlier ones it is paid together with it.
- **A wait before money leaves.** Salapi's server waits 24 hours after the third
  rating. An open report about the cause holds the payout longer, until day 23
  after that rating at most. A hold by a Salapi admin has no end date.
- **Refunds.** If a cause misses its deadlines, donors can claim back everything
  given to stages not yet paid out, fees included.
- **The shared disaster fund** pays out only with two of three Salapi signers and a
  short wait, with a cap of 20% of the pool per 24 hours.

## Organizer pay

**It is not guaranteed.** It depends on what donors give. A percentage fee can
also tempt an organizer to exaggerate, so it is capped at 5%, shown before you
give, and claimable only after proof. Running a cause still takes time, a real
need, and proof of how the money was used.

| | Donation platforms we checked (Dec 2026) | Salapi (Testnet) |
|---|---|---|
| Organizer pay | No built-in organizer fee found in their terms | Optional fee of 0% to 5%, set per cause, shown before you pay |
| Tips | On GoFundMe, WhyDonate and Ketto, tips go to the platform | Go to the organizer, less a fixed 2% |
| Proof | Platform records and organizer updates | A public Stellar receipt for each donation, fee, tip and payout |

<sub>Checked: the public terms of [GoFundMe](https://www.gofundme.com/c/terms), [Givebutter](https://givebutter.com/terms), [GoGetFunding](https://gogetfunding.com/terms-and-conditions/), [JustGiving](https://www.justgiving.com/about/info/terms-of-service), [Ketto](https://www.ketto.org/terms-of-use), [Milaap](https://milaap.org/about-us/terms-and-conditions) and [WhyDonate](https://whydonate.com/terms-and-conditions). Some platforms may allow organizer pay case by case.</sub>

Before real money, organizers will need to meet local fundraising rules, which
can include a permit, a registered organization and identity checks.

## Sending by `@username`

- **No address to copy.** You send to `@username` instead of a 56-character
  wallet address. The same name works across borders.
- **Checkable on chain.** Every username is also a Stellar federation address.
  Look up [`ariqhermawan*salapi.app`](https://stellar.expert/explorer/testnet/search?term=ariqhermawan*salapi.app)
  on StellarExpert with the network set to Testnet.
- **No XLM to buy.** Salapi pays the network fee and the reserve that opens a
  new account, so a new wallet starts with 0 XLM. The current limits are in
  [the fee sponsorship notes](usdc-migration/FEE-SPONSORSHIP.md).
- **What it costs.** Salapi takes no fee for sending to a `@username`.
  Withdrawing to another Stellar wallet has a $0.25 Salapi fee.

## How the parts fit together

```mermaid
flowchart LR
  A["Phone or computer<br/>Next.js web app"] --> B["Salapi server<br/>checks, signs, pays the fee"]
  B --> C["Stellar Testnet<br/>Soroban RPC, Horizon"]
  C --> E["Contracts<br/>Cause, Disaster fund,<br/>Tip router, Usernames"]
  B --> D[("Supabase<br/>accounts, encrypted keys")]
```

## Wallets on Mainnet

Before real money, Salapi plans to move to wallets that users hold themselves,
built with [Turnkey](https://www.turnkey.com). The key would stay in Turnkey's
secure hardware and be used only when the user approves with a passkey, so a
breach of Salapi's servers would not expose wallet keys.

1. **Salapi prepares** the transaction, unsigned, and keeps it as a review.
2. **The user approves it** on a separate signing page. That page reads the
   transaction itself and shows what it will do before it asks for the passkey.
3. **Turnkey signs** with the user's key. Salapi checks that the signature
   belongs to exactly this transaction.
4. **Salapi wraps it** in a fee bump and pays the XLM. A fee bump cannot change
   the transaction inside, so this needs no access to the user's key.
5. **Stellar records it.**

- **Mainnet wallets will be new.** An address comes from its key. Each user will start
  on Mainnet with a new key that Salapi's server has never held, and so with a new
  address. Testnet money, which has no value, does not move with them.
- **On Testnet, moving a wallet keeps its address.** The passkey's key is added to
  the same Stellar account, then the key on Salapi's server loses its right to
  sign. Anyone can check both steps on chain.
- **Still a `G` address.** Each wallet stays a classic Stellar account, so a user
  could send USDC to an exchange that supports USDC on Stellar and serves their
  country.
- **What Salapi would still control:** the keys that approve cause payouts and
  withdrawals, the disaster fund's signers, and whether it pays the network fee.
- **Not covered yet:** wallets that run a cause. Creating one, sending proof and
  withdrawing from it still need the key on Salapi's server.
- **Not in these wallets yet:** adding or withdrawing a local currency, claiming a
  username and deleting an account.
- **A passkey is the only way in.** Someone who loses every copy of it loses the
  wallet, and Salapi cannot recover it. More ways to recover are still to be
  designed.

The code covers sending, donating and withdrawing USDC so far
([#582](https://github.com/Ariqhermawan/salapi/pull/582),
[#583](https://github.com/Ariqhermawan/salapi/pull/583),
[#740](https://github.com/Ariqhermawan/salapi/pull/740)). It sits behind a list of
allowed accounts and is not open to users yet. The full plan is in
[the wallet design](noncustodial-wallet/DESIGN.md) (in Indonesian). We are
confirming with lawyers what this means in Indonesia and the Philippines.

See also: [`SECURITY.md`](../SECURITY.md) for what you still have to trust,
[the deployment record](operations/deployments.md) for every contract, and
[`instawards`](instawards) for the milestone reports, the newest from December 2026.
