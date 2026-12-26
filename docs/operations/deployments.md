# Salapi — Stellar Testnet Deployment Evidence

## Contracts in use (24 December 2026)

This page is a dated log, so older sections below describe older contracts. These are the ones that matter today. All run on
Stellar Testnet, and the app pins them in `CONTRACTS` (`web/lib/server/stellar.ts`).

| Contract | ID | Used for |
|---|---|---|
| Cause v5 · USDC | [`CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL`](https://stellar.expert/explorer/testnet/contract/CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL) | New causes, since 24 Dec 2026 |
| Cause v3 · USDC | [`CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55`](https://stellar.expert/explorer/testnet/contract/CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55) | Causes made from 20 Dec 2026 until Cause v5 opened |
| Cause v2 · USDC | [`CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH`](https://stellar.expert/explorer/testnet/contract/CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH) | Earlier USDC causes |
| Disaster Vault v4 · USDC | [`CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75`](https://stellar.expert/explorer/testnet/contract/CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75) | The shared disaster pool |
| Tip router | [`CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2`](https://stellar.expert/explorer/testnet/contract/CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2) | USDC tips since 25 Dec 2026 |
| First tip router | [`CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW`](https://stellar.expert/explorer/testnet/contract/CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW) | Archive: USDC tips from 13 to 25 Dec 2026 |
| Username registry | [`CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3`](https://stellar.expert/explorer/testnet/contract/CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3) | `@username` to wallet |
| Cause v2 · XLM | [`CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z`](https://stellar.expert/explorer/testnet/contract/CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z) | Archive: old causes, refunds and payouts |

## Revamp integration on 26 November 2026

The local app used a separate Supabase instance and disposable Testnet wallets for these browser runs. The `salapi.app` configuration was not used.

| Flow | Verified result | Testnet evidence |
| --- | --- | --- |
| D1 wallet and D4 campaign | A signed-in user sent 1 XLM. QA campaign #35 went through creation, donation, proof, two approvals and payout. The final escrow was 0 XLM. | [D1 confirmation receipts](../instawards/week-1-d1-confirmation-evidence.md) |
| Scheduled Arisan | The host created room #1. A second wallet joined without a deposit and then contributed 0.5 XLM. Start stayed disabled with incomplete funding. The host cancelled, the contract reported `Dissolved` and the room pool returned to 0 XLM. | [Contract](https://stellar.expert/explorer/testnet/contract/CC6FH4DNOCXAZM5Z6BTZ7G6IJKPLACXUZRW4I5QCZEHRNRYRNLYYEMAL) · [Create](https://stellar.expert/explorer/testnet/tx/924fb7db7d1b8bdf937ca31e722d70588088862632b393cc0410ac4ae1370970) · [Join](https://stellar.expert/explorer/testnet/tx/50464a33f8ec8292f98c93cb0e823f12288247b06d3cdcb1a22c585054c9ec6d) · [Deposit](https://stellar.expert/explorer/testnet/tx/292984df986cce1dbbb32baedb967d86bf9e9cd0ea71d9cbe41ae2cb8a5682e8) · [Cancel](https://stellar.expert/explorer/testnet/tx/c1f6baabf25fec9dfca07ec69d8cb0bbf0b8cde66f7bd9a646a2619744e66653) |

The application now uses that validated scheduled-only contract by default for
scheduled room creation, room reads and member identity reads. An optional
`ARISAN_SCHEDULED_CONTRACT` may override it after the replacement passes the
same Testnet capability checks. Legacy and installment room IDs are unchanged.
| Disaster Vault | The vault accepted 5 XLM while payouts were paused. Two signer wallets approved resuming payouts. A 1 XLM payout then required two approvals and stayed disabled for the on-chain 20-ledger wait. Execution succeeded once the wait elapsed. A subsequent contribution appeared in the app's Public proof tab. | [Contract](https://stellar.expert/explorer/testnet/contract/CDLX5RMGGZJ35EI7DCEGZ3CSSNFFETPSQGVJZPVB5N6XZHFEEOCIVEP5) · [Contribution](https://stellar.expert/explorer/testnet/tx/b7e5f41b604cee272de392123724b60dd3455456df1e87a5888b195afab14a2a) · [Second payout approval](https://stellar.expert/explorer/testnet/tx/1f72983b1b48903ede3a6748a62fc4495cfcf5809d9424473b737f832eeaf3b2) · [Execute](https://stellar.expert/explorer/testnet/tx/e364743a22b54f7fd0e2e73860676670a87bf19710eefc78465eb14bf3d91944) · [Public proof entry](https://stellar.expert/explorer/testnet/tx/4102fbd395ea7ffeabeff64fa2c5823abc36cb07c80322e8249bd3d2663cbb00) |

Referral attribution was exercised in the local browser with Supabase password
sign-in. A newly created test account followed an invite link and increased only
the inviting account's count. Signing in again through another invite preserved
the first attribution. An older account did not count as a new invite, and both
referral tables denied anonymous reads. Referral records are stored in Supabase.
The signup question also recorded a manual invite code and a Community answer.
An unrecognized code left the question unanswered. A valid answer resumed the
original Receive or Activity screen. A referral link skipped the question.

A second scheduled Arisan room held 0.9 XLM from three funded members after
the cutoff passed. The host cancelled it in the browser. The Testnet contract
reported `Dissolved` and a pool of 0 XLM.
[Refund receipt](https://stellar.expert/explorer/testnet/tx/005a9616fd92b59dd0cac86f682afb5baca67114145328bf336d6c1c17bf5275).

## Disaster Vault v4 app default — Testnet

The app's immutable default pair-payout deployment is
[`CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK`](https://stellar.expert/explorer/testnet/contract/CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK).
Read-back verified v4, three distinct guardian signers, the native Testnet XLM
SAC, a 20% cap, and a 20-ledger timelock. The app uses this default when
`DISASTER_V4_CONTRACT` is unset or empty. An explicit override must have a
valid contract address and pass those same on-chain checks before an action is
enabled; a malformed override fails closed. The original D3 pool continues to
use `DISASTER_CONTRACT` independently.

At read-back ledger 6,008,597, the pool and `total()` were 80,000,004 stroops
(8.0000004 XLM), `paused = false`, `spent_24h = 20,000,001`, and
`allowance = 0` against the current 16,000,000-stroop cap. The UI must wait for
the rolling cap to recover before enabling another full 20% payout.

The prior pair-payout transaction
[`24e9d244…0dae5`](https://stellar.expert/explorer/testnet/tx/24e9d24496de8a4f0d3cf0199dd92e895c8552a4c083376befde994dcd70dae5)
released 10,000,000 and 10,000,001 stroops to two QA wallets from a
100,000,005-stroop pool. `total()` read back as 80,000,004 stroops. Those
destinations are QA accounts, not NGOs; the contract history proves the pair
transfer path only.

## Disaster Vault v4 pair payout acceptance — Testnet on 2026-12-01

An isolated acceptance run deployed the current v4 WASM with six disposable,
in-memory Testnet wallets. The deployment was not configured in the app. Read
back confirmed three guardian signers, the native Testnet XLM SAC, a 20% cap,
and a 20-ledger timelock. The donor contributed 1 XLM while paused; two of the
three guardians unpaused the vault and assigned two QA wallets. An unassigned
wallet's acceptance was rejected, then both assigned QA wallets accepted.
After two guardian approvals and the required delay, one `execute` transaction
sent 0.1 XLM to each QA wallet. The pool and `total()` both read back as 0.8
XLM. These destinations are disposable QA accounts, not NGOs; this run does not
prove organization identity, independent custody, aid delivery, or a hosted
app deployment.

| Contract | WASM hash | Pair payout transaction |
|---|---|---|
| [`CALRYN752LXVEOT3LML6QCACNBVMUNNO6TSIV4L76JRAAII5RURYVMSX`](https://stellar.expert/explorer/testnet/contract/CALRYN752LXVEOT3LML6QCACNBVMUNNO6TSIV4L76JRAAII5RURYVMSX) | `001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74` | [`9ac1646f…45338a`](https://stellar.expert/explorer/testnet/tx/9ac1646f9d1b540f65110f13783453946a7334c71cf96f3512e1e8e0f245338a) |

The [public acceptance archive](../evidence/disaster-v4-testnet-acceptance.json)
includes the upload/deploy, contribution, assignment, acceptance, approval,
early-execution rejection, final execution receipts, and final balance reads.

## USDC deployments — Cause v2 · USDC and Disaster Vault v4 · USDC (deployed 4 Dec 2026, pinned)

**Status: deployed on Stellar Testnet on 4 Dec 2026 and pinned in code (PR-06)** as
`CONTRACTS.disasterV4Usdc` and `CONTRACTS.causeCampaignV3Usdc` (`web/lib/server/stellar.ts`), the registry
entries `usdc-v4` (`web/lib/server/vaultDeployments.ts`) and `v3` (`web/lib/server/causeDeployments.ts`). No contract
id comes from the environment. With `SALAPI_USDC_ROLLOUT` unset (`off`) nothing users see or do changes: the USDC
cause is addressable by link (`/cause/v3-N`, `/api/public/cause-campaign-v3/…`), listed nowhere, and no write path
selects it (new causes stay on Cause v2, contributions on CB76). Since PR-08/PR-09 a preview owner
(`SALAPI_USDC_ROLLOUT=preview` with their id in `SALAPI_USDC_ROLLOUT_OWNERS`) creates causes on v3, and a gift or a goal
edit on a v3 cause is exact USDC (`cents × 100,000` units, no market quote). A gift follows the cause, not the phase
(DESIGN [C10]): an existing v3 cause takes gifts by link in every phase. Release and refund on v3 first check that every
paid `G…` account (beneficiary, organizer, the Salapi receiver read from instance storage) holds an authorized USDC line.
The XLM deployments `CABBME6V…RD6Z` and `CB76BBGX…C4VK` stay live and unchanged as the read-only archives.

Both instances reuse the bytecode already installed for the XLM deployments, with `--wasm-hash`; nothing was rebuilt or
uploaded. ("Audited" in the read-back below means reviewed by the team; no independent audit has been done.) The
constructors have no admin, setter or upgrade, so these arguments are permanent. A Testnet reset or any different id
is a new deployment and a new code change through this same process (design R18).

| Item | Disaster Vault v4 · USDC (deployed first) | Cause Campaign v2 · USDC (deployed second; route prefix `v3`) |
|---|---|---|
| Contract | `CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75` | `CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH` |
| WASM hash | `001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74` (same as `CB76…`) | `5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851` (same as `CABBME…`) |
| Deploy transaction | `56ee5ac8f153a42ccd47a24e61de6329e7c34d35fa3a63133d91e41e8c984883` | `cb84e9c9fdb626e5c32e2a78dc9083cf1bfa9c73d0dfdf86939f97fe658cb4ce` |
| Ledger (close time) | 6069842 (2026-12-04T08:27:37Z) | 6069852 (2026-12-04T08:28:27Z) |
| Deployer (`STELLAR_SOURCE` alias `salapi-usdc-deployer-20261204`, Friendbot-funded, no privilege) | `GAPEMHMEIJOVXARK3N6SKGSZ26WFAZTEIZT7W3FNSFFVCY5DJRRO2ZHQ` | the same |
| Token | Circle Testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | the same USDC SAC |
| Other constructor arguments | `signers` = `GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG`, `GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS`, `GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE` (the three `CB76…` guardians; the owner confirmed the reuse on 4 Dec 2026), `cap_bps` = 2000, `timelock_ledgers` = 20 | `vault` = `CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75` (never `CB76…`), `salapi` = `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT` (the withdraw-fee wallet, authorized USDC trustline), `attestor` = `72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7` (`GBZOL54M…OBN5`, the same key as `CABBME…`; the app signs with `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET`) |
| Read-back at deploy | 17 PASS · 0 FAIL (vault script, ledger 6069842) | 27 PASS · 0 FAIL (cause script, ledger 6069852) |
| State at deploy | `paused: true`, balance 0, `next_id` 1; unpaused later by two guardians (runbook §3.5, after PR-10) | `NextId` 1 (no cause yet) |

The constructor arguments above were also read back from both deploy transactions on Horizon (the cause's `vault`,
`token` and `salapi` decode to the values shown).

**Storage lifetimes (TTL).** At deploy the two instances were live only until ledgers 6,190,801 (vault) and 6,190,811
(cause), about 11 Dec 2026, and the WASM code entries until 6,540,682 and 6,532,958. On 4 Dec 2026 the lead extended
all four with `stellar contract extend --ledgers-to-extend 500000` (source `salapi-usdc-deployer-20261204`; it pays the
fee only and gets no privilege):

| Entry | Live until ledger | Extend transaction |
|---|---|---|
| Disaster Vault v4 · USDC instance `CCYTNW…LIU75` | 6575455 | `0093a27bfc1f3e97a3b8e1e8387485a6ed20b85aceb023ab420ea8c174c5c7f0` |
| Cause v2 · USDC instance `CAJB74…TLBH` | 6575456 | `97cf84754e1cc0282f4caf67a7e7ce5c069b662022855f350bf33ae3dd08da29` |
| Vault v4 WASM `001feb5e…8f74` | 6575457 | `90d86577c13391678ac7b3ee5ede0cdbada700d747d5080f006f6007197f70c4` |
| Cause v2 WASM `5ac646be…d851` | 6575458 | `eb52e008ff7331c1f6d445a214d87aacf0ecf9d9c28ca373211ecc44606e0127` |

A read-only read-back at ledger 6075491 (2026-12-04T16:18:22Z) shows exactly these four values (27 PASS · 0 FAIL).
That is about 500,000 ledgers, roughly 28–34 days depending on ledger close time, so early January 2027. **The lead
extends them again before then.** An archived instance would stop every read and write of the USDC cause and vault
until it is restored.

**Extended again on 7 Dec 2026.** One `ExtendFootprintTTL` transaction with `extendTo` 2,000,000 covered all four
entries above, paid by a fresh Friendbot-funded account with no privilege
(`GAPLVI6CI4BVPLXL7TUPNB55CLYTILMXWXZQNWUOKH3ECPQMNMBXS3NR`; fee 194.1978677 Testnet XLM):
[`1cedf71b…88ffc`](https://stellar.expert/explorer/testnet/tx/1cedf71b61040d7995aff205d201da42fcf890972fbb2affba614d2036688ffc),
ledger 6111371. Read back after it: all four entries live until ledger **8111371**, roughly mid-April 2027. Nothing
about either contract changed.

**Archive deployments extended on 7 Dec 2026** (same method, fresh Friendbot fee payers, `extendTo` 2,000,000; no
contract state or authority changed). The read-only archives must stay live for refunds, releases and history:

| Entries | Transaction | Live until (read-back) |
|---|---|---|
| Cause v2 XLM `CABBME…RD6Z`, Vault v4 XLM `CB76…C4VK`, D4 `CC6D7P…37FU` (instances and WASMs) | [`ac1500db…96536`](https://stellar.expert/explorer/testnet/tx/ac1500db58abe1be914f26b789374686f4eda77ace1aeb11f07de5f6d1596536) | ledger 8111415 |
| Cause v1 `CBXKHS…C2WD` (instance and WASM) | [`39eae880…ee3ca`](https://stellar.expert/explorer/testnet/tx/39eae880797dbe6e49fb44ace39412c719126cdb0353fafb9be390207eeee3ca) | RPC reports `liveUntilLedgerSeq` 0 for this contract before and after; a `version` simulation succeeds without a restore preamble |

Only instance and code entries were extended. Per-campaign persistent entries (escrow and donor records) keep their own
TTLs; an archived one is restorable with `RestoreFootprint` by anyone.

Read-back for PR-06, before pinning (read-only: simulation, `getLedgerEntries` and Horizon GETs; nothing signed):

```bash
(cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts \
  --vault CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75 \
  --signers '["GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG","GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS","GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE"]' \
  --cause CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH \
  --fee-receiver GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT \
  --attestor 72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7 --vault-state-info)
```

```text
Read-back of the USDC deployments (runbook §3.4) · Stellar Testnet · read-only, nothing is signed or submitted
PASS  RPC network passphrase is Testnet  ·  Test SDF Network ; September 2015
PASS  Horizon network passphrase is Testnet  ·  Test SDF Network ; September 2015
INFO  Latest ledger (Horizon)  ·  6072906 closed 2026-12-04T12:42:57Z
PASS  Asset(USDC, issuer).contractId(TESTNET) == pinned USDC SAC  ·  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
PASS  USDC SAC decimals() == 7  ·  7
PASS  USDC issuer auth_required=false  ·  contracts receive USDC without authorization
PASS  USDC issuer auth_clawback_enabled=false  ·  escrow cannot fall out of step through clawback
INFO  USDC issuer auth_revocable  ·  true: Circle can freeze any holder, including these contracts
PASS  Vault v4 WASM code entry is live  ·  live until ledger 6540682 (467776 ledgers, about 27 days)
PASS  Cause v2 WASM code entry is live  ·  live until ledger 6532958 (460052 ledgers, about 26 days)
PASS  Fee receiver holds an authorized USDC trustline  ·  GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT · authorized · headroom 922337203685.4775807 USDC (limit 922337203685.4775807, balance 0.0000000, buying liabilities 0.0000000)
PASS  Attestor account is funded  ·  GBZOL54MAORZJKEDFGRIK25QZWBXLO2B4FKSSIOOZAYU7E4XOKQ4OBN5 · 9999.0000000 XLM spendable (balance 10000.0000000, reserve 1.0000000, selling liabilities 0.0000000)
PASS  Vault instance runs the audited WASM  ·  001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74
INFO  Vault instance TTL  ·  live until ledger 6190801
PASS  Vault version() == 4  ·  4
PASS  Vault config().token == USDC SAC  ·  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
PASS  Vault config().cap_bps == 2000  ·  2000
PASS  Vault config().timelock_ledgers == 20  ·  20
PASS  Vault config().signers are 3 distinct accounts  ·  GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG, GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS, GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE
PASS  Vault signers == the confirmed guardians  ·  same three addresses
INFO  Vault status()  ·  paused true · balance 0 · epoch 0 · next_id 1
PASS  Cause instance runs the audited WASM  ·  5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851
INFO  Cause instance TTL  ·  live until ledger 6190811
PASS  Cause version() == 2  ·  2
PASS  Cause token() == USDC SAC  ·  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
PASS  Cause payout_attestation_key() == attestor  ·  72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7
PASS  Cause storage Token == USDC SAC  ·  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
PASS  Cause storage Vault == the given vault  ·  CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75
PASS  Cause storage Salapi == fee receiver  ·  GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT
PASS  Cause storage Attestor == attestor  ·  72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7
PASS  Cause storage NextId == 1 (fresh)  ·  1
PASS  Cause token == vault token (fees land in a vault that accounts for them)  ·  CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA

Summary: 27 PASS · 0 FAIL · 0 WARN · 5 INFO
```

Re-run the same read-back with `--skip-fresh-state` once the vault is unpaused or the cause has campaigns: it then
reports both contracts' state as information instead of expecting a fresh deployment.

How they were deployed, kept for a redeploy after a Testnet reset (runbook §3.1–3.4 of the USDC migration design). Run it from the
repository root in one shell. Every step before `--execute` is read-only.
Unlike the runbook's sketch, both scripts are dry runs unless `--execute` is
given, and they deploy with explicit `--rpc-url`/`--network-passphrase`
(Testnet) instead of `--network testnet`, so a shell `STELLAR_NETWORK` cannot
redirect them.

```bash
# 3.0 Names only: STELLAR_SOURCE is a Stellar CLI identity alias, never a secret key.
export STELLAR_SOURCE=<cli-alias>
export USDC_VAULT_SIGNERS='["G…","G…","G…"]'   # owner Q1
export USDC_CAUSE_SALAPI_FEE_RECEIVER=G…        # owner Q2
export USDC_CAUSE_ATTESTOR_HEX=<64 hex>         # owner Q3

# 3.1 Preflight: Testnet passphrase, derived USDC SAC, issuer flags, WASM code TTLs,
#     fee receiver trustline and its headroom, attestor spendable XLM.
(cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts --preflight \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX")

# 3.2 Vault first. The first run validates, checks Testnet and prints the command; the second deploys it.
./scripts/deploy-disaster-v4-usdc-testnet.sh
./scripts/deploy-disaster-v4-usdc-testnet.sh --execute
export USDC_VAULT_ID=C…   # printed as USDC_VAULT_ID=… after a passing read-back

# 3.3 Cause second. The script simulates the vault's config() and refuses unless token == USDC SAC
#     and signers == USDC_VAULT_SIGNERS.
./scripts/deploy-cause-campaign-v2-usdc-testnet.sh
./scripts/deploy-cause-campaign-v2-usdc-testnet.sh --execute
export USDC_CAUSE_ID=C…   # printed as USDC_CAUSE_ID=…

# 3.4 Read-back (simulation and getLedgerEntries only): version, token, config, guardians, status,
#     instance storage Vault / Salapi / Attestor / NextId == 1, vault pairing, code TTLs.
(cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts \
  --vault "$USDC_VAULT_ID" --cause "$USDC_CAUSE_ID" --signers "$USDC_VAULT_SIGNERS" \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX")
```

The vault starts paused. Contributions and Cause fee transfers work while it
is paused; releases need two guardians to propose, approve and execute
`Unpause` first. Because anyone can contribute to the paused vault, the cause
script's own read-back passes `--vault-state-info`: the vault's paused, balance
and `next_id` are reported as information while the cause's `NextId == 1`
stays strict. Add the same flag to step 3.4 if the vault already holds a
contribution. Re-run the read-back later with `--skip-fresh-state`, which
reports the state of both contracts as information instead of expecting a
fresh deployment. Every transfer to a `G…` account needs an authorized Circle
USDC trustline with enough limit headroom, or the whole invocation reverts with
SAC `Error(Contract, #13)` (missing) or `#11` (deauthorized).

## Cause Campaign v3 · USDC (K14 split claims) — Testnet deployment on 20 Dec 2026 (pinned)

**Status: deployed and read back on Stellar Testnet on 20 Dec 2026, and pinned in code** as
`CONTRACTS.causeCampaignV4Usdc`, the app's `v4` route generation. New causes used it from that day until Cause v5 opened. Owner decision K14 (20 Dec 2026): the organizer fee is claimed apart from the cause
money, and donors can see which part was taken. `contracts/cause-campaign-v3` is Cause v2 with one change. A stage
release still pays the cause money plus the 1% Vault and 1% Salapi fees, but the organizer fee stays in the contract
(outside `escrow`) until the creator calls `claim_fee(id, stage)`. That call opens only after the stage's release (Ariq:
cause money first, then the fee), pays once, and emits `("feeclaim", id, stage)` with the fee. `fee_claims(id)` returns
when each stage's fee was claimed. Campaign and Stage keep the Cause v2 shape, `version()` is 3, and the `released`
event's organizer value is 0. Ariq named the constructor arguments on 20 Dec 2026: the same as Cause v2 · USDC
(`CAJB74…`). The constructor has no admin, setter or upgrade, so they are permanent.

| Item | Value |
|---|---|
| Contract | `CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55` |
| Source | `contracts/cause-campaign-v3` at `b2cae2ab` (PR #611, 26 unit tests); the WASM is CI's `contract-wasm` artifact from run 50577392609 (`cargo build --workspace --target wasm32v1-none --release --locked`, ubuntu-latest, stable) |
| WASM hash | `0e749fd294e96ccb91cfeaffc68c9661b959369d8667e06a5f7188a7d5fbfcc2` (72,196 bytes) |
| Upload transaction | [`1f8ac7d9…9a5a`](https://stellar.expert/explorer/testnet/tx/1f8ac7d943bf9646a20b2c971447d7e61c4698e96502c8a767e015806bbc9a5a) (ledger 6343057) |
| Deploy transaction | [`f0b78a7d…724f`](https://stellar.expert/explorer/testnet/tx/f0b78a7d25c2bcfe62292348414ada03b9dca851908b81f9c36de3a4cac0724f) (ledger 6343058, 2026-12-20T03:55:46Z) |
| Constructor arguments | `token` = `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (USDC SAC), `vault` = `CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75`, `salapi` = `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT`, `attestor` = `72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7` (`GBZOL54M…OBN5`; the app signs with `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET`) |
| Deployer | new Friendbot account, Stellar CLI alias `salapi-cause-v3-deployer-20261220` = `GDKV4EWIH6P52ER3MIN5GD6T2UCRZVF7AUHFRY6DPIOTNNWVUF2VJRZW` (it holds no authority over the contract) |
| Pre-deploy checks | 15 PASS · 0 FAIL (`verify-usdc-deployments.mts --predeploy cause`: vault token USDC, its three guardians, fee receiver trustline, attestor funded) |
| Read-back | 27 PASS · 0 FAIL · 0 WARN, after the TTL extension (instance runs this WASM, `version()` 3, `token()`, `payout_attestation_key()`, storage Token / Vault / Salapi / Attestor, `NextId` 1, vault pairing) |
| TTL | code and instance extended by 3,000,000 ledgers ([`d6040dd6…a7d`](https://stellar.expert/explorer/testnet/tx/d6040dd676e36b7e1017cccc1bf7d020132142661ef22567f38e2fd9dc6bda7d), [`4d2b4da6…a90`](https://stellar.expert/explorer/testnet/tx/4d2b4da60e5f6f37c8e4c8493d9494996757219a22f6d949059f2536fdc53a90)): live until ledger about 9,343,060 (about 173 days). The daily keeper ([contract-ttl.md](contract-ttl.md)) tracks it |
| Script | `scripts/deploy-cause-campaign-v3-usdc-testnet.sh` (dry run unless `--execute`) |
| First release | [`3b5f8b54…0546`](https://stellar.expert/explorer/testnet/tx/3b5f8b541b0996d7a0d47141d58059d366b47fd11c3d24c78a36842aaaf30546) (2026-12-20T06:24:46Z, cause `v4-1`): 50.22 USDC to the recipient, 0.54 to the Vault, 0.54 to Salapi |
| First fee claim | [`37cd650f…52ba`](https://stellar.expert/explorer/testnet/tx/37cd650fa389b96f21665e3cf5031e711da1a4546183c415b0243fe3008952ba) (2026-12-20T06:25:51Z): 2.70 USDC to the organizer, in its own transaction |

Read-back command (from `web/`):

```bash
node --experimental-strip-types scripts/verify-usdc-deployments.mts \
  --vault CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75 --cause CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55 \
  --signers '["GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG","GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS","GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE"]' \
  --fee-receiver GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT \
  --attestor 72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7 \
  --cause-wasm-hash 0e749fd294e96ccb91cfeaffc68c9661b959369d8667e06a5f7188a7d5fbfcc2 --vault-state-info
```

## Cause Campaign v5 · USDC (withdraw anytime + admin freeze) · Testnet deployment on 24 Dec 2026 (pinned, every new cause)

**Status: deployed on Testnet, pinned as `CONTRACTS.causeCampaignV5Usdc`, and used by every new cause (`SALAPI_CAUSE_V5=default`; going back means `preview`, never `off`).** Source `contracts/cause-campaign-v5` (PR #624). Organizers withdraw any time; organizer
fees and tips are held until a proof; a dedicated admin key can only `freeze` a reported cause. Ariq named the authority
on 20 Dec 2026: the same token and Salapi receiver as Cause v3 · USDC (K14), plus the admin below; on
23 Dec 2026 an attestor key of its own, because the contract fixes that key for good and v5 should not share it with v2 to
v4; and on 24 Dec 2026 a 2% Salapi fee with no Disaster Vault. The contract pays 1% to each of two addresses that must
differ, so its `vault` argument is a second Salapi wallet and the code is unchanged. Everything the contract calls "the
Vault" is that wallet: 1% of every take-out, tip and refund, and what `sweep` finds unclaimed one year after refunds open.

Two earlier deployments are retired, neither pinned nor kept alive: `CBQENVQPWXVRQNVJMGW7LBJ7FDG2XOZYEYJBEJCU5AAFOEON252TL7OK`
(21 Dec 2026, no cause) and `CBGICGUAWLE2TUIMM6ZVIORNQPHOAM772VXGPYFTSMI2725BZI6LJJR2` (23 Dec 2026, deploy
transaction `ebfa1382fbb9339ec5b1c3343cff0f1f996fde7c93cdae1fb56380c809e8a40a`, the Disaster Vault as `vault`; it holds one
test cause and 0 USDC, read on 24 Dec 2026). The constructor has no setter or upgrade, so these arguments are permanent.
The constructor extends the instance and the code to the network's maximum TTL, paid once by the deployer: 1.6398931
Testnet XLM on 24 Dec 2026 (1,038.3734492 on 21 Dec, during Testnet's rent spike). The WASM was already on Testnet, so nothing was uploaded again.

| Item | Value |
|---|---|
| Contract | `CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL` |
| Source | `contracts/cause-campaign-v5` at `beb79837` (PR #624, 60 unit tests, final independent review DEPLOY-OK); the WASM is CI's `contract-wasm` artifact from run 50674197439 (78,923 bytes) |
| WASM hash | `5a7a3e64375592e8b5a0d1dae5dcda2f89934f63d4e5d74c93b5ef1933fbdbc3` |
| Upload transaction | `953fd090ec0794cc516fb2d9fc8a90449e4f2a979322a54bdd2bd25701883838` (ledger 6357124, successful) |
| Deploy transaction | `667f24b90d3017b155a6677bd3e557814ac65a4e40179ff4d1c362d8982d24ac` (ledger 6405119, successful) |
| Constructor arguments (in `__constructor` order) | `token` = `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (USDC SAC), `vault` = `GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA` (Salapi's second fee wallet, Stellar CLI alias `salapi-cause-v5-fee2-20261224`, with a USDC trustline), `salapi` = `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT`, `attestor` = `e81360eef2839ed8616fa1ede63e9ea81bdabcf5fe19f64b3a1aa5d72f532dc4` (`GDUBGYHO6KBZ5WDBN6Q63ZR6T2UBXWV46X7BT5SLHINKLVZPKMW4JLJO`, Stellar CLI alias `salapi-cause-v5-attestor-20261222`; the app signs with `CAUSE_CAMPAIGN_V5_ATTESTOR_SECRET`, Vercel Production only), `admin` = `GDAFWOMNJCODYTZAYOPECGV53OZUECOJA2N6FYTNHJRHLWLTKRXWRLCI` (Stellar CLI alias `salapi-cause-v5-admin-20261220`, kept only in Ariq's own Stellar CLI: no server code uses it, and Vercel does not hold it) |
| Deployer | new Friendbot account, Stellar CLI alias `salapi-cause-v5-deployer-20261224` = `GART7EQC2V34TEHBDCHULIKTOMTVNQZGXIFUJ5AMGNHQ7LDDH42734Y3` (it holds no authority over the contract) |
| Pre-deploy checks | 20 PASS, 0 FAIL (`verify-usdc-deployments.mts --preflight`, once for each Salapi fee wallet, plus: the admin is not the attestor's account and exists on Testnet, the deployer holds no role, the WASM matches the given sha256) |
| Read-back | all PASS: `version()` 5, `config()` = token, second Salapi wallet, salapi, attestor, `admin()` = `GDAFWO…RLCI`, instance runs this WASM, instance live until ledger 9515518 (3,110,399 ledgers left at ledger 6405119) |
| TTL keeper | tracked as "Cause v5 · USDC" in `web/lib/server/contractTtl.ts` (instance, code and `Campaign(1..NextId-1)`) |
| Script | `scripts/deploy-cause-campaign-v5-usdc-testnet.sh` (dry run unless `--execute`; `--execute` needs `--max-fee-xlm`) |
| Practice exchange | `GAO7E5NTUCHTMALNXSYW4JKAGYBFYQO5DYWZ4VKJYIODJ4WM6A5HCCIE`, a Testnet account that stands in for an exchange, not a real one. It holds a Circle USDC trustline and asks for a memo (`config.memo_required` = `1`, SEP-29). For `CAUSE_V5_PRACTICE_EXCHANGE`; Salapi's code never needs its key. Read on 22 Dec 2026: the app's address check accepts it with a memo and answers `memo_required` without one |

## Sprint 2 settlement pilot: Testnet deployment on 25 Dec 2026

**Status: deployed on Stellar Testnet on 25 Dec 2026** for the two hosted runs of the Sprint 2 SOW: a release approved by two of
three approvers, and a full refund ([sprint-2-week-4.md](../instawards/sprint-2-week-4.md)). Causes in the app do not use it.
Owner decision (Ariq, 25 Dec 2026): Salapi's fee is 2%, and an organizer sets 0% to 5% as everywhere in Salapi, inside the 0% to
10% the SOW proposed. The contract has no admin, setter or upgrade, so these values are permanent.

| Item | Value |
|---|---|
| Contract | `CCW7XFL27DOAO3NKW6YCXSTEIPVEJJHR3Q5PFWIINFXU2375LJP64RJB` |
| Source | `contracts/sprint2-campaign`; the WASM is CI's `contract-wasm` artifact from run 51728256558 at `d471477b` (35,314 bytes) |
| WASM hash | `e2079050596b813d611cbb6d10cd74fa8c02442be00aa630c8df04aba940ba6f` |
| Upload transaction | [`f553d563…1f4d`](https://stellar.expert/explorer/testnet/tx/f553d5635bf0d1ce5745c64d67352186fa7a6c95a6fd5a4e39bc0580a5cf1f4d) (ledger 6433644) |
| Deploy transaction | [`84843727…10a4`](https://stellar.expert/explorer/testnet/tx/848437275d2c4cc75ccdaee9ddbacf445791903f07aada008dd0c84afbc710a4) (ledger 6433646) |
| Constructor arguments | `treasury` = `GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F` (Salapi's main fee wallet), `platform_fee_bps` = 200, `combined_cap_bps` = 700 |
| Deployer | `GAOV4WOBVTVIEIP4QBRUFZMGVKKJHSK2BL4Y4WP6MDHAS52CUPIYAC5B`, the same as the tip routers' (no authority) |
| Read-back | `version()` = 1, `settings()` = USDC SAC `CBIELTK6…DAMA`, `GAGOVWZZ…NV3F`, 200, 700: PASS. Simulated `create`: 0 and 500 bps accepted, 501 bps refused with error #4 |
| Lifetime | instance and code extended to ledger 9433651 and 9433652 by hand: [`8b2e9a21…39c9`](https://stellar.expert/explorer/testnet/tx/8b2e9a2122674d6ece27a7f3228f39a7228d575179995c676337567a333339c9), [`ff853489…25a8`](https://stellar.expert/explorer/testnet/tx/ff853489fd3373b85f8524e8bcd109d8bdb4f5630d9aa3953190e566a2f825a8). Tracked by the daily keeper since 26 Dec 2026 as "Settlement pilot · USDC" (`CONTRACTS.settlementPilotUsdc`): instance, code and `Campaign(1..NextId-1)` |

## Tip router: Testnet deployment on 25 Dec 2026 (pinned)

**Status: deployed on Stellar Testnet on 25 Dec 2026 and pinned in code** as `CONTRACTS.tipRouterUsdc`
(`web/lib/server/stellar.ts`). Owner decision (Ariq, 25 Dec 2026): the whole 2% of a tip goes to Salapi. The contract is the
same as the first router's; only its two fee receivers differ, 1% to each of Salapi's two fee wallets. No admin, setter or
upgrade. The first router below stays readable: it is still the `tipRouter` of the `usdc-v4` vault entry.

| Item | Value |
|---|---|
| Contract | `CDOLKWJ47OHWXOBBIPKIOOKRBNHZMS4WWFBD7R67W4JIZRWBNGD2UOF2` |
| WASM hash | `e22f349f8f5da8f81b48400f94668580b489eb58d53ba63a1d8d67d6af3b606b` (already on Testnet, nothing uploaded) |
| Deploy transaction | [`31cd9014…2639`](https://stellar.expert/explorer/testnet/tx/31cd90146b55c57f45f93538dc04c42bff60f74a64730c88fa3271f980772639) |
| Constructor arguments | `token` = `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (USDC SAC), `vault` = `GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA` (Salapi's second fee wallet), `salapi` = `GAGOVWZZN24VU4UIGJ5KSKMGYPORXKND7IWVP7L6Y6Z5RFLSNJJXNV3F` (Salapi's main fee wallet, made on 25 Dec 2026, Stellar CLI alias `salapi-fee-main-20261225`) |
| Deployer | `GAOV4WOBVTVIEIP4QBRUFZMGVKKJHSK2BL4Y4WP6MDHAS52CUPIYAC5B`, the same as the first router's (no authority) |
| Read-back | `version()` = 1, `config()` = `[USDC SAC, GBPAVUXD…K5FA, GAGOVWZZ…NV3F]`: PASS |
| Script | `scripts/deploy-tip-router-testnet.sh` (dry run unless `--execute`) |

The main fee wallet replaces `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT`, a person's own app wallet, for tips and
for the withdrawal fee. Cause v2 to v5 still pay their half to that former wallet: their constructor arguments are permanent.
An instance made an hour earlier with the former wallet, `CA2HONAFOUH5XVLALIBUMCVFC2UYOUDICVDNT76TGRWU3PAYZGI3FJX4`, was never
used by the app.

## First tip router: Testnet deployment on 13 Dec 2026 (replaced on 25 Dec 2026)

**Status: deployed on Stellar Testnet on 13 Dec 2026, replaced on 25 Dec 2026**, and kept in code as
`CONTRACTS.tipRouterUsdcV1` (`web/lib/server/stellar.ts`) for the tips it carried, and as the `tipRouter` of the `usdc-v4`
vault entry (`web/lib/server/vaultDeployments.ts`).
Owner decision (13 Dec 2026): every USDC tip on an organizer profile paid 1% to the USDC Disaster Vault and 1% to
Salapi's fee wallet, the rest to the organizer, in the tipper's one transaction (`tip(from, to, amount)`, three USDC SAC
transfers, then the event `("tipped", from, to)` with `(organizer, vault_fee, salapi_fee)`). The fee is Cause v2's
`rounded_fee`: `(amount × 100 + 5,000) / 10,000` units, once for each receiver. An XLM tip (USDC rollout off) still goes
whole to the organizer. The receivers are the same as Cause v2 · USDC's (owner choice). The constructor has no admin,
setter or upgrade, so the arguments below are permanent; any change is a new deployment and a new code change.

| Item | Value |
|---|---|
| Contract | `CCU6V62OGXL7NVNJLHRS7UHGU6G7P3H566HRLD7CPMEE7X5MYBQM5CZW` |
| Source | `contracts/tip-router` (soroban-sdk 22, 10 unit tests), built with `RUSTUP_TOOLCHAIN=1.98.0` for `wasm32v1-none` |
| WASM hash | `e22f349f8f5da8f81b48400f94668580b489eb58d53ba63a1d8d67d6af3b606b` |
| Upload transaction | [`a1705a23…4913`](https://stellar.expert/explorer/testnet/tx/a1705a238769fd5bba6cd38374ffbeb29e540a3f5f409f51e6f268204ade4913) |
| Deploy transaction | [`81e0fad5…39ae`](https://stellar.expert/explorer/testnet/tx/81e0fad504af09446d08b9a29082974cdb7ab562bdeb64d76f2fd5210ea139ae) |
| Constructor arguments | `token` = `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (USDC SAC), `vault` = `CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75`, `salapi` = `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT` |
| Deployer | new Friendbot account, Stellar CLI alias `salapi-tip-router-deployer-20261213` = `GAOV4WOBVTVIEIP4QBRUFZMGVKKJHSK2BL4Y4WP6MDHAS52CUPIYAC5B` (owner choice; it holds no authority over the contract) |
| Read-back | `config()` = `[USDC SAC, CCYTNWES…IU75, GBNLHGO5…7SAT]`: PASS |
| Script | `scripts/deploy-tip-router-testnet.sh` (dry run unless `--execute`) |

Refusals, as contract errors (never the SAC's #10, #11 or #13): #1 not a positive amount or nothing left for the
organizer, #2 tipper is the organizer, #3 either side is a fee receiver, the token or the router, #4 arithmetic, #5 not
configured. TTL: each tip extends the instance to 500,000 ledgers (about 29 days) once fewer than 100,000 remain. After
about four weeks with no tip, the instance or its code may need `stellar contract extend` (or a restore) before the next
tip; the app then answers with the simulation's error and nothing moves. That happened on 15-16 Dec 2026 (the rent was above the fee
sponsor cap); the daily contract TTL keeper now watches the router ([contract-ttl.md](contract-ttl.md)).

The app: Review and Confirm prepare and submit `tip` on the pinned router (the saved review binds `tipRouter`, Confirm
refuses any other); `organizer_tips.organizer_units` (migration `20261213150000`) keeps what reached the organizer; the
Vault feed and its monthly ledger count the 1% only after the tipper's own transfer to the vault is found in the same
transaction (`kind = 'tip_fee'`, migration `20261213150100`, stored with no transaction hash).

## Prototype-compatible full-deposit Arisan — Testnet deployment on 2026-11-29

The immutable replacement adds the prototype's full-deposit creation terms,
selected first-draw/join dates, timezone, and host-controlled schedule edits.
It uses the production cadences (7, 14, and 30 days), 4–20 members, and a
$1–$1,000 share range. Creating a room locks the host's full `member count ×
share` amount in Testnet XLM until cancellation or the room lifecycle pays it
out. Contract deployment itself created no rooms and made no member deposits.

| Contract | Contract ID | WASM hash |
|---|---|---|
| arisan-rooms prototype v1 | [`CAMVA5XVOO4ZXYHI7JDOV3G6YEHBVWN4XJPQBQJDQE2PC4V3NQWNCSTM`](https://stellar.expert/explorer/testnet/contract/CAMVA5XVOO4ZXYHI7JDOV3G6YEHBVWN4XJPQBQJDQE2PC4V3NQWNCSTM) | `374ef8d2356bfc019e21917f5fc8d32c1582b359617f55c860be49094c054c91` |

The contract was initialized with the native XLM SAC
`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. Read-only
verification returned `prototype_rooms_version() = 1` and cadence constants
of 604,800 / 1,209,600 / 2,592,000 seconds. The application pins this
deployment in `lib/server/stellar.ts`; `ARISAN_ROOMS_PROTOTYPE_CONTRACT` is an
optional override. The previous demo contract and its Testnet rooms remain on
chain but are not migrated into this new contract.

Repeat the single-contract deployment with
`STELLAR_SOURCE=<testnet-source-alias> bash scripts/deploy-arisan-prototype-testnet.sh`.
The script always deploys to Testnet, initializes the token, prints the public
contract ID/hash, and verifies the prototype capability and cadence constants.

## D4 donation campaigns

Verified deployment: `CC6D7P35SVCNZLOKTHKDNH4S2ZELYHBP5UO3IWADFORKEF7BCSBY37FU`.
[Deploy transaction](https://stellar.expert/explorer/testnet/tx/af53ce4437af222f5c9f41bd79b65e67a7ae5f85497576148b2606f4e2ca715f).
The constructor fixes the native Testnet XLM SAC. Each campaign fixes its own
three approvers, recipients, creator share and deadlines. The public ID is
pinned as the application's D4 default; an optional
`DONATION_CAMPAIGN_CONTRACT` override is validated before use.

Real SDK acceptance completed both a zero-dust release and full donor refunds.
The [D4 report](../instawards/week-4-d4.md) separates these receipts from live
browser acceptance and links the public signed XDR/raw RPC archive. No D3
vault, signer configuration, existing wallet, or wallet encryption key changed.

## D5 recurring campaigns — Testnet deployment on 2026-11-28

The separate D5 contract keeps the immutable D4 one-time flow unchanged. It is
version 5 and its constructor fixes the native Testnet XLM Stellar Asset
Contract. Donations fill ordered stage targets; each stage release needs its
own proof and two of the three campaign reviewers. Once final review expires,
donors can recover allocations to stages that have not released. Previously
released stages remain paid.

| Contract | Contract ID | Upload · deploy · WASM hash |
|---|---|---|
| recurring-campaign v5 | [`CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24`](https://stellar.expert/explorer/testnet/contract/CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24) | [`21d2bd75…7d8c`](https://stellar.expert/explorer/testnet/tx/21d2bd75f01249a07855fa6ac2e4fbf90add5c67e7dac56a301f08c943a67d8c) · [`56463f8d…6ef83`](https://stellar.expert/explorer/testnet/tx/56463f8da70d2d27562a5e8a6247c54142b4944795583aa62d285e2d4586ef83) · `7b195dcd4be1ae99ffed97bff6582d6b7e6b9fee6826d0f963e08fb5ed6f5858` |

Read-only Testnet checks returned `version() = 5` and `token() =
CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. The app uses the
versioned ID in `lib/server/stellar.ts`; `RECURRING_CAMPAIGN_CONTRACT` can
override it only with another valid v5/XLM deployment. Apply
`20261128120000_recurring_campaign_intents.sql` before deploying the web app so
the existing one-time confirmation table accepts the seven recurring actions.

Repeat the contract deployment with
`bash scripts/deploy-recurring-campaign-v5-testnet.sh <testnet-source-alias>`.
The script builds the workspace-locked WASM and always deploys to Testnet.

## Cause Campaign v1 — Testnet deployment on 2026-11-29

Cause Campaign v1 implements the v4.2 one-time and staged flow with net goals,
gross escrow/refunds, immutable beneficiary and fee destinations, and approval
from three distinct donors. This is a separate versioned contract; the live D4
and D5 routes remain unchanged until the application adapter and metadata path
are deployed.

| Contract | Contract ID | Upload · deploy · WASM hash |
|---|---|---|
| cause-campaign v1 | [`CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD`](https://stellar.expert/explorer/testnet/contract/CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD) | [`8d764ce1…4ad677`](https://stellar.expert/explorer/testnet/tx/8d764ce1846b5d605a078e3b55f61348c291c4da6a84d5816e140cd3554ad677) · [`14f7b180…3d5691`](https://stellar.expert/explorer/testnet/tx/14f7b180e721a27b7d755779722c32d6be8a64c2d3b212b956584f813e3d5691) · `066c8580a38acd36fa70531992fdd3e0cac11f8b5e050dcc201735b0210e486a` |

The constructor pins native Testnet XLM, the live D3 Testnet vault
`CCN2O4Z6CSUVF74DWZBJJ526IMEXVRCYKY74PM5BDKA22WWTOW5WHZDY`, and the Salapi
Testnet fee receiver `GDFEOF2WS3TELCZN6CFTKAWOG7CIS33WGVU5XKWDVUQ5RPJYTPJ36YF7`
(`salapi-d2-demo`). Read-only verification returned `version() = 1`, the
expected native XLM SAC from `token()`, and an empty `campaigns(0, 10)` page.
No campaign was created. The public constructor inputs are recorded in the
deployment transaction because the contract intentionally exposes no mutation
or getter for its fee recipients.

Reproduce with
`STELLAR_SOURCE=<testnet-source-alias> CAUSE_V1_VAULT=<contract-address> CAUSE_V1_SALAPI_FEE_RECEIVER=<account-address> bash scripts/deploy-cause-campaign-v1-testnet.sh`.
The script builds the locked WASM unless `CAUSE_V1_WASM` points to a verified
artifact, and it always deploys to Testnet.

## D3 deployment status

The new Disaster Vault implementation uses fixed three-signer authorization,
a rolling cap, a ledger timelock, and quorum pause/unpause. See the
[D3 implementation and acceptance report](../instawards/week-3-d3.md) for
deployment status and evidence. `DISASTER_CONTRACT` controls application cutover.
The single-admin deployment and receipts below are historical, not D3 proof.
A retained-key Testnet deployment was created on 15 September 2026 and is now
the live D3 contract used by `salapi.app`:
[`CCN2O4Z6CSUVF74DWZBJJ526IMEXVRCYKY74PM5BDKA22WWTOW5WHZDY`](https://stellar.expert/explorer/testnet/contract/CCN2O4Z6CSUVF74DWZBJJ526IMEXVRCYKY74PM5BDKA22WWTOW5WHZDY),
[deployment transaction](https://stellar.expert/explorer/testnet/tx/e8f5a82a48eae268a344700744db169678136bbf89b1dacf3ead52f388cc397f).
Its three generated wallets are fixed and linked to the explicitly provisioned
Salapi login accounts. Password login for those D3 test accounts is now
available. The three signer rows are read-back/decryption verified with the
existing wallet encryption key; no existing wallet row was replaced. The
initial vault state was paused and empty. The production cutover and
authenticated multi-user live E2E are complete; the current live state is
`Active` with 8.0307692 XLM after the recorded payout run in the
[D3 acceptance report](../instawards/week-3-d3.md).

## Base-vault deployment compatibility

New base-vault builds bind `admin` and `token` in Soroban `__constructor`,
atomically with deployment. The legacy public `initialize` entrypoint has been
removed. The old entrypoint did not authenticate its caller, so the first caller
of an uninitialized legacy instance could choose its admin. Build and deploy
only this contract with the intended admin and token:

```sh
cargo build -p base-vault --target wasm32v1-none --release --locked
stellar contract deploy \
  --wasm target/wasm32v1-none/release/base_vault.wasm \
  --source-account <DEPLOYER> --network testnet -- \
  --admin <ADMIN_ADDRESS> --token <TOKEN_ADDRESS>
```

This creates a new contract ID; it does not change an existing deployment.
Verify the returned ID and its constructor-bound admin/token before configuring
any caller to use it. The historical base-vault below is pre-fix and must not
be treated as if it had been repaired by this source change. Do not use that
legacy ID for new flows.

## Verified fixed Base-vault Testnet instance — 2026-11-12

This is the constructor-bound Base-vault instance used for the post-fix Testnet
smoke test. It is a validation deployment, not an application configuration or
a production contract.

| Contract | Contract ID | Deploy tx | WASM hash |
|---|---|---|---|
| base-vault (fixed, Testnet smoke instance) | [`CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT`](https://stellar.expert/explorer/testnet/contract/CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT) | [`1152a005…be5abd`](https://stellar.expert/explorer/testnet/tx/1152a005bc378cdf6c7735ddc068d98681dd3ab5dc7f237fd638b47038be5abd) | `1152ab4a27965d57aa0c129ff5e8b2e939f6d86b6b25d054fd65b1bcc225463a` |

The constructor-bound admin is `GDJSOTO3INBXRTFFWGL463DCSB4T2AJBKWXO4CFTO7KQUGHSN6XZIDBO`;
the token is the native Testnet XLM SAC
`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. A 1 XLM deposit
([transaction](https://stellar.expert/explorer/testnet/tx/6b90698643886c08fa652ed815bef27b0fad2d685e0c025931033f708c022f4a))
and admin-authorized payout
([transaction](https://stellar.expert/explorer/testnet/tx/5d69f4044fd87e55ccee119b203d0fa6802de1d8bf0e52979c890cb57aa02eb7))
both succeeded. After payout, `total()` and the vault's token balance are zero;
the test donor's cumulative contribution record retains the 1 XLM test deposit.
An unauthorized payout simulation required the bound admin authorization and
submitted no transaction.

## Historical baseline — 2026-05-18

**Network:** Stellar **Testnet** (`Test SDF Network ; September 2015`)
**Date:** 2026-05-18 · **Deployer:** `GC2P5KXDI74CGDIB3GR7IULRLHZCC4U4JCCYASXVCMVWUMUBWZNBTBNP`
**Archive note:** This is historical transaction evidence, not a reproducible
deployment guide. `scripts/wsl-deploy-testnet.sh` is an old WSL script that
deploys several contracts and uses pre-D3 Disaster commands; it is retired and
must not be rerun.

Every line below is independently verifiable on a public block explorer. The
test token is the **native XLM Stellar Asset Contract** (no trustline/mint
friction); production = USDC. Contracts are asset-agnostic (`token: Address`).

## Deployed contracts

| Contract | Contract ID | Deploy tx |
|---|---|---|
| base-vault (historical, pre-fix) | `CBC6BTKW5VA6Y2XH6WP4IEPWDZ7TBPYSIIOZQMTEH62N62NFT4F4VYDD` | [`d0d15411…67ba0`](https://stellar.expert/explorer/testnet/tx/d0d154113feac26e1f4505195c86483e3ce228febc720de4afbed98e95e67ba0) |
| username-registry | `CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3` | [`b98b8d76…489a`](https://stellar.expert/explorer/testnet/tx/b98b8d76042e67d941ee6d59e5a80062d57797f332102df69a64c6829b98489a) |
| disaster (hero) | `CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ` | [`1bed6a16…91d12`](https://stellar.expert/explorer/testnet/tx/1bed6a16e6b6b2a8fddf3c8e247764f77f80bc18f58cd019bec225e60d891d12) |

Token (native XLM SAC): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`

Explorer (contract): `https://stellar.expert/explorer/testnet/contract/<CONTRACT_ID>`

## Verifiable transaction trail

| # | Action | Contract | Tx hash (explorer) | Result |
|---|---|---|---|---|
| 1 | `register("juandelacruz", donor)` | username-registry | [`00d08614…f8bf913`](https://stellar.expert/explorer/testnet/tx/00d0861463b124d7ec83b1cb5ef65f4b13579167127b8acede5c01362f8bf913) | ok |
| 2 | `resolve("juandelacruz")` | username-registry | read-only | → `GDHYUD…KLJ3` (donor) |
| 3 | `initialize(admin, token)` | disaster | [`f49b815b…20beb1`](https://stellar.expert/explorer/testnet/tx/f49b815b47b052ba12f288c64c1e11e336b9a6a1afaf5d359db08b928e20beb1) | ok |
| 4 | `contribute(donor, 5 XLM)` | disaster | [`618dedd7…ad0cd66`](https://stellar.expert/explorer/testnet/tx/618dedd72dd1ba49f7432dc33e237007da5280c857d00e4eff6164247ad0cd66) | transfer + `contrib` event, 50000000 |
| 5 | `set_disaster(true)` | disaster | [`7ecdeaf1…5608d0a`](https://stellar.expert/explorer/testnet/tx/7ecdeaf152745257b1d0f619503f6f59971068ad1a3bf7dd8499a08295608d0a) | `disaster=true` event |
| 6 | `disburse(donor, 2 XLM)` | disaster | [`1115f685…986a837`](https://stellar.expert/explorer/testnet/tx/1115f685287faf7b508e97d378df5f4ccb1ccc302d007b2190776ad0c986a837) | transfer + `disburse` event, 20000000 |
| 7 | `total()` | disaster | read-only | → `30000000` (= 3 XLM) |

## What this proves

- **Contracts run on a real Stellar network**, not just local tests.
- **The disaster gate is enforced on-chain**: an earlier attempt to `disburse`
  before `set_disaster(true)` failed with `NotInDisaster` — disbursement only
  succeeded after a disaster was declared (txs #5 → #6).
- **On-chain accounting is correct**: contributed `50000000` − disbursed
  `20000000` = `total() = 30000000` (5 − 2 = 3 XLM), read back from chain (#7).
- **Token transfers are real**: native-asset `transfer` events on the SAC
  (`CDLZ…CYSC`) for both contribute (donor → vault) and disburse (vault → donor).

## Scope note

Deployed this round: base-vault, username-registry, disaster (hero) + native
token SAC. `paluwagan` and `smart-savings` rule-set modules are the next Week-2
item (scaffold + tests, then deploy). DAO governance + AI Tribunal remain
Build-Award vision, explicitly out of the 30-day scope (see SOW §13).

**Update:** `username-registry` was redeployed adding `rename()` so users can
change their display @username. The previous name is kept as a permanent
money-safe alias (still resolves to the same account). The new contract starts
empty, so the historical `register/resolve("juandelacruz")` trail (#1–2) is on
the now-superseded contract id.

---

## Week 2 (continued) — Paluwagan + Smart-Savings deployed, full app-flow trail

**Date:** 2026-05-19 (UTC, per on-chain ledger close time — what stellar.expert shows)
**Source / signer:** `GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7`
— the app's managed demo signer (SOW §13 managed-wallet model). Every tx below
was submitted by this account.
**Reproduce:** `bash scripts/wsl-paluwagan-setup.sh` and
`bash scripts/wsl-smartsavings-setup.sh` (WSL; redeploy fresh, append ids to
`web/.env.local`), then the five day-30 flows through the real app server
actions via `cd web && npx tsx scripts/exercise-flows.mts`. Recover hashes from
chain with `bash scripts/wsl-txtrail.sh`; validate every hash with
`bash scripts/wsl-verify-tx.sh <hash …>`.

### Deployed contracts

| Contract | Contract ID | Deploy tx |
|---|---|---|
| paluwagan | `CCXNSK6IGPSB4QGUSNB2EFZWYV53NKVX5AV3XSJANCDDD7TULGQSY37X` | [`5b83a701…74116`](https://stellar.expert/explorer/testnet/tx/5b83a7016831147009914c2b4a7a81fc8a046b7b891cd2f8c087d271c9974116) |
| smart-savings | `CBQBUAOP3T235Q2U63XNC2NQVNAOXQL2KHWALO6FTIOJS46NTKIZJ5WI` | [`bafc88a1…c5601`](https://stellar.expert/explorer/testnet/tx/bafc88a148704499b16567f0b72030d8286c354964e35e586978078292cc5601) |

Token (native XLM SAC): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
(unchanged; both new contracts are asset-agnostic — `token: Address` — so
production = USDC). Explorer (contract):
`https://stellar.expert/explorer/testnet/contract/<CONTRACT_ID>`

### Verifiable transaction trail

`initialize` for each new contract, then the five SOW day-30 flows exercised
**end to end through `web/app/actions.ts`** (no UI bypass — the same functions
the app calls):

| # | Action (server action) | Contract | Tx hash (explorer) | Result |
|---|---|---|---|---|
| 1 | `initialize(token,[demo,friend1,friend2],769230769)` | paluwagan | [`564bf607…c2f69`](https://stellar.expert/explorer/testnet/tx/564bf60760a5ae18ed72d04710c08bb5b83386cd62c2624c8dbfdbf1a89c2f69) | ok · circle ≈ ₱500/round |
| 2 | `initialize(token)` | smart-savings | [`3d363ef9…4e71d`](https://stellar.expert/explorer/testnet/tx/3d363ef9057102540509b2767da57771b84b0518aaf30241cf28627db2d4e71d) | ok |
| 3 | `registerUsername("salapidemo")` | username-registry | [`d1c96658…239b7`](https://stellar.expert/explorer/testnet/tx/d1c9665861dd3319a076e5cba6f8cad29d5093bab8c5d769fac504a7c06239b7) | ok |
| 4 | `resolve("salapidemo")` / `myUsername()` | username-registry | read-only | → demo `GCUBT6T7…GHY7` |
| 5 | `sendByUsername("salapidemo", 10)` | token SAC | [`a07c6a6c…1e239`](https://stellar.expert/explorer/testnet/tx/a07c6a6c085c5abafeec0f87e9aeadcb7ee722990d2b2d857de95da31ca1e239) | ok · SAC `transfer` event |
| 6 | `disasterContribute(25)` | disaster | [`14c46d1e…7ae69`](https://stellar.expert/explorer/testnet/tx/14c46d1e5784c1fcbf4a5a4e9cada5a9abbfdbab62b4e377bf386f20d1f7ae69) | ok · `contrib` event |
| 7 | `paluwaganPayMine()` (demo pays share) | paluwagan | [`62fcc4e6…5e0c8`](https://stellar.expert/explorer/testnet/tx/62fcc4e69b866e5c2a8c30622f67646cb076f37f66494cab5d174df38ca5e0c8) | ok |
| 8 | `paluwaganFriendsPay()` (friend1+friend2) | paluwagan | 2 friend-signed `contribute` tx — not listed individually; their effect is proven by #9 (`payout` is contract-gated to fail unless all 3 members paid) | ok · paid=2 |
| 9 | `paluwaganCollect()` → `payout()` rotates pot | paluwagan | [`4193926c…11d9f`](https://stellar.expert/explorer/testnet/tx/4193926c9550e2bec891ad3e5597bff624397668cd7940576933f20570711d9f) | ok · pot → member 0 (demo) |
| 10 | `smartSavingsOpen(5000)` → `open_goal` | smart-savings | [`a08d121c…318fd`](https://stellar.expert/explorer/testnet/tx/a08d121cdbda60b698b49b288ea26311385565f29ff0747f304771f953a318fd) | ok |
| 11 | `smartSavingsDeposit(100)` → `deposit` | smart-savings | [`41a904c3…2a18a`](https://stellar.expert/explorer/testnet/tx/41a904c3188dedb89cc82d4095336bea8a320d44ef50c819ee935702f852a18a) | ok · `deposit` event |

Every hash above (and the two deploy tx) was confirmed `successful=true` on
Horizon testnet **and** HTTP 200 on the stellar.expert API
(`scripts/wsl-verify-tx.sh`); ledger range 2641745 → 2641883.

### What this proves

- **Paluwagan and Smart-Savings run on real Stellar testnet**, not just unit
  tests — deployed, initialized, and exercised (above).
- **All five SOW day-30 flows complete end to end through the actual app
  server actions** (`web/app/actions.ts`) — username register/resolve, P2P
  send-by-@username, disaster contribute, the full Paluwagan round
  (pay → friends pay → rotate), and Smart-Savings open → deposit — each a real,
  independently verifiable testnet transaction.
- **Paluwagan's rotation rule is enforced on-chain**: `payout()` (#9) only
  succeeded once every member had paid the round (#7 + the #8 friend tx). The
  contract returns `RoundNotComplete` otherwise — so #9 succeeding is itself
  proof the round was fully funded.
- **Smart-Savings custody is real**: a goal was opened (#10) then funded on
  chain (#11); the contract holds the funds and only releases them once the
  target is met or the unlock ledger passes.

### Update to the earlier scope note

The 2026-05-18 "Scope note" listed Paluwagan + Smart-Savings as the *next*
Week-2 item (scaffold + tests, then deploy). **That is now done** — both are
deployed, initialized, and exercised end to end via the app (this section).
DAO governance + the AI Tribunal remain Build-Award vision, still explicitly
out of the 30-day scope (SOW §13).

---

## Current Arisan deployment — Instawards Week 2 D2

**Date:** 2026-09-07 UTC · **Network:** Stellar Testnet · **Status:** active
evidence deployment.

| Variant | Contract | Upload · deploy · initialize |
|---|---|---|
| Demo, 30-second reveal | [`CDFIM3DPANUDSZJUMVFYOGCMMWUS545KDIZQIHBZWMWCA4THFKCPVB6N`](https://stellar.expert/explorer/testnet/contract/CDFIM3DPANUDSZJUMVFYOGCMMWUS545KDIZQIHBZWMWCA4THFKCPVB6N) | [`d6bbf81a…eb114`](https://stellar.expert/explorer/testnet/tx/d6bbf81a4ce05a7a83a47cd793b19e8b1bbde315a06529eb3408d3cc7b0eb114) · [`7dd3d2a1…539fc0`](https://stellar.expert/explorer/testnet/tx/7dd3d2a1ba72d6ff3a3a6526d935af590abf736bc9a7058e6b8d1f82a8539fc0) · [`ad12f9f3…a886`](https://stellar.expert/explorer/testnet/tx/ad12f9f3b41474739cc17973b150d323f50bb675a00e76252873f8bb6bc5a886) |
| Long cadence, 24-hour reveal | [`CAYJ7G3CPT5LYKV2P5E4GL7TNVDQKMMW6SA4WA4QYQZKCNLK45GE4VUL`](https://stellar.expert/explorer/testnet/contract/CAYJ7G3CPT5LYKV2P5E4GL7TNVDQKMMW6SA4WA4QYQZKCNLK45GE4VUL) | [`920004c7…411ce`](https://stellar.expert/explorer/testnet/tx/920004c77f35484a821e61d0dfa4893236e61b770b45beab6e984bc60f9411ce) · [`bc4845dc…58e87`](https://stellar.expert/explorer/testnet/tx/bc4845dc99bceb87a16a547382a0ab2cd6ad9d1e22676b37488aa7748fa58e87) · [`0aa1d906…ae5dd`](https://stellar.expert/explorer/testnet/tx/0aa1d9063435e0fd3c087256b3711a30edd10afffb077aa4dc8b6bd4280ae5dd) |

The current contract replaces the earlier deterministic, caller-CSPRNG, and
sealed-PRNG experiments with participant-bound commit-reveal. The real N=3
acceptance run proves a normal three-reveal round, a one-reveal timeout round,
a zero-reveal fallback round, three distinct winners, and a final contract
token balance of zero. See the concise
[`week-2-d2.md`](../instawards/week-2-d2.md) report for every transaction and
the exact threat model. Reproduce fresh deployments with
`bash scripts/deploy-arisan-d2-testnet.sh`.

The Arisan sections below are retained only as a historical record. Their
contract IDs and scripts are superseded and must not be used as current D2
evidence.

---

## Historical — superseded deterministic Arisan deployment

**Date:** 2026-05-23 (UTC, per on-chain ledger close time)
**Source / signer:** `GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7` (managed demo signer; SOW §13).
**Reproduction status:** superseded; use the current D2 deployment script and
verifier documented above.

A *prefund* ROSCA: every member locks their full cycle commitment (N × share)
into the contract before round 1. Each round, the contract picks a winner from
members who haven't won yet, and transfers the pot (N × share) to them. After
N rounds, every member has won exactly once and the contract balance is
*exactly* zero by construction — **late payment, default, and abscond are
structurally impossible** because there is no payment owed after join. One
contract holds many rooms keyed by `room_id`; rooms are *invite-only* via a
6-char code; there is no discovery.

### Deployed contract

| Contract | Contract ID | Deploy tx |
|---|---|---|
| arisan-rooms | `CD5HJBO7L3PRKHON6AR6QAVQ6V7BJJNP6UCJK3W7HIOD7D72DHLKNKTN` | [`bab82f67…7da13c`](https://stellar.expert/explorer/testnet/tx/bab82f674a11418dfbabb43ccab4006fc252d6c2bbdf084ceb312320f87da13c) |

Token (native XLM SAC): `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
(unchanged; production = USDC, the contract is asset-agnostic).

### Verifiable transaction trail · full N=3 prefund cycle

| # | Action (server action) | Tx hash (explorer) | Result |
|---|---|---|---|
| 1 | `arisanCreate({name, memberTarget:3, sharePesos:1000, cadence:"Weekly"})` — host locks 3× share | [`6f3564de…66a646`](https://stellar.expert/explorer/testnet/tx/6f3564debf77b05d35cfde9c2f5ad5fc844a2b3cf662577bc85940fea566a646) | room_id=1, code `ZBBY3C` |
| 2 | `arisanFriendsJoin(1)` — friend1 + friend2 join via code, each locks 3× share | (two friend-signed `join_room` tx — effect proven by row 5's 3/3 seats) | joined=2 |
| 3 | `arisanStart(1)` — host opens the cycle | [`ae49b679…5b0db`](https://stellar.expert/explorer/testnet/tx/ae49b67940bb626f4abd700d07e4a46a0816120cc51fe26d67e12d2f0eac9a76) | status → Active |
| 4 | `arisanKocok(1)` round 1 — contract picks winner on-chain, transfers pot | [`4267d9c8…85472b`](https://stellar.expert/explorer/testnet/tx/4267d9c8e4e2d9aeb036127ef39f00276233a4de9d61ecc5bc97d07bc785472b) | winner = friend1 (Teman A) |
| 5 | `arisanKocok(1)` round 2 — pool excludes prior winner | [`c3301c05…04b17`](https://stellar.expert/explorer/testnet/tx/c3301c0599be2e52622749d6bc4e15c891fd51d0c71e3a05cec16e25d1e04b17) | winner = friend2 (Teman B) |
| 6 | `arisanKocok(1)` round 3 — final round | [`f21683d8…b052b`](https://stellar.expert/explorer/testnet/tx/f21683d8fe2faec3559b7ceed68a75cc3744f0d4f409bcefa8291ef5168b052b) | winner = host (You) · status → Done |

### What this proves

- **Real Stellar testnet**, not unit tests. Six independent transaction
  hashes above; each was signed by the relevant party (host or friend
  Friendbot-funded key) and confirmed `SUCCESS` by Soroban RPC.
- **Prefund model holds**: every member locked N × share *before* round 1.
  After three `kocok` calls, the pot was disbursed three times, the contract
  balance for this room returned to **exactly zero**, and **every member won
  exactly once** (no repeats — the pool excludes prior winners by design).
- **Status state machine is enforced on-chain**: `Open` → `Active` (after
  `start_room`) → `Done` (after the N-th `kocok`). `start_room` is gated on
  `members.len() == member_target`; `kocok` is gated on
  `now ≥ next_kocok_deadline`.
- **Late payment / default / abscond are structurally impossible**: there is
  no payment owed after join. A member who stops engaging still wins their
  turn — their already-locked share funds the pot for everyone.

### Honesty notes (Build-Award preview)

- **Winner selection is deterministic on `(room_id, round)`** — not Soroban
  PRNG. Reason: PRNG output isn't available during transaction-footprint
  simulation, so a PRNG-driven `transfer(winner, …)` would write to a
  different account at execution than at simulation time, failing with
  "outside the footprint." Deterministic + fair (each member draws once)
  is the testnet preview compromise; **commit-reveal or VRF** is the
  production path.
- **Cadences run in seconds, not days**, so a full N=3 cycle is observable
  in a hackathon demo (JOIN_WINDOW=60s, Weekly=60s, Biweekly=120s,
  Monthly=300s). Production values would be 3 days / 7 / 14 / 30 days
  respectively. The "Pratinjau · Build-Award" chip in the UI flags this
  openly.

---

## Historical — superseded caller-CSPRNG Arisan deployment

**Date:** 2026-05-23 (UTC; same day, follow-up deploy)
**Why an update:** the first Week-3 deploy hit Soroban's storage-footprint
guard whenever the contract picked random storage keys (`pick_code` for
invite codes, `gen_range` for winner addresses). The compromise was to make
those picks *deterministic* on `(room_id)` / `(room_id, round)` — which
worked, but anyone with the join order could pre-compute every winner before
round 1 and any open room's code could be enumerated from `room_count()`.

This deploy moves the entropy to where it can be both real and footprint-safe:
- the **caller's browser CSPRNG** (`crypto.getRandomValues`) generates the
  invite code and the winner index;
- the values arrive in the transaction's argument list, so simulation and
  execution see *identical* inputs and the storage footprint matches;
- the contract **validates** them on-chain (invite-code uniqueness via
  `RoomByCode(code)` collision check; `winner_idx < pool.len()`).

Soroban's on-chain PRNG would still be the more honest *contract-internal*
source — commit-reveal or VRF is the hardening path — but CSPRNG-at-the-edge
is true randomness, not a predictable LCG, and the contract still gets the
final say on what's accepted.

### Deployed contract

| Contract | Contract ID | Deploy tx |
|---|---|---|
| arisan-rooms (v2, CSPRNG) | `CDAUA3TN4PRJFVHWBITT2DZMCY24DEZRA4NQLZLEX5CKL6AOA6RLII4S` | [`5c07d689…22364`](https://stellar.expert/explorer/testnet/tx/5c07d6896fc778d71048a4457fca7bff475764d47ded7ece7a918213c3022364) |

Wasm upload tx: [`63a2ade1…18f9d9`](https://stellar.expert/explorer/testnet/tx/63a2ade1a1c5c61592068d3c0b233d4aee151ce7cd3adfac37e68c2a4218f9d9).
Init (XLM SAC) tx: [`f4b18aac…1aa1dbf`](https://stellar.expert/explorer/testnet/tx/f4b18aacab47f6df4a7b3451bc339953743e682fa35ba87e1b66408bd1aa1dbf).
The previous v1 contract id stays in this document for the historical trail
but is no longer the active id in `web/.env.local`.

### Verifiable transaction trail · full N=3 prefund cycle (v2)

Run via `cd web && npx tsx scripts/verify-arisan.mts`; ordering of winners
*differs from the v1 run* (the seed is now CSPRNG, not `room_id * golden`)
— exactly the property the fix was meant to restore.

| # | Action (server action) | Tx hash (explorer) | Result |
|---|---|---|---|
| 1 | `arisanCreate({name, memberTarget:3, sharePesos:1000, cadence:"Weekly"})` — client-gen code `S3KG8N`, contract checks uniqueness | [`1689a1c9…8a4300`](https://stellar.expert/explorer/testnet/tx/1689a1c9b034c4f801cc1d0f9368a6d075d582558a6741988673aa9f608a4300) | room_id=1, code `S3KG8N` |
| 2 | `arisanFriendsJoin(1)` — friend1 + friend2 join via code (each locks 3× share) | (two friend-signed `join_room` tx — effect proven by row 3's 3/3 seats) | joined=2 |
| 3 | `arisanStart(1)` — host opens the cycle | [`83f5420f…26014`](https://stellar.expert/explorer/testnet/tx/83f5420f8afa5f5e694e81af98a5476b6bd35a9d71e5500eec4eee5c94f26014) | status → Active |
| 4 | `arisanKocok(1)` round 1 — caller draws idx from CSPRNG, contract validates + pays | [`510f9de5…65e4fd`](https://stellar.expert/explorer/testnet/tx/510f9de5d2f1c439cc582a971740caea145fc1821a1fb8db25a473542665e4fd) | winner = host (You) |
| 5 | `arisanKocok(1)` round 2 — pool excludes prior winner | [`649fc675…1b3117`](https://stellar.expert/explorer/testnet/tx/649fc675c3c51195aa4eadeb6a196ba8e77e43758f6c02e9af8471b5131b3117) | winner = friend1 (Teman A) |
| 6 | `arisanKocok(1)` round 3 — final round | [`5d7d8966…c23fe0`](https://stellar.expert/explorer/testnet/tx/5d7d8966c3e5d277f3a8a9c2ac2dcdff33f55b09e26c1aa89b9c3c5163c23fe0) | winner = friend2 (Teman B) · status → Done |

### Updated honesty notes (Build-Award preview)

- **Winner is drawn from the caller's browser CSPRNG**
  (`crypto.getRandomValues`), submitted as a `kocok(room_id, caller,
  winner_idx)` argument, and validated on-chain (`winner_idx < pool.len`,
  caller in `members`, deadline reached, member not in `Won`). The contract
  remains the source of truth for "who's eligible"; the caller picks one
  from that eligible pool.
- **Invite codes are drawn from the same CSPRNG** (6 chars from the 32-char
  alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, ~10^9 space), checked for
  uniqueness on-chain via `RoomByCode(code)`. The client pre-flights up to 4
  candidates so a 1-in-billion collision still resolves cleanly.
- **No-repeat is still structurally enforced** by the pool construction: the
  contract builds the pool of unwon members each round and rejects any
  `winner_idx` outside that pool's length.
- **Cadences still run in seconds, not days**, for demo observability
  (preview-vs-prod numbers unchanged from the v1 notes above).
- **Hardening path:** commit-reveal or on-chain VRF would make the *contract
  itself* the source of unpredictability, removing trust in the caller's
  CSPRNG. That sits beyond the 30-day SOW; this deploy is the honest
  in-scope answer.

---

## Historical — superseded sealed-PRNG long-cadence deployment

**Date:** 2026-05-23 (UTC; same day as the v2 CSPRNG deploy).
**Why a separate variant:** the live demo contract above runs in SECONDS
(`JOIN_WINDOW=60s`, `Weekly=60s`, `Biweekly=120s`, `Monthly=300s`) so a full
N=3 cycle fits inside a hackathon demo. That's *wrong for mainnet* — a real
"weekly" arisan firing every 60 seconds is unusable. The fix is a cargo
feature flag, not a fork: same source, one flag, two binaries.

Build the demo variant (default — what's live on
`salapi-blond.vercel.app/arisan`):

```
stellar contract build --package arisan-rooms
```

Build the mainnet candidate (days-based timings):

```
stellar contract build --package arisan-rooms --features production-cadences
```

Cargo manifest:

```toml
[features]
default = []
production-cadences = []
```

`#[cfg(feature = "production-cadences")]` gates flip `JOIN_WINDOW` 60s →
3 days, `MAX_POSTPONE_SECONDS` 300s → 3 days, `GRACE_PERIOD` 180s → 14
days, and the `cadence_seconds` match so `Weekly`/`Biweekly`/`Monthly`
resolve to 7/14/30 days.

`cargo test -p arisan-rooms` passes 5/5 under **both** flag settings. The
existing tests use a 4-day `first_kocok` offset and 7-/14-day advance ticks
between rounds — safe margin for the production-cadences run, no test
parameterization needed.

### Deployed contract (testnet)

| Contract | Contract ID | Explorer |
|---|---|---|
| arisan-rooms (production-cadences) | `CASG62WFLR7FTBVSCG7PZ56HMSXJYZC23YYGNBIQUM2UW4WU7P6H6L4V` | [contract](https://stellar.expert/explorer/testnet/contract/CASG62WFLR7FTBVSCG7PZ56HMSXJYZC23YYGNBIQUM2UW4WU7P6H6L4V) |

Re-deployed 2026-06-13 with the **sealed-PRNG draw** (`seal_kocok` + deterministic
`kocok`, no caller-supplied winner_idx). The prior id
`CC2F3Y7TP72AZNGXAQWGXEDE2NLXCCW3ONGTAHW2SJG7BVLMSPIJEVYK` is the superseded
CSPRNG-at-edge variant. Deploy + init was confirmed on-chain; the transactions
remain visible on the contract explorer page linked above. (The demo variant
was also re-deployed with the
sealed draw: `ARISAN_ROOMS_CONTRACT = CAI2KBQW6ZCM7TNJVT3UXC5IW6VLBN4DFDORNICWMQFJM7NVLBSKV3Y2`.)

Recorded in `web/.env.local` as **`ARISAN_ROOMS_PROD_CONTRACT`** (separate
from `ARISAN_ROOMS_CONTRACT` so the live web app kept targeting the demo
variant). This contract and its removed WSL-only script are superseded by the
current D2 deployment above.

### What this proves

- **The mainnet candidate compiles, deploys, and initializes cleanly on
  testnet** under exactly the cargo flag the mainnet runbook will use.
- **There are no two divergent forks of the contract** — same source, one
  flag. Anyone reviewing can verify both variants from a single review.
- **The hackathon-required "Mainnet" deploy step** is tracked separately from
  this public Testnet evidence; the `arisan_rooms` build step uses
  `--features production-cadences`. Live web stays on the demo
  variant so the public N=3 cycle remains observable in ~3 minutes.

---

## Screenshot pass of 30 May 2026

Seven screens were captured on the live app on 30 May 2026. The 14 pictures were never committed to this repository, so
this page no longer links them, and most of those screens have been replaced since. The README shows the app as it is
today.

---

## Disaster Vault — pool scaled to ~$2M (live testnet figure), 2026-06-02

**Date:** 2026-06-02 (UTC, per on-chain ledger close time)
**Contract:** disaster (hero) `CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ`

The public **"Disaster Vault · POOL TOTAL · LIVE"** figure — shown on
`/transparency`, `/vaults`, home, and the landing prototype — reads `total()`
straight off this contract (`disasterState()` → `stroopsToPesos()` →
display). For the AIBC pitch the pool was filled with **real testnet XLM**
until `total()` ≈ a $2,000,000-equivalent figure. **Nothing is hardcoded:**
the number the app renders *equals* `total()`, and "Verify on stellar.expert"
resolves to this contract so anyone can check it.

> **This is testnet XLM (Friendbot faucet — no real-world value).** The honest
> framing is *"this is the scale the rail can move and account for, on a public
> network, verifiable by anyone"* — not a claim of real custody of $2M. All
> TESTNET / PREVIEW / SANDBOX badges remain in place.

### How (reproduce: `cd web && npx tsx scripts/fill-disaster-vault.mts --target-usd 2000000`)

1. **Mint** — 1,800 fresh testnet accounts, each Friendbot-funded with 10,000 XLM.
2. **Consolidate** — each account swept (classic native `payment`) into one hub
   `GCSMQCQYSJNS42EUSLNQTWDBLSAITYZP3B2LIC2632VV4X4ENTMHVKTO`
   (a throwaway consolidation account; **not** the app's demo signer, whose gas
   balance is left untouched).
3. **Contribute** — the hub invoked `contribute()` 60 times (one per batch).
   Each call is a **real** native-XLM SAC `transfer` into the vault followed by
   `Total += amount` (`total = Σ contributions − Σ disbursements`; no
   disbursements were made this round).

### Result (independently re-read from chain — `cd web && npx tsx scripts/verify-fill.mts`)

| Quantity | Value |
|---|---|
| `total()` (stroops) | `180884964899773` |
| `total()` (XLM) | 18,088,496.49 |
| Display (PHP, ₱6.5/XLM) | ₱117,575,227.18 |
| Display (USD anchor, ₱58/$) | **$2,027,159.09** |
| Vault custody — native-XLM SAC `balance(contract)` | 18,088,496.49 XLM — **equals `total()`** |
| `is_disaster_active()` | true |

The SAC-balance check is the proof that matters: the vault **holds** the XLM,
so `total()` is backed by real on-chain custody — not a free-floating counter.

### Representative contribute tx hashes

Each confirmed `successful=true` on Horizon testnet **and** HTTP 200 on the
stellar.expert API; ledger range 2,878,245 → 2,878,582.

| Batch | Tx hash (explorer) | Ledger |
|---|---|---|
| 1 | [`7ae2c1edd8…`](https://stellar.expert/explorer/testnet/tx/7ae2c1edd894c87acc0300dc98a48997947caba441f4dc52258424e8d3afa293) | 2,878,245 |
| 2 | [`5e38ca7ad2…`](https://stellar.expert/explorer/testnet/tx/5e38ca7ad221eb3647bd91bee6a7baebbdadd118d77992370ece2f70787d7a5f) | 2,878,249 |
| 3 | [`9f0c27ac66…`](https://stellar.expert/explorer/testnet/tx/9f0c27ac66b3a26d3436a5c81231d410632ab7555d331463534339d32bee30ca) | 2,878,253 |
| 58 | [`67d0d2aeb3…`](https://stellar.expert/explorer/testnet/tx/67d0d2aeb3768d71f3d0d62303dd6959df167b9ff3291f10bfb0e040628e983e) | 2,878,574 |
| 59 | [`1486ebfdd9…`](https://stellar.expert/explorer/testnet/tx/1486ebfdd91d3c313e77fe7e2e4dc607d49a70a9af438e70115b42a49438c799) | 2,878,578 |
| 60 | [`c3c4af1b39…`](https://stellar.expert/explorer/testnet/tx/c3c4af1b39b98eb5870bd041c40a01117e3544d8678abc30ece4d55b123cd21b) | 2,878,582 |

60 contribute transactions in all (1,798 of 1,800 funded accounts swept; 2
sweeps failed and were skipped — those funds simply weren't contributed).
Verify any hash with `bash scripts/wsl-verify-tx.sh <hash …>` or
`cd web && npx tsx scripts/verify-fill.mts <hash …>`. Contract page:
`https://stellar.expert/explorer/testnet/contract/CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ`

### What this proves

- **The live figure is real and on-chain** — `/transparency` and the landing
  snapshot show `total()` ≈ $2.03M because the vault genuinely holds 18.09M
  testnet XLM (verified via the contract's own SAC balance).
- **Auditable end to end, no login** — open the contract on stellar.expert,
  read `total()`, walk the contribute trail.
- **No real money, no mainnet** — every XLM came from the testnet Friendbot
  faucet; badges stay TESTNET / PREVIEW.
