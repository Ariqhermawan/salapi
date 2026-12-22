# Salapi USDC migration: design

Status: design only. Nothing has been built, deployed, signed or written.
Base: `origin/main` = `96b17d3` (4 Dec 2026), read in the clean worktree `salapi-r2/_migrate`.
Inputs: `contracts.md`, `money.md`, `reads.md`, `provision.md`, `tests.md` (this folder), the plan doc
"Salapi USDC Migration Plan" (claude.ai artifact R2AfdBU98h4359xWDVx5h4), and the live Testnet reads recorded in those notes.
Paths are repo-relative. Line numbers refer to `96b17d3`.

**Critique fold-in (4 Dec 2026).** Fixes from `CRITIQUE.md` are folded in below and tagged `[C<n>]` with the issue
number. `origin/main` has moved to `21bacc3`: #190 shortened the market quote's edge copy, and #191 added a transfer
poster. In files #191 touched, line numbers shift. `SendScreen.tsx` is +4 after `:112`, `TransferActivityDetail.tsx`
+5 after `:153`, and `referrals.ts` +15 after `:115`, so `referrals.ts:170-216` is now `:185-231`. [C16]

Owner decisions this design implements (final, not reopened here):
- USDC for every transaction (Send, Donate, Disaster Vault, Withdraw). XLM only pays Stellar network fees.
- New Cause v2 and Vault v4 deployments with the Circle Testnet USDC token (Ariq approved, Testnet only).
- The XLM deployments become read-only archives. Refund, payout, proof and rating keep working there.
- New and existing accounts get a server-created USDC trustline and a 100 USDC grant from the existing referral treasury.
  Existing accounts are backfilled only after a separate owner go.
- Re-seed the 12 Gemini-photo example causes (same organizers) on the USDC contract, then unlist the XLM copies.
- Activity: new rows show exact `$`. Historic XLM rows show a USD estimate at transaction time, with XLM secondary.
  Every amount on a list has 2 decimals.
- No data is deleted. Every string ships in EN/TL/ID/VI. Money stays in 7-decimal integer units (bigint), never float.
- Arisan stays closed and is not migrated.

