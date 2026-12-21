# Contributing to Salapi

Thank you for looking at Salapi. The code is public so that anyone can read it,
check it against the contracts on Stellar Testnet, and reuse it under the
[MIT license](LICENSE).

**We are not accepting outside code contributions yet.** The contracts and the
money flows still change often, so please do not open a pull request; it will
not be merged. Bug reports help us a lot, and you are free to fork.

## Report a bug

Open a [GitHub issue](https://github.com/Ariqhermawan/salapi/issues) with:

- the screen or link where it happened, and what you did just before;
- what you expected, and what you saw instead;
- your device, browser, and language in the app;
- a screenshot, if it helps;
- the Stellar Testnet transaction link, if a payment is involved.

Issues are public. Leave out passwords, wallet secret keys, email addresses, and
anything else you would not post online.

## Report a security problem

Do not describe a vulnerability in a public issue. Report it privately, as
[`SECURITY.md`](SECURITY.md) asks. If the repository's
[Security tab](https://github.com/Ariqhermawan/salapi/security) does not show a
"Report a vulnerability" button, open an issue that only says you need a private
contact, with no details.

`SECURITY.md` also lists the tradeoffs we already know about on Testnet.

## How the team works

- **Testnet only.** No real money and no Mainnet keys.
- **One topic per pull request**, on a branch cut from the latest `main`. Each
  pull request says what was tested and what was not checked.
- **CI must be green** on the exact commit that is merged, with `main` not
  having moved since: contract tests and WASM builds, type check, lint and unit
  tests, browser tests with Playwright, and a scan of the code that handles
  money.
- **Money moves in three steps:** prepare, confirm, reconcile. A payment that
  times out is looked up by its transaction hash before anything is sent again.
- **No pretend results.** A success screen appears only after the transaction is
  confirmed on Testnet, and features that are not connected stay disabled.
- **Four languages.** Text in the app ships in English, Tagalog, Indonesian and
  Vietnamese together.
- **Merged is not the same as live.** After a merge we check the deployment on
  [salapi.app](https://salapi.app).

To run the project on your own machine, see
[Run it locally](README.md#run-it-locally).