The relayed user request in this run ("for the campaign organizer: a real face photo for an individual, a logo for an
organization, plus earlier history and a rating on the profile") overlaps this migration in two places: the re-seeded
causes keep their organizers, and the organizer profile must keep history and rating across the XLM and USDC deployments.
It is covered in section 1.8 and PR-17.

---

## 1. Target architecture

### 1.1 Contracts

No contract code changes. Both WASMs are still installed on Testnet, so the new instances reuse the exact audited bytecode
with `--wasm-hash`. No rebuild is needed, and the unpinned toolchain cannot drift the hash.

| Deployment | WASM hash (installed, code TTL) | Constructor args |
|---|---|---|
| **Disaster Vault v4 · USDC** (deploy FIRST) | `001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74` (live until ledger 6,540,682) | `signers` = 3 distinct G addresses (owner Q1), `token` = `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, `cap_bps` = 2000, `timelock_ledgers` = 20 |
| **Cause v2 · USDC** (deploy SECOND) | `5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851` (live until ledger 6,532,958) | `token` = USDC SAC, `vault` = the new USDC vault C-address, `salapi` = a G account with an authorized USDC trustline (owner Q2; recommended `GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT`), `attestor` = `72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7` if the matching secret is in Vercel (owner Q3), else a new key |

Facts that drive this:
- Both contracts take the token in the constructor and have no admin, setter or upgrade
  (`contracts/cause-campaign-v2/src/lib.rs:537-553`, `contracts/disaster-v4/src/lib.rs:249-287`). Cause v2 `create`
  requires `config.token == token()` (`lib.rs:781`).
- All math is integer basis points on base units. Neither contract reads `decimals()`. The USDC SAC reports
  `decimals() = 7`, the same as the XLM SAC (live read). A 10 USDC donation at a 500 bps organizer fee splits exactly
  like 10 XLM: vault 1,000,000, Salapi 1,000,000, organizer 5,000,000, net 93,000,000 units.
- The real difference is trustlines. A transfer to a `G…` account with no USDC trustline traps with SAC
  `Error(Contract, #13)`, and a deauthorized line with `#11`. Contracts (`C…`) need nothing (issuer
  `auth_required = false`). Circle can freeze any holder (`auth_revocable = true`, clawback off).
- The Cause v2 vault fee goes to the constructor `vault` in the campaign token. Pointing the USDC cause at the XLM vault
  `CB76…C4VK` would strand the fees forever, because that vault only accounts for and pays out `cfg.token` (XLM).
- The live Cause v2 Salapi receiver `GCVWWHS6…MAA4` has **no** USDC trustline. Reusing it would make every USDC
  release revert. `GBNLHGO5…7SAT` already has an authorized trustline with an i64::MAX limit.
- The vault starts paused (`lib.rs:273`). Contributions and Cause fee transfers still work while paused. Releases need
  two guardians to propose, approve and execute `Unpause` first.
- `release_testnet` and the KYC waiver are gated on the Testnet network id, independent of the asset. Attestations
  bind `contract_id` and use per-contract nonces, so reusing the attestor key cannot replay across deployments.
  `KycPassed` is per contract, so beneficiaries are re-attested on the USDC contract.
- Do not edit `contracts/cause-campaign-v2/src/lib.rs`, not even the "token stroops" doc comment at `:118`.
  Soroban puts doc comments on contract types into the contract spec, so the source would stop matching the
  deployed bytecode.

The XLM deployments stay live and unchanged: Cause v2 `CABBME6V…RD6Z` (open escrows today: v2-29 41,429.67 XLM,
v2-26 7,775.30 XLM, v2-5 207,501.36 XLM AwaitingProof, v2-4 200,906.49 XLM Scheduled), Vault v4 `CB76BBGX…C4VK`
(15,650.16 XLM, unpaused, epoch 1), Cause v1, D3, D4 and D5.

### 1.2 Deployment registry, rollout switch, ids and routes

**Registry, server-only.** Replace the single-id helpers with an immutable, code-pinned list. No contract id ever comes
from env; this keeps the guard in `web/scripts/cause-v2-boundary.test.mts:120-126`.

```ts
// web/lib/server/causeDeployments.ts (new)
type CauseDeploymentKey = "v1" | "v2" | "v3";      // route prefix, saved/report id prefix, API namespace suffix
type CauseDeployment = {
  key: CauseDeploymentKey;
  contractId: string | null;                        // CONTRACTS.* constant; null = not pinned yet (unreachable)
  wasm: 1 | 2;                                      // expected version()
  asset: "XLM" | "USDC";
  tokenSac: string;                                 // CONTRACTS.tokenXlmSac | CONTRACTS.tokenUsdcSac
  apiNamespace: "cause-campaign-v1" | "cause-campaign-v2" | "cause-campaign-v3";
  draftsTable: "cause_campaign_v1_drafts" | "cause_campaign_v2_drafts";
  opsTable: "cause_campaign_v1_operations" | "cause_campaign_v2_operations";
  vaultKey: "legacy-v4" | "usdc-v4" | null;          // fee pairing (Cause v2 has no vault() getter)
  attestorEnv: "CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET" | "CAUSE_CAMPAIGN_V3_ATTESTOR_SECRET" | null;
  testnetKycWaiverDefault: boolean;                  // replaces the single-id default in causeCampaignV2.ts:56-59
};
// v1 CBXK… (XLM, wasm 1) · v2 CABBME… (XLM, wasm 2) · v3 <new> (USDC, wasm 2)
export function causeDeployment(key: CauseDeploymentKey): CauseDeployment | null;
export function causeDeploymentByContract(contractId: string): CauseDeployment | null;
export function currentCauseDeployment(userId: string | null): CauseDeployment;   // where new causes are created
export function causeDeploymentRole(d: CauseDeployment, userId: string | null): "current" | "archive";
export const verifiedCauseDeployment: (d: CauseDeployment) => Promise<string>;   // ONE memoizeSuccessByKey keyed by contractId:
                                                                                  // version === wasm, token === tokenSac, attestor non-zero
```

[C20] `memoizeSuccess(read, ttlMs)` takes no key (`web/lib/server/memoize-success.ts:7`). PR-04 adds
`memoizeSuccessByKey(read: (key: string) => Promise<T>, ttlMs)` beside it, with its own tests, and uses one instance
for every cause deployment. `section-loading.test.mts:62-69` currently requires exactly one
`memoizeSuccess(readVerifiedCauseV2Deployment…` call. PR-04 changes that assertion to "one keyed memoized
deployment reader". It does not still pass as is.

`web/lib/server/vaultDeployments.ts` (new) does the same for Vault v4: `legacy-v4` = `CB76…` (XLM, still honors
`DISASTER_V4_CONTRACT` as today, so CI keeps disabling it with `not-a-contract`) and `usdc-v4` = the new vault (pinned
constant only). `disasterV4Deployment()` (`web/lib/server/disasterV4Pool.ts:14-24`) takes a vault entry and checks
`cfg.token === entry.tokenSac`, `cap_bps === 2000` and `timelock_ledgers === 20`.

New constants in `web/lib/server/stellar.ts:39-48`: `tokenUsdcSac` (re-export of `USDC_TESTNET_SAC` from
`web/lib/wallet-activity.ts:9`, no second literal), and after the deploy `causeCampaignV3Usdc` and `disasterV4Usdc`.
`causeCampaignV2Id()` stays as the alias of the XLM archive and is never repointed.

**Rollout switch, server-only.** `web/lib/server/usdcRollout.ts` (new):

| `SALAPI_USDC_ROLLOUT` | New causes, donations, Vault contributions, Send, Home balance | Public listing |
|---|---|---|
| `off` (default; also any unknown value) | XLM, exactly as today | v1 and v2 as today; v3 not listed |
| `preview` | USDC only for user ids in `SALAPI_USDC_ROLLOUT_OWNERS` (comma list, server-only); XLM for everyone else | as `off` (v3 reachable only by direct link) |
| `default` | USDC for everyone; v2 and `legacy-v4` become archives | v3 is the catalog; v2 shows under "Earlier causes · Testnet XLM" |

- `usdcRolloutPhase()`, `usdcForUser(userId)`, `usdcListedPublicly()`. On `VERCEL_ENV=production`, `preview` with an
  empty owners list resolves to `off` at runtime (fail closed; no build-time throw).
- `currentCauseDeployment(userId)` returns v3 only when `usdcForUser(userId)` and v3 is pinned and verified. When the
  phase is `default` and v3 fails verification, creating and donating fail closed with "Causes are temporarily
  unavailable." There is never a silent fallback to XLM for new writes.
  - *As built in PR-04 (#203 review):* `currentCauseDeployment` and `causeDeploymentRole` are synchronous and treat
    pinned as verified (PR-06 pins only a read-back-verified id, R1). The caller verifies before it writes, so a v3
    that later fails verification fails closed in `preview` too (owners' v2 stays archived; no XLM fallback). PR-08
    and PR-09 keep that rule, or make both async on `verifiedCauseDeployment(v3)` before they call them.
- Readers distinguish **listed** (catalog, Home, ticker, landing; depends on the phase) from **addressable** (detail,
  manage, activity, receipts, refund, release, rate, proof; true for every pinned deployment in every phase). A
  rollback to `preview` or `off` hides v3 from lists, but every USDC cause stays readable and settleable.
- **[C10] Donate follows the cause, not the phase.** A gift to a v3 cause is allowed whenever v3 is pinned and
  verified, the cause is Funding, and the donor has an authorized USDC trustline.
  - The phase decides only listing, where new causes are created, and the asset of Send and Contribute.
  - v2 closes for donations only in `default`.
  - So after a rollback, partly funded USDC causes keep taking gifts by direct link, and v2 reopens.
  - Before the first flip no v3 cause exists outside the team's preview tests, so nothing public changes.
- The UI never reads the flag. Servers return `deployment` and `asset` with every cause, receipt, balance, ticker row
  and vault figure, and components format from that data. No `NEXT_PUBLIC_*` flag, so cached public responses stay
  consistent.
- **[C8] Phase-only public responses.** Anything served from `web/app/api/public/**`, and anything carrying
  `Vercel-CDN-Cache-Control` or `s-maxage`, depends only on `usdcRolloutPhase()` / `usdcListedPublicly()`, never on
  `usdcForUser`. Those headers are on the catalog, disaster-vault, featured-disaster, recent-donations,
  cause-organizers and landing-stats routes, and a CDN copy is shared by every visitor.
  - Per-user choices (preview owners) are made only in server actions and dynamic pages.
  - What this means in `preview`: owners still see v2 causes as Funding in public lists and get the archive refusal
    when they prepare a gift. Their Home vault tile, read from `/api/public/disaster-vault`, shows CB76, while
    `/vault`, a dynamic page, shows the USDC vault.
  - A unit test scans `app/api/public/**` and fails if any file imports `usdcForUser`.
- **[C8] How clients find the deployments.** The catalog loaders run in the browser with fixed namespaces
  (`CauseV1CausesScreen.tsx:107,135-144`, `home-campaigns.ts:170,192,253`).
  - Every namespace's catalog page therefore returns `role: "current" | "archive"` and `listed: boolean`, computed
    from the phase.
  - Clients fetch v1, v2 and v3 and order the results by role. Home keeps `current` only.
  - An unlisted namespace answers `{ ok: true, listed: false, page: { causes: [] } }`.
- The pattern follows `CAUSE_V2_TESTNET_KYC_WAIVER`, which is on by default only for pinned ids. It becomes
  `deployment.testnetKycWaiverDefault`, true for v2 and v3.

**Ids and routes.** `v2-N` keeps meaning the XLM contract forever. It is persisted in `saved_causes`, `cause_reports`,
evidence paths `reporter/v2-N/*`, on-chain metadata and proof URIs, posters and notification hrefs. USDC causes are
`v3-N`. The new contract restarts `NextId` at 1 (`lib.rs:551`), so the prefix is what separates them.
- "v3" is a route and namespace generation only. The WASM still reports `version() = 2`, and users never see "v3"
  except in URLs. The one visible "Cause v2 #N" string (`web/components/DisasterControls.tsx:566`) becomes "Cause #N".
- Client-safe parser `web/lib/cause-deployment.ts` (new): `parseCauseRouteId("v3-12") → { key: "v3", id: 12n }`.
  - **[C18]** A bare number returns `{ bare: 12n }`, and each caller keeps its own legacy meaning. Today a bare number
    means three different things:
    - in `/cause/<n>` it is a D4 campaign redirect (`web/app/cause/[id]/page.tsx:67`), not v1;
    - in saved-cause and report ids it means v1 (`saved-causes.ts:1-2,12`);
    - in Cause v2 server actions it means v2.
  - Every builder and parser listed in `reads.md §3` moves to it: `cause-v2-route.ts:12`,
  `flow-exit.ts:51-56`, `inbox.ts:19-22`, `home-campaigns.ts:65,205,240,250,253,261`, `saved-causes.ts:1-14`,
  `cause-reports.ts:34-42`, `wallet-activity.ts:26,53`, the route pages under `web/app/cause/[id]`,
  `web/app/donate/[id]`, `web/app/manage/[id]/[[...parts]]` and `web/app/create/live/[id]`, and the components listed
  there.
- API namespace: `web/app/api/public/cause-campaign-v2/*` stays bound to the XLM deployment forever. Add
  `web/app/api/public/cause-campaign-v3/*` (`catalog`, `[id]`, `[id]/proof/[stage]`, `[id]/proof/[stage]/image`,
  `metadata/[draftId]`, `recent-donations`, `featured-disaster`) as thin wrappers over the same handlers, which take a
  `CauseDeployment`. USDC causes commit `…/cause-campaign-v3/metadata/<draftId>` and
  `…/cause-campaign-v3/<id>/proof/<stage>` on-chain. The expected-URI builders (`causeCampaignV2.ts:82,105,266,455-456`)
  and `causeV2DraftIdFromMetadataUri` (`web/lib/cause-v2-disaster-feed.ts:23-32`, which returns
  `{ namespace, draftId }`) use `deployment.apiNamespace`.
- New v3 proof storage paths are prefixed `v3/<id>/<stage>/<uuid>.<ext>` in the existing `cause-campaign-v2-proof`
  bucket. Readers use the stored `storage_path`, so v2 paths stay as they are.
- **[C2] Server actions and client state carry the full id.** Every Cause v2/v3 server action takes the route id
  (`"v2-5"` or `"v3-5"`), never a bare `campaign.id`.
  - The actions are donate, rate, proof, release, refund, updates, manage settings and edit. Today clients send a bare
    id: `CauseV2DonationScreen.tsx:122,301`, `CauseV2DetailScreen.tsx:225`, `CauseV2ManageScreen.tsx:305`,
    `cause-v2-updates-actions.ts:27`.
  - For one release a bare id is accepted as v2, its meaning today, so open tabs keep working. After that it is
    refused. It never resolves to "current".
  - `readCauseV2Campaign(deployment, id)` takes the deployment explicitly.
  - Client storage keys use the route id: `salapi.cause-v2-donation-review.<routeId>.v1` (`CauseV2DonationScreen.tsx:56`)
    and the manage/edit/updates flash keys. The stored preview carries `contractId`, and `readPreview` rejects a
    mismatch, so a v2-5 review can never be confirmed from `/donate/v3-5/review`.
  - The route's React `cache` is keyed by the full id (`web/app/cause/[id]/page.tsx:20`).
- **[C1] Confirm and reconcile resolve the contract from the saved data, never from "current".**
  - Every `…Confirm…(intentId)` resolves `causeDeploymentByContract(payload.contractId)`, which must be a pinned id.
    It then re-checks the role rules for that deployment: archive closure for donate, create and edit goal.
    Today these compare with the single id (`cause-v2-actions.ts:264,359,495-497,599,684`).
  - `causeV2CheckOperation(hash)`, `causeV2ReadPendingOperation`, `causeV2CheckEdit` and the publish check find the
    operation row by (owner, wallet, hash) with `contract_id` among the pinned cause contracts. They then use that
    row's contract. Today they filter by `verifiedCauseV2Deployment()` (`cause-v2-actions.ts:715-723`).

### 1.3 Two-deployment reads

Supabase needs no schema change for the Cause v2 tables. `cause_campaign_v2_drafts`, `_operations`, `_proofs`,
`cause_v2_donor_display` and `cause_v2_updates` already carry `contract_id` in every row and unique key, so v2 and v3
share them. The filter value has to come from the deployment of the route or context, not from the single
`verifiedCauseV2Deployment()`. The asset is derived from the registry by `contract_id`. There is no redundant
`asset_code` column that could drift. New payload and receipt JSON also writes `asset: "USDC"`, so a row explains
itself in audits. Old rows keep `quoteUsdPerXlm`; new rows omit it, and readers accept both.

| Surface | Change |
|---|---|
| `tableFor()` / `draftContractId()` / `readPublishedCauseV2CatalogMetadata()` (`web/lib/server/causeV1Drafts.ts:293-304,983-1043`) | Route through the registry: any wasm-2 deployment uses the v2 tables. New drafts are accepted only for `currentCauseDeployment`; published reads for any pinned deployment. |
| Catalog (`publicCauseV2Catalog`, `causeCampaignV2.ts:179-225`; loaders `CauseV1CausesScreen.tsx:100-145`, `home-campaigns.ts:188-221`) | One sequence per deployment. Rows keyed `${key}-${id}`, never merged into one id space (the loaders throw on a contract change mid-scan). `/causes` = v3, then "Earlier causes · Testnet XLM" (v2, v1). Home and the ticker read listed current only. **[C8]** Each page carries `role` and `listed` from the phase, and clients fetch every namespace. **[C11]** Each catalog row carries `organizerRating`, computed by the server across every pinned deployment, so card ratings no longer sum only the loaded rows (`CauseV1CausesScreen.tsx:184-195`). |
| Projections (`causeCampaignV2.ts:68,204,321`, `causeOrganizer.ts:37`, `causeV2Ticker.ts:35`) | `campaign.config.token === deployment.tokenSac` instead of `CONTRACTS.tokenXlmSac`. |
| Detail, manage, edit, activity, proof (`publicCauseV2Detail`, `readCauseV2Campaign`, `publicCauseV2Display`, `publicCauseV2Donations`, `readVerifiedCauseV2Proof`) | Take the deployment from the route prefix. Confirm and reconcile take it from the intent payload or the operation row **[C1]**. Archive keeps refund, release, rate, proof, updates, and the settings that move no money: pause, unlist and end **[C24]**. Donate, edit goal and edit cause close. |
| Owner lists (`cause-v2-actions.ts:407-415`, `useAccountCounts.ts:21-23`, `CauseV1ManageScreen.tsx:188-212`) | Read v3 and v2. Archive items under "Archived causes" so organizers still see payouts and refunds. |
| Inbox (`web/lib/inbox.ts:26-33`, `web/app/inbox-actions.ts:27-60`) | `{ deployment, id }` pairs. "Live" notices from current; "rate" notices from current **and** archive, because archive payouts still need 3 distinct donor ratings for `release_testnet`. |
| Wallet Activity context (`web/lib/server/walletActivityContext.ts:11,20,68-90,108,128`) | Deployments map built from both registries. Allow `item.asset.code === deployment.asset` for cause contracts and `entry.asset` for vaults. `causeDeployment: "v1"|"v2"|"v3"` replaces `causeVersion`. Title allow-list covers every pinned cause deployment. `causeDonationSplit` (`wallet-activity.ts:131-142`) drops its XLM guard. Client validators (`NotificationsScreen.tsx:83,92-93`) accept the new values. |
| Vault (`disaster-v4-actions.ts:117-128`, `disasterV4Activity.ts:95-159`) | One activity scan per (vault, cause, SAC) triple from the registries: `/vault` = (usdc-v4, v3, USDC SAC); `/vault/legacy-v4` = (CB76, CABBME, XLM SAC). `readDisasterV4Activity` is reused as-is (its cache key already has all three ids). **[C3]** Every vault action takes `vaultKey: "usdc-v4" \| "legacy-v4"`, resolved through `vaultDeployments.ts` and never a client contract id. Membership is checked against that vault's config. Today `deployment()` is called with no argument at `disaster-v4-actions.ts:33,89,100,121,157,206,236,272`. |
| NGO payouts (`web/app/ngo-actions.ts:19-38`, `/ngo/[id]`) **[C3]** | Read the proposals of both vaults, and tag each payout with that vault's `asset`. Today only the current vault is read, so XLM payouts would vanish from `/ngo/<wallet>`. |
| Vault receipt (`disasterV4ContributionReceipt`, `disaster-v4-actions.ts:200-230`; `web/app/vault/success/[id]/page.tsx:19-23`) **[C3]** | Match the envelope's contract against every pinned vault, and return that vault's asset and pool. Old XLM receipt links keep working, and a USDC pool is never shown under an XLM receipt. |
| Featured disaster (`publicCauseV2FeaturedDisaster`, `causeCampaignV2.ts:242-311`) **[C19]** | Paired by vault. `/vault` (usdc-v4) features only v3 disaster causes, whose fees fund it. `/vault/legacy-v4` features v2 disaster causes. |
| Landing (`web/lib/server/landingStats.ts`, `web/lib/landing-stats.ts`, `web/public/landing/landing.js:190-216`) | Return `raisedByAsset: { USDC: units, XLM: stroops }`. Counts stay cross-deployment, keyed `${contractId}:${id}`. Hero figure per owner Q7. |
| Organizer profile (`readProfile`, `causeOrganizer.ts:57-93`) | Read every pinned cause deployment (v1, v2, v3), each with its own token check. `verifyCauses` takes a deployment. Rating sums on-chain ratings across all of them (ratings do not depend on the asset). Total raised per asset. **[C11]** Each deployment is read on its own. A failed one marks the profile `partial: true` (rating hidden, as today), and the other deployments still render; an unpinned one is skipped. Today one rejection blanks the whole profile (`:71-75`). `partial` is counted after unlisted rows are removed, not over raw published rows (`:59-69`). |
| Admin user detail (`adminUserDetail.ts:30-90`) | Follow-up, out of scope: it reads D4 only today. |
| Referral qualification (`referrals.ts:170-216`) | Follow-up, out of scope: it counts D4 only today, which is already stale. |

### 1.4 Money, amounts and display

- **USD to USDC is exact.** `usdCentsToUsdcUnits(cents) = cents * 100_000n`. No CoinGecko quote is read for any USDC
  amount: donate, contribute, create goal, edit goal, Send. The forced refreshes at `cause-v2-actions.ts:447`,
  `disaster-v4-actions.ts:158`, `cause-v1-actions.ts:197` (v3 path only) and `cause-v2-edit-actions.ts:257`
  (v3 path only) go away for USDC. Quotes remain for legacy XLM flows, the XLM fee shown in fiat, and USDC shown in
  PHP/IDR/VND (`formatUsdcLocal(units, prices, locale)` = units × `usdc.prices[cur]`, always marked "≈").
- **"$" means 1 USDC.** This follows from the owner rule "new rows $ exact". The `estimateUsdc` comment
  ("never assume 1:1", `web/lib/market-prices.ts:71`) still applies to XLM estimates.
- **Formatters** (`web/lib/usdc-money.ts`, new, float-free, added to `INVENTORIED_PATHS` in
  `web/scripts/check-money-path.mjs:7-8`):
  - `formatUsdcList(units)`: `$12.50`, half-up to the cent, and `< $0.01` for amounts above 0 and below a cent. Used
    on every list (Activity rows, cards, ticker, vault rows).
  - `formatUsdcAvailable(units)`: floored to the cent. Used for "available" and limits.
  - `formatUsdcExact(units)`: `$0.003`, `$12.50`, up to 7 decimals, trimmed to at least 2. Used on receipts and details.
  - `formatXlmList(stroops)`: `12.35 XLM` (2 decimals) for the secondary XLM line on lists.
- **Historic XLM rows.** Primary `≈ $1.23` at the **transaction time**, secondary `12.35 XLM`, and a receipt line
  "Value on 3 Dec 2026 · CoinGecko". The price comes from, in order:
  1. Salapi's own receipt by tx hash (`quoteUsdPerXlm` / `amountUsd` stored for Cause v1/v2 donations).
  2. The new `market_price_history` table: hourly XLM/USD buckets from CoinGecko `coins/stellar/market_chart/range`
     with the existing `COINGECKO_DEMO_API_KEY`, which covers 365 days (all Salapi Testnet history). A daily cron fills
     it, a lazy fill handles misses, and `currentWalletActivity` (`web/lib/server/walletActivity.ts:117-149`)
     attaches `usdAtTime` in one batched query per page.
  3. Otherwise XLM only, with no `$`. Today's price is never used in place of the price at the time.
  The conversion `stroops × usd` uses a scaled bigint parsed from the `numeric` string, never float.
  - **[C29]** For ranges over 90 days CoinGecko's `market_chart/range` returns daily points, so the fill requests
    windows of 90 days or less to get hourly points. A miss on a page is filled in `after()`, outside the request,
    and the row renders XLM-only until then.
- **[C16] Transfer poster (#191, after the design base).** `TransferShareSheet` is opened from Send success
  (`posterAmount`, `SendScreen.tsx:417`), from the Send receipt link (`WalletSuccessScreen.tsx:52-56`) and from
  Activity (`TransferActivityDetail.tsx:117-120,240`). Today its amount is `"≈ $X"` at today's quote, or `"10 USDC"`.
  - A USDC poster uses `formatUsdcList`.
  - A historic XLM poster uses `usdAtTime` (PR-13), or XLM only.
  - `lib/transfer-share.ts` and `lib/transfer-poster.ts` join PR-07.
- **[C22] Archive totals, organizer profile and landing.** "≈ $Y earlier in Testnet XLM" is shown only when every
  confirmed donation to that cause has a stored receipt quote and nothing was refunded. Then
  USD = Σ `receipt.amountUsd` × net/gross. Otherwise the archive total is XLM with 2 decimals and no `$`. Direct
  contract calls and refunds have no price at the time, so they never get one invented.
- **Copy.** Every new or changed string ships in en/tl/id/vi, with the English key changed in the component and all
  four dictionaries together (`CLAUDE.md` §3.3). Legacy D3/D4/D5/Savings/Arisan strings stay XLM.

### 1.5 Fee handling

| Fee | Asset | Who pays | Check |
|---|---|---|---|
| Stellar network fee, Soroban calls (donate, contribute, Send, create, rate, release, refund, proof, guardian actions) | XLM | the user's own wallet | before review: `NETWORK_FEE_ESTIMATE_STROOPS` (0.1 XLM) ceiling against XLM available; after `prepareContractCallAs`: `BigInt(prepared.feeStroops) <= xlmAvailableStroops`. **Independent of the USDC amount.** |
| Stellar network fee, classic ops (Withdraw) | XLM | user | `hasNetworkFeeBalance(account, params, ops)` (unchanged) |
| Grant / sponsored trustline transaction | XLM | the treasury | treasury XLM floor (section 1.6) |
| Trustline base reserve (0.5 XLM) | XLM | the treasury sponsors it in the grant tx; a manual Enable USDC is paid by the user | `num_sponsored` is already counted by `availableBalanceFromHorizon` and `hasNetworkFeeBalance` |
| Cause fees 1% vault + 1% Salapi + 0–5% organizer | USDC | inside the contract, from the donation | unchanged contract math |
| Withdraw fee 0.25 USDC | USDC | user | unchanged (`app/usdc-wallet-actions.ts:18-20`) |

The spend rule splits in two (`web/lib/usdc-spend-check.ts`, new; `web/lib/spend-check.ts` stays for legacy XLM flows):

```ts
usdcSpendCheck({ amountUnits, usdc: { trustline, authorized, availableUnits }, xlm: AvailableBalance, feeStroops,
                 recipient?: { trustline, authorized } })
// → ok | { reason: "no_trustline" | "unauthorized" | "balance" | "fee" | "recipient_trustline" | "recipient_unauthorized", … }
```

- `balance` compares the amount to USDC available (balance − selling liabilities) only. The limit is never "minus the fee".
- `fee` compares the fee to XLM available (native − reserve − liabilities; the trustline subentry is counted unless
  sponsored). Its copy says to add XLM, never "try a smaller amount".
- **[C26]** A recipient account that Horizon answers with 404 (it never existed on chain) is reported as
  `recipient_trustline`: "@user can't receive USDC yet". Create warns, without blocking, when the beneficiary account
  does not exist.
- `/api/account/spending` gains an additive `usdc: { trustline, authorized, availableUnits }` field. The XLM fields and
  validators stay, because Cause v1, Arisan, D4 and Circle donate still use them. `readAccountSpending` becomes
  `readAccountBalances` (one Horizon read gives both).
- SAC `#11` / `#13` are mapped only for **direct** SAC calls (Send). In contract-mediated calls (donate, contribute) the
  codes collide with Cause v2 `#10 NotDonor` / `#13 BelowThreshold` and Vault v4 guardian errors, so those flows
  pre-check through Horizon and re-read both balances after a failure. Contribute simulation failures stop going through
  `disasterError` (`web/lib/disaster.ts:82-108`).
- XLM top-ups: Friendbot only funds accounts that do not exist yet, and new wallets start with 10,000 XLM. A wallet that
  spent its XLM can no longer pay fees. Home shows "Network fee balance" with a low warning below 1 XLM. A treasury XLM
  top-up is owner Q10.

### 1.6 Provisioning, the grant and the backfill

**One atomic, treasury-sourced transaction per wallet.** This is the server-created trustline plus the 100 USDC grant:

```
source = treasury (sequence = treasury's), fee = fee_stats p70 × ops (cap 10,000 stroops/op) [C29], timeout 120 s, no memo
  [no trustline yet]  beginSponsoringFutureReserves(sponsoredId = user)   source: treasury
                      changeTrust(USDC:GBBD47IF…LFLA5, default limit)      source: user
                      endSponsoringFutureReserves()                         source: user
                      payment(user, USDC, "100.0000000")                    source: treasury
  [trustline exists, authorized, headroom ≥ 100]  payment(user, USDC, "100.0000000")   source: treasury
signatures: treasury (+ user when the trustline ops are present)
```

Why this shape and not `setupUsdcTrustlineAs` followed by a separate payment:
- **Atomic.** There is never a "trustline but no grant" state.
- **It never touches the user's sequence number.** The user is only an operation source, so an in-flight Prepare →
  Confirm intent of that user (built on sequence N) cannot be invalidated by `tx_bad_seq`.
- **Wallets low on XLM still succeed,** because the treasury sponsors the 0.5 XLM reserve.
- **Only the treasury sequence is involved,** and it is serialized by the shared lock.

Cost: 0.5 XLM is locked on the treasury per sponsored trustline (49 XLM for 98 wallets). The treasury floor counts
`num_sponsoring`.

- **[C27] Scope of the user key.** The user's custodial key is decrypted in `after()` and in the cron job. It signs
  only after `validTreasuryEnvelope` has confirmed all of the following:
  - exactly four operations: `beginSponsoringFutureReserves(source treasury, sponsored user)`,
    `changeTrust(USDC, default limit, source user)`, `endSponsoringFutureReserves(source user)` and
    `payment(treasury → user, 100 USDC)`;
  - transaction source = treasury, no memo, and `maxTime` no more than 120 s ahead.

  It never signs the payment-only shape.
- **[C29] Fee.** Use Horizon `fee_stats` `fee_charged.p70` per operation, capped at 10,000 stroops. A fixed
  100 stroops per operation can stall on a surge and then loop through retries.

**State machine:** `web/lib/server/usdcGrants.ts`, copied from `claimReferralReward`
(`web/lib/server/referralPayouts.ts:241-330`).
1. `usdcGrantMode()`: `USDC_GRANT_MODE` = `off` (default) | `signup`. In `signup`, only wallets with
   `wallets.created_at >= USDC_GRANT_SINCE` (ISO, server-only) are granted by the app. Older wallets are reached only by
   the backfill script, which carries the owner go.
   **[C5]** `off` stops new builds only. Reconciling existing `submitted` rows keeps running from the cron job and
   from `claimUsdcGrant`, so a rollback never freezes a grant that is already in flight.
   **[C7]** `USDC_GRANT_EPOCH` (server-only, default `1`) is written to every row. The owner bumps it after a Testnet
   reset. (PR-02 review: `network_epoch` has no column default, so every insert must pass it explicitly.)
2. Load the wallet row with the admin client, decrypt, and check that the keypair derives the stored key (new export
   `loadCustodialSigner(userId)` in `web/lib/server/userWallet.ts`, sharing `savedSigner`). Eligibility: auth user exists,
   is not anonymous (`web/lib/server/accountWallet.ts:17` rule) and is not banned.
3. Insert a `pending` row in `usdc_grants` (`23505` means the row exists). `paid`/`skipped` → done. `submitted` → reconcile.
4. Horizon account read. A 404 → `ensureTestnetAccount` (Friendbot) only here. Any other error stops.
5. Trustline present and authorized → payment-only shape; check `limit − balance ≥ 100` (`testnetUsdcBalance` gains
   `limitUnits`), otherwise skip `line_full`. Present but not authorized → skip `trustline_unauthorized`. Absent → the
   sponsored shape.
6. Take the treasury lease on the **existing** `referral_reward_treasury_lock` row (`lock_id = 1`): grants and referral
   payouts share one treasury sequence. Compare-and-set the row to `preparing`.
7. Treasury checks **[C28][C5]**:
   - The treasury's USDC trustline is authorized, and USDC available (balance − selling liabilities) ≥ 100 +
     `USDC_GRANT_REFERRAL_RESERVE` (default 200), so grants cannot starve referral rewards.
   - XLM available, from `availableBalanceFromHorizon` (its reserve already counts `num_sponsoring`), ≥
     `USDC_GRANT_TREASURY_MIN_XLM` (default 50) + 0.5 for the new sponsorship + the fee.
   - Grants in `submitted` or `paid` with `submitted_at` in the last 24 h < `USDC_GRANT_DAILY_CAP` (default 200).
     Count by `submitted_at`, not `created_at`, so a pending backlog older than 24 h still counts when it is
     submitted. This count is taken under the treasury lease, so it is serialized.
   If any check fails, revert the row to `pending` and return `treasury_unfunded` / `daily_cap`. Never fall back to
   another key.
8. Build, sign, **save hash + XDR as `submitted` (and `submitted_at = now()`) before submitting**, then reconcile by
   hash. A saved envelope is only ever resubmitted unchanged while it is valid.
9. A transaction confirmed failed is moved to `previous_hashes`, `attempt + 1`, back to `pending`. A transaction
   reported `missing` is rebuilt only when all of these hold **[C5]**:
   - Horizon `/transactions/<hash>` is 404.
   - RPC `getTransaction` is NOT_FOUND.
   - Either the treasury account's current sequence is at or past the saved envelope's sequence (another transaction
     used that sequence, so ours can never land), or the latest ledger closed more than 60 s after `maxTime`.

   Otherwise the row stays `submitted`. Horizon ingestion lag must never cause a second 100 USDC.

   A rebuild also moves the old hash to `previous_hashes` and does `attempt + 1`, exactly like a confirmed failure:
   the schema enforces `cardinality(previous_hashes) <= attempt` (PR-02 review), so a row can never wedge in
   `submitted` after 10 rebuilds.

   After 5 attempts the row becomes `failed` (manual) and keeps its last hash and XDR, as the `usdc_grants_tx_state`
   constraint requires. This also closes the referral gap where an expired, missing envelope stays pending forever.

`web/lib/server/usdcTreasury.ts` (new) holds what both flows share, extracted from `referralPayouts.ts` with referral
behaviour unchanged: `treasuryConfig()` (`REFERRAL_REWARD_TREASURY_SECRET` / `_PUBLIC`, the secret must derive the
public key), `acquireTreasuryLease`, `releaseTreasuryLease`, `transactionStatus`, and the envelope validator
generalized to `validTreasuryEnvelope(xdr, hash, treasury, expectedOps)`. `hasUsdcTrustline` (`referralPayouts.ts:83-86`,
which ignores `is_authorized`) is replaced by `testnetUsdcBalance`.

Triggers (none on GET renders, apart from the sign-in callback that already creates the wallet):
- `finishSignIn` (`web/lib/server/post-login.ts:44-56`) and `initializeWallet` (`web/app/wallet-setup-actions.ts:7-17`)
  schedule `provisionUsdcGrant(userId, "signup")` with `after()` from `next/server`. A failure never changes the
  redirect. Check the `after()` contract in `web/node_modules/next/dist/docs/` before implementing: the repo does not
  use it yet.
- `walletUsdcState` (`web/app/usdc-wallet-actions.ts:62-102`) returns `grant: { status }`. A new server action
  `claimUsdcGrant()` lets the Top up · USDC screen retry.
- Sweep: `web/app/api/cron/usdc-grants/route.ts` (`CRON_SECRET` bearer, `maxDuration = 60`, at most 5 wallets per run),
  triggered every 10 minutes by Vercel Cron (`web/vercel.json`; first by `.github/workflows/usdc-grants.yml`, now the
  manual fallback). It picks up `pending` and `submitted` rows plus wallets created since `USDC_GRANT_SINCE` that have
  no row (wallets created lazily by `getSigner()`). Horizon calls stay out of `resolveReadySigner`, which every action runs.

**Backfill:** `web/scripts/backfill-usdc-grants.mts`, the same module run from Node.
- Run with `node --experimental-strip-types --conditions=react-server --env-file=<file> scripts/backfill-usdc-grants.mts`.
  The shared modules use relative imports, as `web/scripts/seed/app-modules.ts` does.
- Dry run by default (no Friendbot, no submit, no DB write). `--apply` also needs `--owner-go YYYY-MM-DD` equal to
  today's UTC date. Other flags: `--limit N`, `--batch-size N`, `--after <user_id>`, `--user <uuid>`.
- Preflight, which aborts before touching any wallet: Horizon and RPC passphrase are Testnet, `treasuryConfig()` is
  valid, treasury USDC ≥ 100 × remaining eligible, treasury XLM ≥ floor, the lock row exists, `WALLET_ENC_KEY` decodes
  to 32 bytes.
- Order `(created_at, user_id)` with keyset paging. It stops at the first error, `pending` / unknown result, `busy`
  lease or `treasury_unfunded`, and prints the cursor for `--after`.
- **[C6] Environment and clock preflight.**
  - `--project <ref>` is required and must equal the Supabase project ref of the env file. The script prints only a
    short hash of the ref, never the URL.
  - The run aborts if the local clock differs from Horizon's latest ledger close time by more than 5 s. The lease in
    `referralPayouts.ts:115-129` compares `lease_until` with the caller's own `Date.now()`.
  - `--apply` also needs `--treasury-production-only`. The operator passes it after checking in Vercel that the
    treasury and `USDC_GRANT_*` variables exist for Production only. The lock row only serializes callers that share
    one database (runbook §3.0).
- Output masks keys (`GABC…WXYZ`) and never prints secrets or the Supabase URL. Serial under the shared lease it takes
  about 5–7 s per wallet, about 10–12 min for 98.

**Policy change.** The codebase requires an explicit user action before a trustline (`web/lib/server/stellar.ts:390`,
`app/usdc-wallet-actions.ts:104`, `referralPayouts.ts:211`, `docs/operations/referral-testnet-rewards.md:16`,
`UsdcFaucetScreen.tsx:89`, `web/scripts/wallet-setup-flow.test.mts:201-212`). The owner decision overrides it for the
grant. The comments, the Top up copy, Terms and Privacy (`web/lib/i18n/legal.ts`: Salapi adds a Circle Testnet USDC
trustline and 100 Testnet USDC with no value; Circle can freeze USDC) and the tests change in the same PR. The manual
Enable USDC button stays.

### 1.7 Treasury funding plan (live numbers, 4 Dec 2026)

| Item | Number |
|---|---|
| Wallets today (`public.wallets`, the project `web/.env.local` points to) | 98 → **9,800 USDC** backfill |
| Treasury | `REFERRAL_REWARD_TREASURY_PUBLIC` / `_SECRET` are not set locally and `referral_reward_payouts` has 0 rows. The Vercel value and balance are **unknown, treated as 0** (owner Q4). |
| SDEX XLM → USDC (Horizon `/paths/strict-receive`, direct AMM hop, 30 bp) | 100 USDC ← 40.8429 XLM; 9,800 ← **4,002.92 XLM**; 10,000 ← 4,084.62 XLM; about **0.4085 XLM per USDC** |
| AMM XLM/USDC reserves | 50,456,818 XLM / 123,910,460 USDC (16,000 USDC is about 0.013 % of the USDC side) |
| Order book | 14 asks, about 70,125 USDC, best ask 9.259 XLM/USDC. Offers do not cross the AMM, so use a **path payment**, never `manageBuyOffer`. |
| strict-send | 9,000 XLM → 22,031.73 USDC |
| Circle faucet | 20 USDC per 2 h per address (app copy, unverified from this network). 9,800 USDC would be about 490 claims: not viable, and automating it is not legitimate. |
| Friendbot | 10,000 XLM per new account |

Proposed buy: **16,000 USDC**. That covers the 9,800 backfill, 50 new signups (5,000) and 60 referral rewards at 20
(1,200). Cost is about 6,536 XLM at today's rate; use `send-max` 6,900 XLM. Leave at least the floor plus the
sponsored reserves (98 × 0.5 = 49 XLM). If the treasury holds less than about 7,100 XLM, merge one fresh Friendbot
account into it (+10,000 XLM). Each further 100 signups need 10,000 USDC, about 4,085 XLM. The owner or an operator runs
the funding (runbook §3.6), never an agent, and it needs the owner's explicit OK. Testnet resets wipe the balances.

### 1.8 Organizer identity, history and rating (the relayed user request)

- **Face photo for an individual.** The account's own photo (custom upload, else Google photo, else initials) is always
  visible to others. This is the owner decision of 4 Dec 2026, with no consent toggle. It is served by the in-progress
  branch `feat/organizer-public-photo` (worktree `salapi-r2/org-photo`) as `/api/public/account-photo/<wallet|@username>?v=<digest>`,
  a re-encoded 256 px JPEG with no path, signed URL, email or user id exposed. PR-17 builds on it. Nothing is generated:
  no AI faces for real accounts.
- **Logo for an organization.** The v4.2 prototype already has the pieces: `PublicProfileCard`'s `logo` ("an
  organization's logo in place of a face: shown whole, never cropped to a circle") and the KYC choice Individual /
  NGO ("Verify as an organization").
  - **[C13]** The live choice is in `web/components/screens/KycTierScreen.tsx:219-224,314`, stored as
    `sumsub_applicants.applicant_type = 'company'`. `PrototypeKycScreen.tsx`, cited before, is the
    `/you/verify/preview` demo, which sends nothing (`:72,90`).
  - **[C13]** Requesting an access token already creates a row with status `not_started`
    (`api/verification/sumsub/access-token/route.ts:26`, `sumsub.ts:211`), and one account may have both kinds
    (primary key `(owner_id, wallet_address, applicant_type)`).
  - **[C13]** Kind = `organization` only when the wallet's `company` row has a status other than `not_started` and is
    newer than any `individual` row with a status other than `not_started`. Otherwise the kind is `individual`. The
    type is a self-declaration; the Sandbox status is never shown as verification.
  - The organization's uploaded account photo is the logo. It is shown whole in a rounded square (`og-logo`).
  - **[C12]** Contain at serve time alone is not enough. The shared pipeline on the photo branch stores
    `resize(512, 512, { fit: "cover" })` as a JPEG, and the public copy crops again at 256
    (`web/lib/server/accountPhotoImage.ts`). JPEG has no alpha, so a transparent logo turns black.
    - Every upload is flattened onto white before encoding: `.flatten({ background: "#ffffff" })`.
    - For an organization account (kind decided at upload with the rule above), the upload and the public copy use
      `fit: "contain"` on white. The editor shows the whole logo with no circle crop.
    - The existing `user_metadata` keys are kept; no new key is needed.
  - No new table (owner Q8).
- **History.** `readProfile` reads v1, the v2 XLM archive and v3 USDC (section 1.3). Unlisted causes stay excluded, as
  today. Archive causes carry an "Earlier · Testnet XLM" chip.
- **Rating.** The sum of on-chain `ratings_count/ratings_sum` across every deployment, with the existing partial-profile
  rule. Ratings exist only where real donors rated a released stage. None are generated (lead rule in
  `_brief/QUEUE.md`).
- **Total raised.** Per asset: "$X raised" (exact USDC) plus "≈ $Y earlier in Testnet XLM", valued per donation date.
  The rule in §1.4 [C22] applies: when any donation lacks a price at its time, the archive part is shown in XLM only.
- **Seed organizers.** The 12 re-seeded causes are new Funding causes. Their XLM copies get unlisted, so those
  organizers will show the USDC causes and "No ratings yet" until real donors rate a released stage (owner Q8).
- **[C14] Seed organizers' photos.** Before G4, each of the 5 seed organizers adds either a real photo of
  themself (individual) or their organization's real logo.
  - They upload it in the app. Or they send it to an operator, who runs `web/scripts/set-organizer-avatar.mts` (photo
    branch) with that person's consent.
  - Never use a Gemini or other generated image. That script's example names `@primelendrow`, a seed organizer, so the
    runbook states this rule explicitly.
  - With no real photo the organizer keeps initials.
  - Which seed organizers are organizations is the owner's call (Q8). It is set only through the live KYC choice,
    never by a database write.
- **[C11] Rating on cards.** Catalog and Home cards show the organizer's rating computed by the server across every
  deployment. Today a card sums only the rows loaded on the page, so archive ratings would drop off Home.
- **[C15] API shape and merge order.** The photo branch already adds `photoUrl` to `PublicCauseOrganizer` and
  `readOrganizer`, and it edits `CauseV1CausesScreen.tsx`, `home-campaigns.ts`, `causeV2Ticker.ts`, `causeV2Activity.ts`
  and `cause-v2-recent-donations.ts`.
  - PR-17 adds only `photoKind: "individual" | "organization"` beside `photoUrl`, with no separate `photo` object.
  - The photo branch is merged before PR-04 starts, so the registry refactor rebases on it.

---

## 2. Ordered PRs

Every PR is independently mergeable, one topic, behaviour-preserving while `SALAPI_USDC_ROLLOUT` is unset (`off`) and
`USDC_GRANT_MODE` is unset (`off`). Migrations use additive DDL only and are applied to Production before the code that
uses them is deployed. Ariq is asked before each Production schema change (`CLAUDE.md` §0, §3.8). Every PR adds its
tests to a CI step; a new `test:usdc` suite is added to `web/package.json` and `.github/workflows/ci.yml` in PR-03.

### PR-01 `chore/usdc-deploy-tooling`
- **Scope:** deploy and verify tooling plus doc fixes. No app import.
- **Files:**
  - `scripts/deploy-disaster-v4-usdc-testnet.sh` and `scripts/deploy-cause-campaign-v2-usdc-testnet.sh`, modelled on
    `scripts/deploy-disaster-d3-testnet.sh` and `scripts/deploy-cause-campaign-v1-testnet.sh`. They use `--wasm-hash`,
    validate StrKeys and distinct signers, fail unless the fee receiver has an authorized USDC trustline, read the
    vault `config().token` before deploying the cause, and never edit app config.
  - `web/scripts/verify-usdc-deployments.mts`: read-only. Checks `version`, `token`/`config`/`status`, cause instance
    storage `Vault`/`Salapi`/`Attestor`/`NextId` via `getLedgerEntries` (the method in `_work/usdc/live-checks.mjs`),
    issuer flags, fee receiver trustline and code TTLs. Uses Horizon for the latest ledger, because
    `rpc.getLatestLedger()` fails on SDK 15.1.
  - `docs/operations/deployments.md` (USDC section template).
  - `docs/operations/cause-campaign-v2-attestation.md`: fix the 63-character hash to
    `3bc0147799c3172c5d72d26ffd20124dba229dabea7e01247b844365bc8047e7` and add upload tx
    `da47667677c200218b54dabd49bf9a2ffbfad2e81bf1e1fe09aa39f765b06f33`.
  - `CLAUDE.md:178` and `web/.env.example`: remove `CAUSE_CAMPAIGN_V2_CONTRACT_ID` (no code reads it); name
    `SALAPI_USDC_ROLLOUT`, `SALAPI_USDC_ROLLOUT_OWNERS`, `USDC_GRANT_*`.
- **Migrations:** none.
- **Tests:** `web/scripts/usdc-deploy-args.test.mts` (argument validation, offline). `bash -n` on both scripts.
- **Dark:** scripts only.

### PR-02 `feat/usdc-schema`
- **Migrations (additive):**
  - `web/supabase/migrations/20261204120000_cause_ids_v3.sql`: re-declares `saved_causes_cause_id_check` and
    `cause_reports_cause_id_check` with `'^(v[23]-)?[1-9][0-9]{0,19}$'` and
    `regexp_replace(cause_id, '^v[23]-', '')::numeric <= 18446744073709551615`. Also
    `create or replace function public.submit_cause_report(...)`, the body copied from
    `20261202120000_cause_report_v2_ids.sql` with only the two `^(v2-)?` / `^v2-` patterns widened. Every stored value
    stays valid.
  - `web/supabase/migrations/20261204120100_usdc_grants.sql`:
    ```sql
    create table if not exists public.usdc_grants (
      user_id uuid not null,   -- no FK (PR-02 review): an auth user delete must not cascade away a paid row
      network_epoch smallint not null check (network_epoch between 1 and 100),   -- [C7], no default: inserts pass it
      wallet_public_key text not null check (wallet_public_key ~ '^G[A-Z2-7]{55}$'),
      network text not null default 'testnet' check (network = 'testnet'),
      asset_issuer text not null default 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
        check (asset_issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
      amount_units text not null default '1000000000' check (amount_units = '1000000000'),      -- 100 USDC
      origin text not null check (origin in ('signup','sweep','backfill','manual')),
      status text not null default 'pending' check (status in ('pending','preparing','submitted','paid','failed','skipped')),
      skip_reason text check (skip_reason is null or skip_reason in
        ('trustline_unauthorized','line_full','ineligible_user','wallet_invalid')),
      with_trustline boolean,
      attempt smallint not null default 0 check (attempt between 0 and 10),
      treasury_public_key text check (treasury_public_key is null or treasury_public_key ~ '^G[A-Z2-7]{55}$'),
      transaction_hash text unique check (transaction_hash is null or transaction_hash ~ '^[a-f0-9]{64}$'),
      transaction_xdr text check (transaction_xdr is null or octet_length(transaction_xdr) between 1 and 8192),
      previous_hashes text[] not null default '{}' check (cardinality(previous_hashes) <= 10),
      lease_token uuid, lease_until timestamptz,
      submitted_at timestamptz,                                    -- [C5] daily cap counts this
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      constraint usdc_grants_pkey primary key (user_id, network_epoch),                           -- [C7]
      constraint usdc_grants_wallet_epoch unique (wallet_public_key, network_epoch),             -- [C7]
      constraint usdc_grants_lease check ((lease_token is null) = (lease_until is null)),
      constraint usdc_grants_tx_state check (
        (status in ('pending','preparing','skipped') and transaction_hash is null and transaction_xdr is null and treasury_public_key is null)
        or (status in ('submitted','paid','failed') and transaction_hash is not null and transaction_xdr is not null and treasury_public_key is not null)),
      constraint usdc_grants_skip check ((status = 'skipped') = (skip_reason is not null)),
      constraint usdc_grants_hashes_per_attempt check (cardinality(previous_hashes) <= attempt),   -- every hash costs an attempt
      constraint usdc_grants_submitted_at check (status not in ('submitted','paid','failed') or submitted_at is not null)
    );
    create index if not exists usdc_grants_open_idx on public.usdc_grants (status, updated_at)
      where status in ('pending','preparing','submitted');
    alter table public.usdc_grants enable row level security;
    revoke all on public.usdc_grants from public, anon, authenticated, service_role;
    grant select, insert, update on public.usdc_grants to service_role;
    create policy "usdc_grants_no_client_access" on public.usdc_grants as restrictive
      for all to anon, authenticated using (false) with check (false);
    ```
    No new lock table: grants reuse `referral_reward_treasury_lock`, which already grants service_role select/update.
    **[C7]** `network_epoch` is part of the key now. Adding it after rows exist would change the primary key, which is
    not additive. With it, a re-grant after a Testnet reset is a new row with `network_epoch = 2`, and the paid
    epoch-1 row stays as the audit trail.
  - `web/supabase/migrations/20261204120200_market_price_history.sql`: `market_price_history (asset text check (asset = 'XLM'),
    bucket_start timestamptz check (date_trunc('hour', bucket_start) = bucket_start), usd numeric(20,10) check (usd > 0),
    source text default 'coingecko' check (source = 'coingecko'), fetched_at timestamptz default now(),
    primary key (asset, bucket_start))`, with RLS on and service_role select/insert/update only.
  - `web/supabase/migrations/20261204120300_cause_v2_ops_donate_idx.sql` (optional, performance):
    `create index if not exists … on public.cause_campaign_v2_operations (contract_id, campaign_id, confirmed_at desc)
    where action = 'donate' and status = 'confirmed'`.
- **Tests:** `web/scripts/usdc-migrations.test.mts`, in the style of `cause-v2-activity.test.mts:99`. It checks the
  migrations are additive only (no `delete`/`update`/`drop table`), RLS and grants are present, old ids still match,
  and `v3-1` now matches.
- **Dark:** nothing writes the new tables, and the widened checks accept every existing row.

### PR-03 `feat/usdc-money-core`
- **Scope:** pure money modules, the additive balance read, copy, and CI guards.
- **Files:**
  - `web/lib/usdc-money.ts` (conversions and formatters, §1.4) and `web/lib/usdc-spend-check.ts` (§1.5).
  - `web/lib/server/stellar.ts`: `CONTRACTS.tokenUsdcSac`.
  - `web/lib/server/accountSpending.ts`: `readAccountBalances`, plus a `usdc` field on `/api/account/spending`
    (`web/app/api/account/spending/route.ts`). The route still rejects query strings.
  - `web/lib/ui/useSpendingBalance.tsx`: parse the optional `usdc` field.
  - `web/lib/spend-check.ts`: `stellarBalanceFailure(text, { sac: "direct" })` learns `#11` and `#13`.
  - `web/lib/server/usdcWallet.ts`: `testnetUsdcBalance` gains `limitUnits`.
  - `web/lib/ui/shortfall-line.ts`: USDC variant (limit in `$`, fee in XLM).
  - `web/lib/i18n/insufficient-balance.ts`, 4 locales:
    - "That is more than your USDC balance of {balance}."
    - "You need up to {fee} XLM for the Stellar network fee, and your wallet has {xlm} XLM available. Add XLM to continue."
    - "Enable USDC for this wallet first."
    - "Circle has not authorized this wallet's USDC."
    - "@{user} can't receive USDC yet."
    - "Your USDC balance could not be confirmed. Nothing was prepared."
  - `web/scripts/check-money-path.mjs`: inventory adds `lib/usdc-money.ts`, `lib/usdc-spend-check.ts`, `lib/usdc.ts`.
    **[C31]** PR-13 and PR-14 also add their money modules, `lib/server/marketPriceHistory.ts` and
    `lib/server/usdcGrants.ts`, to the inventory.
  - `web/package.json` and `ci.yml`: `test:usdc`.
- **Tests:**
  - `web/scripts/usdc-money.test.mts` (exact cents↔units, `< $0.01`, floor vs half-up, no float), added to `test:money`.
  - `web/scripts/usdc-spend-check.test.mts`: every reason, plus the fee independent of the amount.
  - `spend-check.test.mts` gains `#11` / `#13` for direct calls only.
  - Bring `account-spending-support.test.mts` into CI.
- **Dark:** no screen calls the new modules. The spending route adds a field that the current validators ignore.

### PR-04 `feat/cause-deployment-registry`
- **Scope:** the registries and rollout resolver from §1.2, and moving every Cause v2 / Vault v4 reader and writer onto
  them. No behaviour change.
- **Files:**
  - New: `web/lib/server/causeDeployments.ts`, `web/lib/server/vaultDeployments.ts`, `web/lib/server/usdcRollout.ts`.
  - **[C15] Precondition:** `feat/organizer-public-photo` is merged first. It edits `causeOrganizer.ts`,
    `CauseV1CausesScreen.tsx`, `home-campaigns.ts`, `causeV2Ticker.ts` and `causeV2Activity.ts`.
  - New in `web/lib/server/memoize-success.ts`: `memoizeSuccessByKey` and its tests **[C20]**.
  - Refactored: `web/lib/server/causeCampaignV2.ts` (`verifiedCauseDeployment(d)`, one `memoizeSuccessByKey` keyed by
    contract id; the `section-loading.test.mts:62-69` assertion is updated to match **[C20]**), `causeV1Drafts.ts`
    (`tableFor`, `draftContractId`, catalog metadata), `causeOrganizer.ts` (all pinned deployments, per-deployment
    token, failures isolated per deployment and marked `partial` **[C11]**), `causeV2Ticker.ts`, `causeV2Activity.ts`,
    `landingStats.ts`, `walletActivityContext.ts`, `disasterV4Pool.ts`, `web/app/cause-v2-actions.ts`,
    `cause-v2-edit-actions.ts`, `cause-v2-updates-actions.ts`, `disaster-v4-actions.ts`, `ngo-actions.ts`,
    `inbox-actions.ts`.
  - `readCauseV2Campaign(deployment, id)` takes the deployment explicitly. Confirm, check and pending-operation actions
    resolve the deployment from the intent payload or the operation row, with role rules re-checked at confirm
    **[C1]**. Every vault action takes `vaultKey` **[C3]**.
  - The v3 and `usdc-v4` entries exist with `contractId: null`.
- **Migrations:** none.
- **Tests:**
  - `web/scripts/cause-deployments.test.mts`: lookup, roles per phase, fail-closed on a token mismatch, no env contract
    id, preview with empty owners on production resolves to `off`.
  - **[C31]** `web/scripts/usdc-boundaries.test.mts`:
    - no file under `app/api/public/**` imports `usdcForUser` [C8];
    - each confirm uses `causeDeploymentByContract(payload.contractId)` and refuses an unpinned contract [C1];
    - check-operation finds a v2 hash while v3 is current [C1];
    - a vault action without a `vaultKey` is refused [C3].
  - Update `cause-v2-boundary.test.mts:120-126` (still no env id; the flag only selects among pinned ids).
  - Stub updates in the tests listed in `tests.md §2.12` that load the changed modules.
  - Bring `cause-organizer-lookup.test.mts` and `organizer-trust-summary.test.mts` into CI.
- **Dark:** only v1/v2 and `legacy-v4` resolve. Outputs are identical to today, and the existing suites prove it.
- **Moved out of PR-04 (#203 review):**
  - The organizer **[C11]** items go to PR-17: per-deployment failure isolation, and `partial` counted after unlisted
    rows are removed. Isolating failures while only v1/v2 are read would change what users see while `off` (a
    partial profile with no Retry, cached at the edge). PR-04 reads every pinned deployment with its own token check
    and keeps today's all-or-nothing result.
  - The publish confirm and reconcile (`causeV2ConfirmPublish`, `causeV1ReconcilePublish`) still bind to
    `causeCampaignV2Id()` until PR-08. `usdc-boundaries.test.mts` lists both in `DEFERRED_TO_PR08`, and PR-08 removes
    those entries.

### PR-05 `feat/cause-v3-routes`
- **Scope:** the `v3-` prefix and the v3 API namespace.
- **Files:**
  - `web/lib/cause-deployment.ts` (parser; a bare id returns `{ bare }` and each caller keeps its legacy meaning
    **[C18]**) and every builder and parser in §1.2.
  - **[C2]** Every Cause v2/v3 server action takes the full route id; for one release a bare id is accepted as v2.
    Client storage keys and the stored donation preview carry the route id and `contractId`. The route `cache` is
    keyed by the full id.
  - `web/app/api/public/cause-campaign-v3/**` wrappers. Each catalog page carries `role` and `listed` from the phase,
    and the client loaders fetch v1, v2 and v3 **[C8]**.
  - Per-namespace expected URIs. `causeV2DraftIdFromMetadataUri` returns `{ namespace, draftId }`.
  - Inbox `{ deployment, id }` pairs.
  - `DisasterControls.tsx:566` "Cause #N" (4 locales).
  - `web/lib/server/e2eHarness.ts`: a `v3-90001` harness cause.
    - **[C21]** It resolves before the registry pin check, as `v2-90001` does today (`app/cause/[id]/page.tsx:20`), so it
      works while v3 is unpinned.
    - A harness-only `salapi_e2e_phase=default` cookie is honoured only when `causeV2HarnessEnabled()`. It lets specs
      drive archive closure and v3 listing, since the CI E2E server sets no rollout variable (`ci.yml:203`).
- **Migrations:** needs PR-02's `20261204120000` applied (saved/report ids).
- **Tests:** `cause-v2-boundary`, `saved-causes`, `cause-reports`, `home-campaigns`, `cause-v2-recent-donations`
  (ticker ids name the deployment), `cause-v2-disaster-feed`, `notifications-screen`. Also:
  - a bare id is refused once the grace release is over, and a v2-5 review never restores on v3-5 [C2];
  - a bare `/cause/<n>` still redirects to D4 [C18];
  - an E2E for `default` with the phase cookie: v2 donate refused, v3 listed first [C21].
- **Dark:** with v3 unpinned, `v3-N` routes call `notFound()` and the v3 APIs answer 404. The exception is the
  harness id on development and CI servers **[C21]**.

> **On-chain deploy (runbook §3) happens here**, after G0 answers. It can run in parallel with PR-01..05.

### PR-06 `chore/pin-usdc-deployments`
- **Scope:** pin `CONTRACTS.causeCampaignV3Usdc`, `CONTRACTS.disasterV4Usdc` and the registry entries (`vaultKey` /
  attestor / waiver default). Record evidence in `docs/operations/deployments.md`: ids, deploy tx, WASM hash,
  constructor args, ledger and verify output.
- **Tests:** a pin test in the style of `disaster-v4-contract.test.mts`, plus a registry pairing test
  (`v3.vaultKey === "usdc-v4"`, `usdc-v4.tokenSac === tokenUsdcSac`).
- **Dark:** with `SALAPI_USDC_ROLLOUT` unset, v3 is addressable by link but listed nowhere, no write path selects it,
  and no USDC cause exists yet.

### PR-07 `feat/asset-aware-display`
- **Scope:** format every amount from the row's `asset`.
- **Files:**
  - `web/lib/ui/cause-amounts.ts`: `asset` added; USDC is exact, no "≈", `raisedEstimate: false`, never an XLM fallback.
  - `web/lib/vault-activity-amounts.ts`.
  - `web/components/screens/ActivityScreen.tsx`, `ActivityReceiptSheet.tsx`, `TransferActivityDetail.tsx:116-158`:
    `receipt.asset.code`, no hard-coded " XLM".
  - `NotificationsScreen.tsx`.
  - `web/lib/wallet-activity.ts`: `causeDonationSplit` and the USDC row primary `$`.
  - `CausePeek.tsx:182`, `create/live/[id]/page.tsx:27`.
  - Landing `raisedByAsset` and `landing.js`; organizer Total raised per asset.
  - Posters `web/lib/cause-gift-poster.ts`, `vault-gift-poster.ts`, `donation-gift-poster.ts`.
  - **[C16]** The transfer poster from #191: `web/lib/transfer-share.ts`, `web/lib/transfer-poster.ts`, and the
    `TransferShareSheet` callers in `SendScreen.tsx` (`posterAmount`), `WalletSuccessScreen.tsx` and
    `TransferActivityDetail.tsx:240`. A USDC amount is `formatUsdcList`, never "10 USDC". Test: `transfer-share.test.mts`.
  - i18n keys in `wallet-activity.ts`, `home-entry.ts:85-86`, `cause-v42.ts:284` (4 locales).
- **Tests:** `saved-causes`, `format-stroops-display`, `home-donation-ticker`, `vault-activity-amounts`,
  `wallet-activity-context` (USDC donation / contribution / payout / refund), `activity-receipt-page`,
  `wallet-activity-ui`, `landing-stats`, `landing-parity`. E2E `cause-v1-catalog`, `home-live-ticker`,
  `cause-organizer-profile` (per-asset total).
- **Dark:** no USDC cause or vault rows exist while `off`. One visible change: existing USDC Activity rows (Withdraw,
  faucet) move from "+N USDC" to "$N.NN", which matches the owner rule. It is called out in the PR.

### PR-08 `feat/usdc-cause-create`
- **Scope:** creating and editing causes on the current deployment.
- **Files:**
  - `causeV1PreparePublish` (`web/app/cause-v1-actions.ts:185-268`, `:96-105`, `:1309-1311`) takes the deployment:
    - `token: deployment.tokenSac`, replacing the hardcodes at `:101`, `:199`, `:254`.
    - For USDC, stage amount = `usdCentsToUsdcUnits(stage.amountCents)`, no quote, and metadata
      `goal: { asset: "USDC", units, usdCents }`.
    - The URIs use `deployment.apiNamespace`, and the launch summary copy has no "XLM stroops / XLM/USD quote"
      (4 locales).
  - `projectCauseV2CatalogCause` (`causeCampaignV2.ts:98-141`) accepts the USDC goal shape.
  - Edit goal for v3 (`web/app/cause-v2-edit-actions.ts:252-289`): exact, with no quote copy.
  - `causeV2TestnetKycWaiverEnabled(deployment)`.
  - `/create` uses `currentCauseDeployment(userId)`.
  - Archive closure: v2 create, edit goal and edit cause refused when v2 is archive for that user, following the v1
    precedent (`web/app/create/page.tsx`).
  - Unpublished XLM drafts are never deleted. On resume after the switch, the draft is copied to a new v3 draft row and
    the old row stays. **[C23]** Only `draft` and `media_uploaded` rows are copied. A `prepared` or `submitted` row is
    reconciled on its own contract first (its publish confirm uses the payload's contract, §1.2 [C1]), so a publish
    in flight is never duplicated on v3.
  - **[C1]** A v2 create or edit-goal intent prepared before the flip is refused at confirm if v2 is archive for that
    user by then.
  - Manage shows "Your payout wallet can't receive USDC yet" with Enable USDC when the creator or beneficiary has no
    authorized trustline. It is a warning, not a block at create.
- **Tests:** `cause-v2-boundary` (no quote read for a USDC goal; exact on-chain goal), `cause-v1-catalog`,
  `cause-v1-manage`, `create-cause` flows.
- **Dark:** the v3 path is taken only when `usdcForUser(userId)`, which is false while `off`.

### PR-09 `feat/usdc-donate`
- **Scope:** donate, plus the trustline pre-checks for release and refund.
- **Files:**
  - `causeV2PrepareDonation` / `causeV2ConfirmDonation` / `causeV2CheckOperation` (`web/app/cause-v2-actions.ts:428-542,736-750`)
    for USDC deployments:
    - Exact units and `usdcSpendCheck`.
    - Token check at prepare **and** confirm against `deployment.tokenSac`, replacing `:497`. At confirm the
      deployment is `causeDeploymentByContract(payload.contractId)`, never "current" or the route **[C1]**.
    - `causeV2CheckOperation` and `causeV2ReadPendingOperation` look up the row across the pinned cause contracts, so
      `/donate/v2-N/success?tx=` still resolves after the flip **[C1]**.
    - The action takes the full route id, and the donation preview key carries it **[C2]**.
    - Payload `asset`, no quote fields. Receipt without `quoteUsdPerXlm`.
    - The failure re-read covers both assets.
  - Donating to an archive deployment is refused with "This cause is archived (Testnet XLM). New gifts go to current
    causes." `/donate/v2-N` renders that banner.
  - Release (`:544-711`) pre-checks the beneficiary, the creator (when organizer fee > 0) and the Salapi receiver
    (cached 10 min) for authorized trustlines. Refund pre-checks the donor. Each failure has typed copy, so no
    transaction traps.
  - `CauseV2DonationRoute.tsx` / `CauseV2DonationScreen.tsx`:
    - No price gate for USDC. Balance = exact USDC; presets against USDC available.
    - Separate XLM fee hint. Review "You send {usdc} USDC … Network fee up to {fee} XLM".
    - Copy at `cause-v42.ts:118,156` (4 locales).
- **Tests:** `cause-v2-donate` (two balances; nested `#13` never mapped to cause copy; archive refusal; a v2 intent
  confirmed while v3 is current — refund OK, donate refused [C1]; a v2-5 preview rejected on v3-5 [C2]),
  `cause-v2-activity` (receipt `asset`). New E2E `e2e/cause-v3-donate.spec.ts` on the harness v3 cause. The harness
  cookie is extended to `usdc=<units>;native=<stroops>:<reserve>;trust=1` and `salapi_e2e_usdc=1`; the harness is
  non-production only.
- **Dark:** only v3 causes take the USDC path. While `off` none exists and none is listed. **[C10]** After a rollback,
  existing v3 causes stay donatable by direct link (donate follows the cause, §1.2).

### PR-10 `feat/usdc-vault`
- **Scope:** the USDC vault becomes current, and CB76 becomes the archive.
- **Files:**
  - `web/app/disaster-v4-actions.ts` contribute:
    - Exact units, a USDC max = `MAX_CONTRIBUTION_CENTS × 100_000n`, `usdcSpendCheck`.
    - Simulation failures no longer go through `disasterError`. Peso fields dropped for USDC.
  - `disasterV4State` / `disasterV4Events` read the vault registry.
  - **[C3]** Every vault action takes `vaultKey: "usdc-v4" | "legacy-v4"`:
    - state, proposals, partner assignment, events, contribute, contribution receipt, propose, control, approve,
      execute and accept partner;
    - the key is resolved by `vaultDeployments.ts`, and guardian membership is checked against that vault's `cfg.signers`.
  - **[C9]** `disasterV4Contribute({ amountUsd, vaultKey })` refuses with "The Disaster Vault changed. Review again."
    when `vaultKey` is not the user's current vault, because contribute signs in the same call and has no review step.
  - **[C3]** `ngoVaultPayouts` (`web/app/ngo-actions.ts`) reads both vaults and tags each payout with `asset`.
  - **[C3]** `/vault/success/[id]` matches the receipt's contract against every pinned vault, and shows that vault's
    asset and pool.
  - **[C19]** `/vault` features only v3 disaster causes; `/vault/legacy-v4` features v2 disaster causes.
  - **[C30]** Guardian controls accept an explicit `?vault=usdc-v4`, so guardians can unpause the USDC vault without
    joining `SALAPI_USDC_ROLLOUT_OWNERS`.
  - New `web/app/vault/legacy-v4/page.tsx`, copied from `web/app/vault/legacy-d3/page.tsx`: pool, proposals, events,
    NGO settlement and guardian actions on CB76, all passing `vaultKey: "legacy-v4"`.
  - `TransparencyScreen.tsx`, `DisasterControls.tsx`, `VaultParts.tsx`, `VaultContributionReceiptScreen.tsx`:
    asset-aware, no quote gate or banner for USDC.
  - Guardian propose and execute pre-check both partner trustlines ("This partner wallet can't receive USDC yet").
    **[C19]** `AssignPartners` on the USDC vault runs the same pre-check. The partner's acceptance screen and
    `/ngo/<wallet>` show "Enable USDC" when the accepting partner has no authorized trustline
    (`disaster-v4-actions.ts:245-250,267-279` check none today).
  - `/api/public/disaster-vault` and the Home tile (`web/lib/home-vault.ts`) return `asset`.
  - `web/lib/i18n/disaster-vault.ts` keys (4 locales). PROOF evidence rows stay XLM.
- **Tests:** `disaster-v4-activity` (USDC run with topic `USDC:GBBD47…`), `disaster-ui` (two-balance contribute; no
  guardian copy for SAC codes), `disaster-v4-contract` (both pins), E2E `disaster.spec.ts` with a USDC case plus an XLM
  legacy case. Also:
  - a legacy-v4 approve while usdc-v4 is current [C3];
  - NGO payouts from both vaults [C3];
  - an XLM receipt link after the flip [C3];
  - contribute with a stale `vaultKey` is refused [C9].
- **Dark:** the current vault is `usdc-v4` only when `usdcForUser`. While `off`, `/vault` is CB76 exactly as today.
  CI keeps `DISASTER_V4_CONTRACT=not-a-contract`.

### PR-11 `feat/usdc-send`
- **Scope:** username Send moves USDC.
- **Files:**
  - `prepareUsernameSend` / `confirmUsernameSend` (`web/app/actions.ts:252-358`):
    - When `usdcForUser(ownerId)`, a USDC SAC `transfer` (same args) through `prepareContractCallAs`. It keeps the
      Soroban review path and the existing `username_send` intent action, with `asset: "USDC"` bound into the payload
      digest and `amountUnits`.
    - The client sends USD text, and the server converts exactly with a USDC max.
    - **[C9]** The amount parameter is tagged: `prepareUsernameSend(name, { asset: "USDC", usd } | { asset: "XLM",
      stroops }, expectedAddress)`. If the tag differs from the user's current Send asset, the server answers
      "Send now uses USDC. Review again." and prepares nothing. Today the parameter is untagged stroops
      (`actions.ts:274-280`). Without the tag, a page rendered before an env change could send "153846154" to a server
      that reads USD text, or, after a rollback, send "10" (USD) to a server that reads 10 stroops.
    - A Horizon pre-check of the recipient trustline before simulating ("@user can't receive USDC yet").
    - Confirm's expected-call check maps `payload.asset` (`"XLM"` or `"USDC"`) to the pinned SAC constant, replacing
      the hardcode at `:343`. It never takes a contract id from the payload **[C9]**.
    - A recipient whose account Horizon answers with 404 gets "can't receive USDC yet" **[C26]**.
    - `stellarBalanceFailure(…, { sac: "direct" })`.
    - Payloads without `asset` stay XLM.
  - `web/components/screens/SendScreen.tsx`:
    - Exact units, minimum 10,000,000.
    - Quote gating and the recovery UI removed for USDC.
    - Receipt "Amount · $X (USDC)" with the fee in XLM.
  - `AvailableWalletBalance.tsx` gets a `usdc` mode; the XLM-only callers keep the default.
  - `revamp-money.ts` and `dictionaries.ts:326,1325,2312,3300` keys (4 locales).
- **Tests:** `server-action-safety` (USDC payload asset; recipient without trustline answered before signing; confirm
  token from payload), `send-preview-receipt`, `revamp-money-localization`, E2E `send-recipient.spec.ts` USDC case.
- **Dark:** `off` keeps the XLM branch byte-for-byte. A pending XLM intent confirms as XLM even after the flip, because
  the asset comes from its payload.

### PR-12 `feat/usdc-home-balance`
- **Scope:** Home and wallet show USDC first.
- **Files:**
  - `walletState` (`web/app/actions.ts:77-88`) and `homeWalletOverview` (`web/app/home-read-actions.ts:9-15`) add
    `usdcUnits` and `xlmAvailableStroops`.
  - `PrototypeHomeScreen.tsx:215-220,297-299`: USDC exact `$`; PHP/IDR/VND via `formatUsdcLocal` (≈); a "Network fee
    balance" line with a warning below 1 XLM.
  - `Wallet.tsx`, Receive, Settings.
  - Top up · USDC (`UsdcFaucetScreen.tsx`, `PrototypeTopUpScreen.tsx:73-74`) shows grant status and keeps the faucet link.
  - **[C10]** The USDC line shows whenever `usdcUnits > 0`, in every phase, so a rollback never hides USDC a user holds.
  - **[C25]** Guests (demo signer, `userWallet.ts:132-147`) see "Sign in to get 100 Testnet USDC", never a demo-wallet
    USDC balance. The demo key never gets a trustline or a grant.
  - `home-entry.ts:78` and related keys (4 locales).
- **Tests:** `prototype-home-live`, `wallet-readiness` (has-trustline readiness), E2E `market-prices`.
- **Dark:** gated per user by `usdcForUser`. While `off`, Home is unchanged.

### PR-13 `feat/activity-historic-usd`
- **Scope:** XLM rows valued at transaction time (§1.4).
- **Files:**
  - `web/lib/server/marketPriceHistory.ts` (lazy fill, batched read).
  - `web/app/api/cron/market-price-history/route.ts` plus `.github/workflows/market-price-history.yml` (daily, `CRON_SECRET`).
  - `walletActivity.ts` attaches `usdAtTime`. Receipt line "Value on {date} · CoinGecko".
  - **[C16]** The historic XLM transfer poster uses `usdAtTime`, or XLM only, never today's quote.
  - **[C29]** Fill windows of 90 days or less. The lazy fill runs in `after()`.
  - `ActivityScreen.tsx:410-412` "value at the time" copy (4 locales).
- **Migrations:** needs `20261204120200`.
- **Tests:** `web/scripts/market-price-history.test.mts` (hour bucketing, receipt quote first, never today's price,
  bigint math), `wallet-activity-ui`.
- **Dark:** the new valuation renders only when the phase is `default`. Until then XLM rows keep today's display, and
  the table can fill in the background. It does not depend on USDC, so the owner may ask to ship it earlier.

### PR-14 `feat/usdc-grants`
- **Scope:** §1.6 for new wallets.
- **Files:**
  - `web/lib/server/usdcTreasury.ts`. `referralPayouts.ts` is refactored onto it with identical behaviour.
  - `web/lib/server/usdcGrants.ts`; `loadCustodialSigner` in `userWallet.ts`.
  - `after()` hooks in `post-login.ts` and `wallet-setup-actions.ts`.
  - `claimUsdcGrant` and `walletUsdcState.grant` in `usdc-wallet-actions.ts`.
  - `web/app/api/cron/usdc-grants/route.ts` and `.github/workflows/usdc-grants.yml`.
  - Copy: Top up, Terms/Privacy (`web/lib/i18n/legal.ts`), and the comments at `stellar.ts:390` and `referralPayouts.ts:211`.
  - Docs: `docs/operations/referral-testnet-rewards.md` becomes a shared-treasury runbook. **[C6]** It states that the
    treasury and `USDC_GRANT_*` variables exist only in Vercel Production. Preview deployments get none, because a
    second database's lock row cannot serialize the same treasury sequence.
  - **[C30]** `admin-snapshot` adds the treasury's USDC and XLM available, `num_sponsoring`, and counts of grants
    that are open, failed and paid in the last 24 h. This was the R8 mitigation, which no PR carried before.
  - **[C5][C27][C28][C29]** These changes are in `usdcGrants.ts`:
    - the rebuild guard;
    - reconcile keeps running in `off`;
    - the cap counts `submitted` + `paid`;
    - the user key signs only the validated 4-op shape;
    - the treasury checks read availability and keep a referral reserve;
    - the fee comes from `fee_stats`.
- **Migrations:** needs `20261204120100`.
- **Tests:**
  - `web/scripts/usdc-grants.test.mts`: envelope shapes (4-op sponsored and payment-only), shared lock, save before
    submit, retry on confirmed-failed or expired-missing, daily cap, treasury floor with `num_sponsoring`, skip reasons,
    and `USDC_GRANT_SINCE` excludes old wallets. Also:
    - no rebuild while RPC still finds the hash, or while the treasury sequence is below the envelope's [C5];
    - `off` still reconciles `submitted` rows [C5];
    - the cap counts `submitted` [C5];
    - the user key never signs a payment-only or mismatched envelope [C27];
    - a new row for the same user in `network_epoch` 2 [C7].
  - `referral` (into CI; behaviour unchanged).
  - `wallet-setup-flow.test.mts:201-212` updated: GET renders still have no side effects, and the grant is scheduled
    only from sign-in, POST actions and cron.
- **Dark:** `USDC_GRANT_MODE` unset means `off`. No new grant is built, and the cron route answers 204 when no
  `submitted` row exists. Existing `submitted` rows are still reconciled **[C5]**.

### PR-15 `feat/usdc-backfill-script`
- **Scope:** `web/scripts/backfill-usdc-grants.mts` (§1.6) and `docs/operations/usdc-backfill.md`.
- **Tests:** `web/scripts/usdc-backfill.test.mts`: `--apply` refused without `--owner-go` equal to today, stop rules,
  cursor output, key masking. Also `--apply` is refused without `--project` and `--treasury-production-only`, or with
  clock skew over 5 s **[C6]**. Run against a memory Supabase like `web/scripts/seed/memory-supabase.ts`.
- **Dark:** a script; dry run by default.

### PR-16 `feat/seed-usdc`
- **Scope:** re-seed the 12 Gemini causes on v3 and unlist the XLM copies. The seed tooling lives on the unmerged
  branch `feat/cause-seed-pack` (`4a06f45`, no PR). Open it as its own PR first, or include it here.
- **Files:**
  - `web/scripts/seed-cause-v2.mts`:
    - `--deployment v3` drives the app's own publish path (PR-08), so goals are exact (e.g. $1,450 →
      14,500,000,000 units, no `--quote`) and metadata goes to `cause-campaign-v3`.
    - `--unlist-xlm-copies` runs `set_unlisted(id, true)` through the app's Settings path, signed by each organizer, on
      v2-30..41: @meizasalsabila 30, 32, 34; @carlovaldez 31, 33; @imam 35, 37; @primelendrow 36, 38, 40;
      @marioraffael 39, 41. **[C10]** It runs only after 72 h stable on `default`. `--relist-xlm-copies` (same list,
      `set_unlisted(id, false)`) is the rollback, so a rollback never hides all 12 photo causes.
    - **[C14]** Preflight also prints each organizer's photo state: custom photo, Google photo or initials, and kind.
      Real photos or logos are added by the people themselves, or by an operator with
      `set-organizer-avatar.mts` from an image that person supplied with their consent. Never a generated image.
    - Preflight prints each organizer's USDC trustline state. A missing trustline blocks only a later release, not
      creating or donating.
  - `web/scripts/seed/plan.ts` / `seed-log.json`: run id `usdc-…`.
- **Tests:** `cause-seed-plan`, `cause-seed-dry-run` (v3 goals exact, v3 namespace, unlist list = the 12 XLM ids only).
- **Dark:** a script. It runs in `preview` with the 5 organizer user ids in the script's own env
  (`SALAPI_USDC_ROLLOUT=preview`, `SALAPI_USDC_ROLLOUT_OWNERS=<5 ids>`), so the v3 causes stay unlisted until the flip.

### PR-17 `feat/organizer-identity` (the relayed user request; independent track)
- **Depends on:** `feat/organizer-public-photo` merged (before PR-04, **[C15]**), and PR-04 (history and rating across
  deployments).
- **Files:**
  - `web/app/api/public/cause-organizers/[wallet]/route.ts` keeps the photo branch's `photoUrl` and adds
    `photoKind: "individual" | "organization"` **[C15]**. A wallet is an organization only under the §1.8 rule: a
    started `company` row that is newer than any started `individual` row **[C13]**.
  - `web/lib/server/accountPhotoImage.ts` and `publicAccountPhoto.ts` **[C12]**:
    - flatten onto white before JPEG, for everyone;
    - for organizations, `fit: "contain"` at upload (512) and in the public copy (256), with no cover crop.
  - Catalog rows carry the server's `organizerRating` across all deployments **[C11]**.
  - From PR-04 **[C11]**: add v3 to `organizerDeployments()` in `causeOrganizer.ts`, and in the same change make
    failures per deployment. A failed deployment marks the profile `partial` with a separate `degraded` flag, so the
    screen keeps Retry and the route sends no-store, not edge, for it. Count `partial` after unlisted rows are
    removed. v3 never joins the organizer reads without this isolation.
  - `OrganizerProfileScreen.tsx:371`: face circle vs whole logo (`og-logo`), following the prototype's
    `PublicProfileCard`. `CauseOrganizerRow.tsx:15` and catalog card avatars do the same.
  - Archive chip on earlier causes.
  - Strings (4 locales).
- **Migrations:** none.
- **Tests:** `cause-organizer-lookup` (history v1 + v2 archive + v3; rating across all; unlisted excluded; per-asset
  total), `organizer-trust-summary`, a new `organizer-identity.test.mts` (kind from applicant type; initials fallback;
  no generated image path), E2E `cause-organizer-profile.spec.ts`. Also:
  - one failing deployment marks the profile partial and does not blank it [C11];
  - `not_started` and abandoned `company` rows give `individual` [C13];
  - a wide transparent PNG is stored contained on white for an organization [C12];
  - the archive total is shown in XLM when a donation lacks a quote [C22].
- **Dark:** not behind the USDC switch. Photo visibility is already decided, so it ships when ready.

### PR-17b `feat/close-legacy-xlm-donations` **[C17]** (only if the owner answers Q10 "close")
- **Scope:** close new XLM donations at the flip, the Cause v1 way, while refund, release, proof and history stay.
  The flows are D4 `campaignDonate` (`web/app/campaign-actions.ts:404`, from `CampaignScreen.tsx:237,789`), D5
  `recurringCampaignDonate` (`recurring-campaign-actions.ts:357`) and Circles `donateCircleTestnet`
  (`circle-donation-actions.ts:13`).
- **Gate:** the server refuses only when the phase is `default`. Before that, nothing changes.
- **Tests:** a D4, a D5 and a Circles donate are each refused in `default` and allowed in `off`; refund and release
  stay allowed.

### PR-18 `docs/usdc-default` (merge right after the flip)
- **Files:**
  - `CLAUDE.md`: §0 money rule generalized to 7-decimal token units with the fee always XLM; §3.6 CI list; §4 Cause v2
    XLM closure like v1.
  - `docs/product/plan-v42.md` decision and gate rows.
  - `/docs` (`web/app/docs/page.tsx:90-97,142-270`) and Learn (`web/lib/learn-content.ts:23,43,63,83`), 4 locales.
  - `README.md`, `SECURITY.md`, `docs/operations/market-prices.md`, `deployments.md`.
  - Done 21 Dec 2026: removed the dead `web/app/withdraw-actions.ts` (it had no UI caller) and its XLM payment helpers in `web/lib/server/stellar.ts`.
  - `e2e/smoke.spec.ts`: assert that the public v3 catalog reports `asset: "USDC"`.
- **Dark:** none. This is docs for the state after the flip.

---

## 3. Deploy runbook (Testnet only; run by the team member Ariq names)

### 3.0 Environment and identities (names only; never paste a secret into chat)

| Name | Where | What |
|---|---|---|
| `STELLAR_SOURCE` | operator shell | Stellar CLI identity alias of a funded Testnet deployer. It gets no privilege. |
| `USDC_VAULT_SIGNERS` | operator shell | JSON array of the 3 guardian G addresses (owner Q1) |
| `USDC_CAUSE_SALAPI_FEE_RECEIVER` | operator shell | G address with an authorized USDC trustline (owner Q2) |
| `USDC_CAUSE_ATTESTOR_HEX` | operator shell | 64-hex ed25519 public key (owner Q3) |
| `USDC_VAULT_ID`, `USDC_CAUSE_ID` | operator shell | outputs of steps 3.2 and 3.3 |
| `SALAPI_USDC_ROLLOUT`, `SALAPI_USDC_ROLLOUT_OWNERS` | Vercel (server-only) | §1.2 |
| `USDC_GRANT_MODE`, `USDC_GRANT_SINCE`, `USDC_GRANT_DAILY_CAP`, `USDC_GRANT_TREASURY_MIN_XLM` | Vercel (server-only), Production only [C6] | §1.6 |
| `REFERRAL_REWARD_TREASURY_PUBLIC` / `_SECRET` | Vercel (server-only), **Production environment only** [C6] | shared treasury; Preview deployments must not have them |
| `USDC_GRANT_EPOCH`, `USDC_GRANT_REFERRAL_RESERVE` | Vercel (server-only), Production only | [C7], [C28] |
| `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET` (or `CAUSE_CAMPAIGN_V3_ATTESTOR_SECRET` if a new key is chosen) | Vercel (server-only) | attestor |
| `CRON_SECRET` | Vercel + GitHub Actions, already present | cron routes |

### 3.1 Preflight (read-only)

```bash
cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts --preflight \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX"
```

The preflight must confirm:
- Passphrase `Test SDF Network ; September 2015`.
- `Asset("USDC", GBBD47IF…LFLA5).contractId(TESTNET)` equals `CBIELTK6…DAMA`.
- Issuer `auth_required=false` and `auth_clawback_enabled=false` (flags are mutable, so re-check).
- Fee receiver trustline exists with `is_authorized=true`.
- Both WASM code entries live (today until ledgers 6,540,682 / 6,532,958, about 27 days, around 31 Dec 2026). If they
  are close to expiry:
  `stellar contract extend --wasm-hash <hash> --durability persistent --ledgers-to-extend 500000 --source-account "$STELLAR_SOURCE" --network testnet`.
- Attestor account `GBZOL54M…OBN5` funded (10,000 XLM today).

### 3.2 Deploy the USDC vault (first)

```bash
./scripts/deploy-disaster-v4-usdc-testnet.sh   # reads STELLAR_SOURCE and USDC_VAULT_SIGNERS
# runs, after validation:
stellar contract deploy \
  --wasm-hash 001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74 \
  --source-account "$STELLAR_SOURCE" --network testnet -- \
  --signers "$USDC_VAULT_SIGNERS" \
  --token CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA \
  --cap_bps 2000 --timelock_ledgers 20
# → USDC_VAULT_ID=C…
```

### 3.3 Deploy the USDC cause (second; vault = the new vault)

```bash
USDC_VAULT_ID=C… ./scripts/deploy-cause-campaign-v2-usdc-testnet.sh
# the script first simulates `config` on $USDC_VAULT_ID and refuses unless token == USDC SAC, then:
stellar contract deploy \
  --wasm-hash 5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851 \
  --source-account "$STELLAR_SOURCE" --network testnet -- \
  --token CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA \
  --vault "$USDC_VAULT_ID" \
  --salapi "$USDC_CAUSE_SALAPI_FEE_RECEIVER" \
  --attestor "$USDC_CAUSE_ATTESTOR_HEX"
# → USDC_CAUSE_ID=C…
```

The constructor runs atomically at deploy; there is no init call. If any read-back below fails, deploy a fresh instance
with the correct arguments and never pin the wrong one. Deploys are cheap, and nothing references an unpinned id.

### 3.4 Verify (simulation only)

```bash
S="--source-account $STELLAR_SOURCE --network testnet --send=no"
stellar contract invoke --id "$USDC_VAULT_ID" $S -- version          # 4
stellar contract invoke --id "$USDC_VAULT_ID" $S -- config           # signers = Q1, token = CBIELTK6…DAMA, cap_bps 2000, timelock_ledgers 20
stellar contract invoke --id "$USDC_VAULT_ID" $S -- status           # paused: true, balance 0
stellar contract invoke --id "$USDC_CAUSE_ID" $S -- version          # 2
stellar contract invoke --id "$USDC_CAUSE_ID" $S -- token            # CBIELTK6…DAMA
stellar contract invoke --id "$USDC_CAUSE_ID" $S -- payout_attestation_key   # = $USDC_CAUSE_ATTESTOR_HEX
stellar contract info interface --contract-id "$USDC_CAUSE_ID" --network testnet   # same spec as CABBME
cd web && node --experimental-strip-types scripts/verify-usdc-deployments.mts \
  --vault "$USDC_VAULT_ID" --cause "$USDC_CAUSE_ID" \
  --fee-receiver "$USDC_CAUSE_SALAPI_FEE_RECEIVER" --attestor "$USDC_CAUSE_ATTESTOR_HEX"
# instance storage: Vault == $USDC_VAULT_ID, Salapi == fee receiver, Attestor == hex, NextId == 1; prints PASS/FAIL per check
```

Record ids, deploy tx hashes, WASM hashes, arguments, the ledger and the verify output in
`docs/operations/deployments.md` (PR-06).

### 3.5 Unpause the USDC vault (after PR-10 is deployed and the phase is `preview`)

The guardians are real users' custodial wallets; the demo signer is refused (`web/lib/disaster.ts:78-80`).
**[C30]** Guardian A signs in and opens `/vault?vault=usdc-v4`. The explicit vault key works for guardians of that
vault in every phase, so guardians need not join `SALAPI_USDC_ROLLOUT_OWNERS`; joining it would switch their Send,
Home and gifts to USDC too. Then Guardian controls → Propose `Unpause`. Guardian B approves; Pause/Unpause need no timelock. Execute. Check with
`stellar contract invoke --id "$USDC_VAULT_ID" $S -- status`: `paused: false`.

### 3.6 Fund the shared treasury (owner's OK; owner or operator runs it)

```bash
T=<treasury CLI alias>; TG=$(stellar keys address "$T")   # must equal REFERRAL_REWARD_TREASURY_PUBLIC in Vercel
curl -s "https://horizon-testnet.stellar.org/accounts/$TG" | jq '.balances, .num_sponsoring'
# only if XLM < ~7,100: add a fresh Friendbot account and merge it in (+~10,000 XLM each)
stellar keys generate salapi-topup-1 --network testnet --fund
stellar tx new account-merge --source-account salapi-topup-1 --account "$TG" --network testnet
# trustline (skip if present)
stellar tx new change-trust --source-account "$T" --line USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 --network testnet
# re-quote right before buying
curl -s "https://horizon-testnet.stellar.org/paths/strict-receive?source_assets=native&destination_asset_type=credit_alphanum4&destination_asset_code=USDC&destination_asset_issuer=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5&destination_amount=16000" | jq '._embedded.records[0].source_amount'
# self path payment: 16,000 USDC for at most 6,900 XLM (amounts in stroops)
stellar tx new path-payment-strict-receive --source-account "$T" \
  --send-asset native --send-max 69000000000 \
  --destination "$TG" --dest-asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 \
  --dest-amount 160000000000 --network testnet
```

Then confirm `REFERRAL_REWARD_TREASURY_PUBLIC` / `_SECRET` exist in Vercel Production and derive each other. The app's
`treasuryConfig()` refuses a mismatch.

### 3.7 Switch settings (Vercel, server-only; redeploy after each change)

| Step | Settings |
|---|---|
| Preview testing | `SALAPI_USDC_ROLLOUT=preview`, `SALAPI_USDC_ROLLOUT_OWNERS=<team + 5 seed organizers>` (guardians use `?vault=usdc-v4`, [C30]), `USDC_GRANT_MODE=off` |
| Grants before the flip **[C4]** | Still `preview`. `USDC_GRANT_MODE=signup`, `USDC_GRANT_SINCE=<now, ISO UTC>`, `USDC_GRANT_DAILY_CAP=200`, `USDC_GRANT_TREASURY_MIN_XLM=50`, `USDC_GRANT_EPOCH=1`. Then the backfill (G4.5). Grants do not depend on the phase. |
| Flip | `SALAPI_USDC_ROLLOUT=default`. Only after G4.5 has passed. `CAUSE_V2_TESTNET_KYC_WAIVER` stays unset (the per-deployment default covers v3). |
| Rollback **[C10]** | `SALAPI_USDC_ROLLOUT=preview` (or `off`), redeploying the **current** build. `USDC_GRANT_MODE=off` stops new grants, and `submitted` rows keep reconciling [C5]. **Never** use Vercel Instant Rollback to a deployment older than PR-06 once any USDC cause exists: v3 would become unaddressable, and refund, release and proof would leave the app. USDC causes stay addressable and settleable. Open v3 causes stay donatable by direct link for donors with an authorized trustline (the cause decides the asset), but are not listed. If `--unlist-xlm-copies` already ran, run `--relist-xlm-copies`. Home keeps showing any USDC balance above 0. |

---

## 4. Rollout order and gates

| Gate | What happens | Pass condition |
|---|---|---|
| **G0 · Owner answers** | Q1–Q4 answered (guardians, fee receiver, attestor, treasury). Ariq OK for the Production schema in PR-02. | Written answers in the plan doc |
| **G1 · Deploy** | PR-01 merged → runbook 3.1–3.4 → PR-06 pins | `verify-usdc-deployments.mts` all PASS; `deployments.md` evidence |
| **G2 · Wired, dark** | `feat/organizer-public-photo` merged before PR-04 [C15]; PR-02 applied; PR-03, 04, 05, 07–15 merged with `off` | Production smoke and E2E green; `/causes`, `/vault`, Send, Home, Activity identical to before (screens at 390 px). The one exception is PR-07's change of existing USDC rows from "+N USDC" to "$N.NN" [C30]. No `usdc_grants` rows |
| **G3 · Preview acceptance** | Treasury funded (3.6). `preview` with the allowlist. Vault unpaused (3.5). The team runs on Testnet: create v3 cause → donate → 3 donor ratings → `release_testnet`; refund after deadline; Send to a trustlined user and to a user without a trustline (typed refusal, nothing signed); vault contribute → propose → execute to two trustlined partners; a negative release with the beneficiary trustline removed (simulation must show `#13`, state unchanged, typed copy); grant for one fresh test sign-up with `USDC_GRANT_MODE=signup` and `USDC_GRANT_SINCE=now` | Every step confirmed on chain; fee always XLM; amounts exact; Activity rows labelled; no XLM user affected |
| **G4 · Seed** | Each seed organizer first adds a real photo or a real logo, or keeps initials; never a generated image [C14]. PR-16 run: dry run → `--execute` (5 organizers in preview) → 12 v3 causes; verify catalog projection via the v3 API (still unlisted publicly) | 12 v3 causes, exact goals, 36 Gemini cause photos, organizers as planned, each organizer's photo state printed and owner-checked |
| **G4.5 · Grants and backfill, still `preview` (owner go) [C4]** | Settings "Grants before the flip" (3.7) → one fresh test sign-up gets 100 USDC → `backfill-usdc-grants.mts` dry run → `--apply --owner-go <date> --project <ref> --treasury-production-only --limit 5` → check those 5 on Horizon and in the app → batches of 10–20 until done | `usdc_grants` paid + listed skips = eligible wallets; treasury above floor + referral reserve. **If the owner withholds the backfill go, stop here and do not flip.** |
| **G5 · Flip** | Settings "Flip" (3.7) → verify `/causes` (v3 first, archive section), donate, Send, vault, Home, landing, Activity (historic XLM at time). Merge PR-18 (and PR-17b if Q10 = close). After 72 h stable: `--unlist-xlm-copies` for v2-30..41 [C10]. | Production checks per `CLAUDE.md` §3.7; smoke asserts `asset: "USDC"`; existing users already hold 100 USDC; new sign-ups receive 100 USDC |

The organizer-identity track (PR-17) can merge at any point after PR-04. The organizer-photo branch merges
**before** PR-04 [C15]. Q5 (backfill go) is needed before G4.5, and Q10 (legacy XLM donations) before G5 [C4][C17].

---

## 5. Risks and mitigations

| # | Risk | Mitigation |
|---|---|---|
| R1 | A wrong constructor argument is permanent (no validation, no setter, no vault/salapi getter). | Scripts validate StrKeys, distinct signers, fee receiver trustline and the vault token before deploying. Read-back through instance storage. Unverified ids are never pinned; redeploy instead. |
| R2 | USDC cause pointed at the XLM vault strands fees forever. | Deploy the vault first. The script refuses unless `config().token == USDC SAC`. The registry pairs `v3 → usdc-v4` and a test pins it. |
| R3 | A missing recipient trustline reverts a whole payout (Salapi receiver = global outage). | Fee receiver checked at deploy and in verify. Release/refund/execute/Send pre-check every recipient with typed copy. Grants give every account a trustline. Manage warns early. |
| R4 | Circle can freeze holders (`auth_revocable`), including the cause and vault contracts. | Documented in Terms. `is_authorized` checked on every read. Nothing can be done on-chain; payouts and refunds resume when Circle re-authorizes. Flags re-checked before deploy. |
| R5 | Nested SAC error codes collide with contract error codes. | Horizon pre-checks and post-failure re-reads; codes mapped only for direct SAC calls; contribute stops using `disasterError` for simulation failures. |
| R6 | Grants and referral payouts collide on the treasury sequence (`tx_bad_seq` → terminal referral failure). | One shared lock row (`referral_reward_treasury_lock`), one module (`usdcTreasury.ts`), save-before-submit, reconcile by hash. |
| R7 | Server-signed changes collide with a user's in-flight intent sequence. | The grant tx is treasury-sourced. The user is only an operation source, so the user's sequence never moves. |
| R8 | Treasury drain or Sybil sign-ups. | One grant per user and per wallet in each network epoch (PK and unique [C7]); non-anonymous users only; the daily cap counts `submitted` + `paid` [C5]; XLM floor on available balance; a referral reserve [C28]; `treasury_unfunded` stops cleanly. PR-14 adds treasury balances and grant counts to `admin-snapshot` [C30]. |
| R9 | ~~Between the flip and the backfill go, existing users hold $0 USDC and cannot receive Send.~~ **[C4]** Resolved by ordering: grants and the backfill run in G4.5, before the flip, and G5 is gated on them. Residual: wallets skipped by the backfill (`line_full`, `trustline_unauthorized`, ineligible). | Enable USDC and the faucet stay. Typed "can't receive USDC yet" copy. |
| R10 | The trustline-consent policy reverses and tests encode the old rule. | Owner decision recorded. Copy, Terms and Privacy updated in 4 locales. GET renders stay free of side effects. Tests updated in PR-14. |
| R11 | WASM code entries expire around 31 Dec 2026. | Deploy before then, or `stellar contract extend --wasm-hash` (3.1). |
| R12 | SDK 15.1 cannot decode current ledger headers (`getLatestLedger`). | Scripts use Horizon for the latest ledger. Check the SDK on `main` before acceptance scripts (the SDK 17 work on `codex/sprint2-week2-d1-d2` / #138). |
| R13 | Archive obligations stranded (open XLM escrows, the 15,650.16 XLM pool, archive rating notices, attestor). | Archive routes keep refund, release, rate, proof and guardian actions; inbox keeps archive rate notices; registries always address pinned deployments; Q3 confirms the attestor secret that archive `release_testnet` also needs. |
| R14 | Mixed-asset totals (landing, organizer). | Per-asset sums; the USD figure is computed per asset; the landing hero follows Q7. |
| R15 | Rollback strands USDC users. | `listed` and `addressable` are separate. Rollback only hides lists, and pending intents carry their asset. **[C10]** More measures: rollback is an env change plus a redeploy of the current build, never Instant Rollback past PR-06; donating follows the cause; `--relist-xlm-copies`; Home shows USDC above 0; grants keep reconciling. |
| R16 | A large refactor (PR-04) regresses XLM flows. | Behaviour-preserving PR with the existing suites unchanged in meaning, plus the organizer and spending tests brought into CI. |
| R17 | CoinGecko demo-key rate limits for the historic fill. | Hourly buckets, a daily cron plus a lazy fill per page, the receipt quote first, XLM-only fallback. |
| R18 | A Testnet reset wipes balances, accounts, grant history, **and the contracts and installed WASMs** [C30]. | Redeploy both contracts and re-pin them: new ids mean a code change through PR-06's process. Re-run the funding. Bump `USDC_GRANT_EPOCH` and re-run the backfill: new rows in the new epoch, old rows kept [C7]. |
| R19 | Unpublished XLM drafts disappear at the switch. | Resume copies them to a v3 draft; old rows are kept. |
| R20 | Seeded organizers show no history or rating, and someone is tempted to fake them. | Only real causes and real donor ratings are shown (lead rule). Q8. Faces and logos are real, supplied by the person; never generated [C14]. |
| R21 **[C1][C2]** | Two deployments share numeric ids, so an action or a restored review targets the wrong cause. | Full route ids in every server action; confirm and reconcile resolve the contract from the payload or the operation row; client storage keys carry the route id and `contractId`. |
| R22 **[C9]** | Deploy skew or an env change mid-session reinterprets an amount, or sends to the other vault. | Asset-tagged Send input; `vaultKey` on contribute; mismatches are refused, never converted. |
| R23 **[C6]** | Another environment uses the same treasury sequence (`tx_bad_seq` → terminal referral failure). | Treasury and grant variables in Production only; backfill `--project` and clock-skew preflight. |
| R24 **[C8]** | A per-user answer is cached at the edge and served to everyone. | Public and edge-cached responses depend on the phase only; a test enforces it. |

---

## 6. Open questions that need the owner

1. **Vault v4 · USDC guardians.** Reuse the three `CB76` signers (`GCKPTUOI…JUTG`, `GAYGDYJR…E6XS`, `GCCQUSAR…KMGE`), or
   name a new set? Recommended: reuse. They must be real users' custodial wallets (`CLAUDE.md` §0: Ariq decides signers).
2. **Salapi 1% fee receiver for Cause v2 · USDC.** `GBNLHGO5…7SAT` (already USDC-trustlined; also the withdrawal fee
   wallet), or `GCVWWHS6…MAA4` after someone adds its USDC trustline? Recommended: `GBNLHGO5…`.
3. **Attestor.** Yes or no: does Vercel Production hold `CAUSE_CAMPAIGN_V2_ATTESTOR_SECRET` matching
   `72e5f78c…a1c7`? If yes, reuse it for v3. If no, a new key is generated for v3, and archive v2 payouts stay blocked
   until the old secret is restored.
4. **Treasury.** Confirm `REFERRAL_REWARD_TREASURY_PUBLIC` / `_SECRET` are set in Vercel Production and share the
   public key. Approve buying 16,000 USDC for at most 6,900 XLM via a self path payment (more XLM via merged Friendbot
   accounts if needed). Name who runs it.
5. **Backfill timing [C4].** The backfill keeps its separate go, but it now comes **before** the flip (G4.5), and the
   flip waits for it. Without the go, existing users would be stuck at $0 USDC with Send, Donate and Contribute
   blocked. Give the go before G5. Also:
   - Which Supabase project holds the 98 wallets: Production or a staging project? The backfill's `--project` must be
     the Production one [C6].
   - Should QA, e2e and seeded staging users be excluded?
   - Confirm the treasury variables are set for Vercel Production only [C6].
6. **Grant limits.** Defaults proposed: daily cap 200 grants, treasury XLM floor 50 + sponsored reserves. Change them?
7. **Landing hero "$ raised".** USDC only, or USDC plus the XLM archive valued at each donation's date?
8. **Organizer identity (user request).** Is "organization" the account that chose NGO ("Verify as an organization")
   in the live KYC screen (`KycTierScreen`), with its uploaded account photo shown whole as the logo? It counts only
   when that started `company` row is newer than any started `individual` row [C13]. The 12 re-seeded causes are new,
   so their organizers will show "No ratings yet" until real donors rate a released stage. History and rating are
   never generated. Is that acceptable?
   **[C14]** Which of the 5 seed organizers are organizations? Will each of them supply a real photo or logo before
   G4? Without one they keep initials.
9. **XLM fee top-ups.** Should the grant transaction also send a small XLM top-up (e.g. 5 XLM) to wallets whose XLM
   available is below 1 XLM? Friendbot cannot refill existing accounts, and those wallets cannot pay network fees
   otherwise.

10. **Legacy XLM donations [C17].** D4 campaigns, D5 recurring campaigns and Circles still accept new XLM donations
    (`campaign-actions.ts:404`, `recurring-campaign-actions.ts:357`, `circle-donation-actions.ts:13`). Your rule is
    "XLM only pays Stellar network fees". Should these close to new donations at the flip, the Cause v1 way (PR-17b,
    recommended), or stay open as recorded exceptions? Refunds, releases and history stay either way.

Engineering calls made here and not asked: the `v3-N` prefix and `cause-campaign-v3` namespace; Send via the USDC SAC
`transfer` (not a classic payment); one atomic sponsored grant transaction; no `asset_code` column (the registry is the
source of truth); the historic-price source order; PR-13 gated to the flip.

---

## Addendum (owner, 4 Dec 2026): remove CoinGecko after the flip

Owner: "kalo yang plan USDC sudah selesai, coingecko bisa di remove".

### PR-19 `chore/remove-coingecko` (after G5 flip + 72 h stable)
- Transactions never need a quote: Send / Donate / Vault / Withdraw are exact USDC (1 USDC shown as $1.00, §1.4). Remove every quote gate ("CoinGecko quote is stale", "Muat ulang kurs") from those flows.
- XLM history: PR-13 changes from a live CoinGecko history fill to a one-time backfill run before removal that stores `usdAtTime` for every historic XLM row (activity, archive causes, archive vault pool, organizer totals). After that, XLM rows read the stored value; rows the backfill could not value show XLM only.
- Network fee balance: XLM only (no $).
- Local currency (PHP/IDR/VND "≈" lines): OWNER CHOSE (4 Dec): keep them, from a daily FX snapshot (USD→PHP/IDR/VND) taken from a free no-key source by a daily cron, stored server-side, marked "≈", never blocking any flow (a day-old FX rate is fine; no stale gate).
- Delete `web/lib/server/marketPrices.ts`, `/api/market-prices`, `MarketPricesProvider`, the 60 s poll, `COINGECKO_DEMO_API_KEY` from env docs, `docs/operations/market-prices.md` (replace with the FX note), and the related tests; keep `usdc-money.ts`.
- Until then the stale-cache fix (fix/quote-stale-data-cache) stays necessary: Send in XLM is broken without it.

## Addendum: follow-ups before the flip (5 Dec 2026)
- From #216 (PR-10): Activity rows for old CB76 (XLM) vault contributions and payouts link to `/vault`. After the flip
  `/vault` shows the USDC vault, so those rows should link to `/vault/legacy-v4` once the viewer's phase is not `off`.
- From #211 (PR-11): when a recipient's USDC trustline limit is full, Send should give typed copy (use
  `usdcLineHeadroomUnits`) instead of the generic failure.
- From #216: the guest sign-in redirect for `?vault=usdc-v4` is covered by unit tests only (CI has no Supabase); check
  it by hand on a preview before the flip.
- From #219 (PR-13) review: the money-path inventory [C31] lists `lib/market-price-history.ts` (the pure module that
  holds all bigint money math) instead of `lib/server/marketPriceHistory.ts` (timestamps and the cron header check
  only). Accepted deviation.
- Before PR-19 removes CoinGecko: the market-price-history cron must answer `ok: true, backlog: 0` in Production.
