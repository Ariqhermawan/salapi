# Critique of the USDC migration design (DESIGN.md)

Read-only review, 4 Dec 2026. Code read in the clean worktree `salapi-r2/_migrate`, now at `origin/main` = `21bacc3`
(DESIGN.md was written against `96b17d3`; two commits landed since, see issue 16). The photo branch was read with
`git show origin/feat/organizer-public-photo:<path>`. Nothing was built, run, signed or written outside `_work/usdc/`.
Line numbers are at `21bacc3` unless marked.

Severity: **High** breaks money flows or misroutes a user action. **Medium** loses data or a flow, or breaks
rollout or rollback. **Low** is a gap or an inconsistency.

Each issue is folded into DESIGN.md under the same tag `[C<n>]`.

The relayed user request asks for the organizer's real face photo (individual) or logo (organization), with earlier
history and a rating on the profile. Issues 11–15 cover it.

---

## High

### 1. Confirm and reconcile paths take the contract from "current", not from the intent or the operation row
- **Evidence:**
  - `causeV2CheckOperation(hash)` filters `contract_id = verifiedCauseV2Deployment()` (`web/app/cause-v2-actions.ts:715-723`).
  - The confirm actions compare with the single id: `p.contractId !== causeCampaignV2Id()` at `:264` (proof),
    `:359` (rate), `:599` (release) and `:684` (refund), and `:495-497` (donate).
  - `readCauseV2Campaign(idValue)` takes a bare id and resolves the one deployment (`web/lib/server/causeCampaignV2.ts:313-324`).
    The same pattern is in `causeV2CheckEdit` (`web/app/cause-v2-edit-actions.ts:364`) and in the shared publish confirm.
  - DESIGN PR-09 says "Token check at prepare **and** confirm against `deployment.tokenSac`", but never says where
    confirm gets the deployment. Confirm has no route to read it from.
- **Failure:**
  - After the flip, `/donate/v2-N/success?tx=` calls `causeV2CheckOperation` for a v2 hash, which is now filtered by
    v3, so it answers "could not be found".
  - A refund, rate or proof intent prepared on v2 before the flip is refused at confirm. If "current" is swapped in
    naively, confirm validates against v3-N's campaign instead.
- **Fix:**
  - Each confirm resolves `causeDeploymentByContract(payload.contractId)`, which must be pinned, and passes that
    deployment to `readCauseV2Campaign(deployment, id)`.
  - Check, pending and edit-check lookups find the row by (owner, wallet, hash) with `contract_id` among the pinned
    cause contracts, then use that row's contract.
  - Role rules are checked again at confirm: archive closure for donate, create and edit goal.

### 2. Bare campaign ids cross the client/server boundary and key client state
- **Evidence:**
  - Clients send bare `campaign.id` to server actions: `CauseV2DonationScreen.tsx:122,301`, `CauseV2DetailScreen.tsx:225`,
    `CauseV2ManageScreen.tsx:305`. `cause-v2-updates-actions.ts:27` passes it straight to `readCauseV2Campaign`.
  - The review is stored under `salapi.cause-v2-donation-review.${id}.v1` (`CauseV2DonationScreen.tsx:56`), and
    `readPreview` checks only `campaignId` (`:58-63`).
  - Flash keys use the bare id too: `CauseV2ManageScreen.tsx:47`, `CauseV2EditScreen.tsx:29`, `CauseV2ActivityManageScreen.tsx:30`.
  - The route caches `readCauseV2(id.slice(3))` (`web/app/cause/[id]/page.tsx:20,25,44`).
- **Failure:**
  - v2-5 and v3-5 both become "5". A saved Review of a v2-5 XLM intent is restored on `/donate/v3-5/review`, and
    Confirm signs the v2-5 donation while the page shows v3-5.
  - A tab opened before a deploy sends bare "5" to a server that defaults to current, so the action lands on v3-5.
- **Fix:**
  - Server actions take the full route id (`v2-5` or `v3-5`). For one release, a bare id means v2, which is what it
    means to these actions today. After that release a bare id is refused.
  - Storage keys and the stored preview carry the route id and `contractId`, and a mismatch is rejected.
  - The React `cache` is keyed by the full id.

### 3. Vault actions, NGO payout history and vault receipts read only the current vault
- **Evidence:**
  - `deployment()` is called with no argument at `web/app/disaster-v4-actions.ts:33,89,100,121,157,206,236,272`:
    state, proposals, partner assignment, events, contribute, receipt, guardian action and accept partner.
  - `ngoVaultPayouts` reads `disasterV4Proposals` (`web/app/ngo-actions.ts:19-38`).
  - The receipt requires `contractAddress === id` (`disaster-v4-actions.ts:206-219`), and the page shows the current
    pool (`web/app/vault/success/[id]/page.tsx:19-23`).
  - DESIGN PR-10 adds a `/vault/legacy-v4` page but no vault parameter on any action.
- **Failure:** after the flip:
  - The CB76 guardians cannot approve or execute the XLM proposals.
  - An assigned XLM partner cannot run `accept_partner`.
  - `/ngo/<wallet>` loses every XLM payout.
  - Every old `/vault/success/<hash>` receipt answers "not found", or shows the USDC pool under an XLM receipt.
- **Fix:**
  - Every vault action takes `vaultKey: "usdc-v4" | "legacy-v4"`, resolved by `vaultDeployments.ts`. The client never
    supplies a contract id. Guardian membership is checked against that vault's config.
  - NGO payouts read both vaults and tag each payout with its asset.
  - The receipt matches the envelope's contract against every pinned vault and returns that vault's asset and pool.

### 4. Flipping to `default` before the backfill blocks every existing user
- **Evidence:**
  - In DESIGN §4, G5 (flip) comes before G6 (backfill, which needs a separate go). R9 and Q5 cover the gap.
  - `usdcSpendCheck` returns `no_trustline` for any wallet without a USDC trustline (§1.5). None of the 98 existing
    wallets has one (`provision.md` §1).
- **Failure:** at G5, every existing user's Send, Donate and Contribute say "Enable USDC first". They hold $0 USDC,
  and their 10,000 XLM can only pay fees.
- **Fix:**
  - Grants do not depend on the rollout phase, so they can run while the phase is still `preview`. Add gate G4.5: turn
    on signup grants and run the backfill (with the owner's go) during `preview`.
  - G5 requires the backfill to be complete: paid plus listed skips equals eligible.
  - If the owner withholds the backfill go, do not flip.

---

## Medium

### 5. Grant state machine: rebuilds can pay twice, `off` freezes submitted rows, and the cap counts only paid grants
- **Evidence:**
  - §1.6 step 9 rebuilds the envelope when Horizon says `missing` and `maxTime` has passed.
  - PR-14 "Dark": "the cron route answers 204" while the mode is `off`.
  - Step 7 counts "Paid grants in the last 24 h".
- **Failure:**
  - If Horizon lags, a transaction that did land reads as `missing`. The rebuild uses a new sequence, and the user
    gets 200 USDC.
  - After a rollback to `off`, `submitted` rows are never reconciled.
  - Grants in `submitted` are not counted against the daily cap.
- **Fix:**
  - Rebuild only if all of these hold:
    - Horizon says `missing`.
    - RPC `getTransaction` returns NOT_FOUND.
    - Either the treasury's current sequence is at or past the saved envelope's sequence (another transaction
      consumed it), or the latest ledger closed more than 60 s after `maxTime`.
  - `off` stops new builds only. Reconciling `submitted` rows keeps running.
  - The cap counts `submitted` plus `paid`.
  - A final `failed` row keeps its last hash, as the `tx_state` constraint requires.

### 6. The treasury is shared across environments, and the lease uses the caller's clock
- **Evidence:**
  - The treasury variables have no environment scope (`docs/operations/referral-testnet-rewards.md:9-12`).
  - Each Supabase project has its own lock row (`20261127100500_referral_testnet_rewards.sql:38-52`).
  - `acquireTreasuryLease` compares `lease_until` with the caller's `Date.now()` (`web/lib/server/referralPayouts.ts:115-129`).
  - A staging project probably exists: `web/scripts/seed-staging-auth-users.mjs` is untracked in the main checkout.
- **Failure:**
  - A Vercel Preview deployment, or a backfill run against staging, can use the same treasury key with another
    project's lock. Both submit on the same treasury sequence and get `tx_bad_seq`, which marks referral rows
    terminally `failed`.
  - An operator laptop with a slow clock treats a live lease as expired.
- **Fix:**
  - Set the treasury and `USDC_GRANT_*` variables for Production only.
  - Backfill preflight takes `--project <ref>` and prints a hash of the project ref, never the URL.
  - Preflight refuses to run if the local clock differs from Horizon's latest ledger close time by more than 5 s.

### 7. `usdc_grants` cannot record a re-grant after a Testnet reset
- **Evidence:** the PR-02 table has `user_id` as primary key and `wallet_public_key` unique. R18 says to re-grant
  with `origin='manual'`.
- **Failure:** a second row for the same user is impossible, and overwriting the paid row loses its audit trail.
  Adding an epoch later changes the primary key, which is not additive.
- **Fix:**
  - Add `network_epoch` now: primary key `(user_id, network_epoch)` and unique `(wallet_public_key, network_epoch)`.
  - `USDC_GRANT_EPOCH` defaults to 1, and the owner bumps it after a reset.

### 8. Clients cannot find the current deployment, and public responses must depend on the phase only
- **Evidence:**
  - Catalog loaders run in the browser with fixed namespaces (`CauseV1CausesScreen.tsx:107,135-144`;
    `web/lib/home-campaigns.ts:170,192,253`). DESIGN says "the UI never reads the flag".
  - Public routes are cached at the edge for every visitor: `cause-campaign-v2/catalog/route.ts:7`,
    `disaster-vault/route.ts:7`, `cause-organizers/[wallet]/route.ts:9`, `featured-disaster/route.ts:7` and
    `recent-donations/route.ts:9`. `landing-stats/route.ts:14` caches with `s-maxage=300, stale-while-revalidate=600`.
  - `landing.js` reads `raisedStroops` (`web/public/landing/landing.js:190-205`).
- **Failure:**
  - Home and `/causes` keep calling the v2 namespace after the flip.
  - If a public route used `usdcForUser`, one preview owner's view would be cached and served to everyone.
- **Fix:**
  - Each catalog page returns `role` and `listed`, computed from the phase only. Clients fetch v1, v2 and v3 and
    order the results by role.
  - Anything under `/api/public/*`, or cached at the edge, depends on `usdcRolloutPhase()` only.
  - The preview behaviour that follows from this rule is documented.
  - `landing.js` accepts both response shapes, and the route keeps `raisedStroops` for one release.

### 9. Send and Contribute need an explicit asset and vault binding
- **Evidence:**
  - `prepareUsernameSend(name, amount, expectedAddress)` takes an amount in stroops (`web/app/actions.ts:274-280`).
  - PR-11 reuses the same parameter as USD text "when `usdcForUser`".
  - `disasterV4Contribute({ amountUsd })` picks the vault on the server and signs in the same call
    (`disaster-v4-actions.ts:148-191`).
- **Failure:**
  - A page rendered before the env change sends "153846154" (stroops) to a server that now reads USD text.
  - After a rollback, a USDC page sends "10" (USD) to a server that reads 10 stroops.
  - A contribution shown as XLM is submitted to the USDC vault, and contribute has no review step.
- **Fix:**
  - Send takes a tagged input, `{ asset: "USDC", usd }` or `{ asset: "XLM", stroops }`. The server refuses an asset
    that doesn't match the user's current one.
  - Confirm maps the payload's asset to the pinned SAC constant.
  - Contribute carries `vaultKey`, and the server refuses a mismatch.

### 10. The rollback plan misses five cases
- **Evidence:** §3.7 rollback row; G5 runs `--unlist-xlm-copies` right after the flip; PR-14's cron answers 204 when off.
- **Failure:**
  - (a) Vercel Instant Rollback to a build from before PR-06 makes every v3 cause unaddressable.
  - (b) After G5, a rollback hides the 12 photo causes: the v2 copies are unlisted and v3 is not listed.
  - (c) Open v3 causes become archive for everyone and stop taking gifts.
  - (d) Submitted grants freeze (issue 5).
  - (e) Home goes back to XLM and hides the USDC the user holds.
- **Fix:**
  - Roll back by changing the env and redeploying the current build. Never use Instant Rollback to a build older
    than PR-06 once any USDC cause exists.
  - Unlist the XLM copies only after 72 h stable on `default`, and add `--relist-xlm-copies`.
  - v3 causes stay donatable by direct link.
  - Home shows the USDC line whenever the balance is above 0.

### 11. Organizer profile: one failing deployment blanks it, and card ratings undercount (user request)
- **Evidence:**
  - `readProfile` returns null when any deployment read rejects (`web/lib/server/causeOrganizer.ts:71-75`).
  - `partial` counts published rows before unlisted ones are removed (`:59-69`).
  - A catalog card's rating sums only the causes in the loaded list (`CauseV1CausesScreen.tsx:184-195`). Home lists
    current causes only.
- **Failure:**
  - One v3 RPC failure, even while the phase is `off`, blanks the history and rating of every organizer.
  - Home cards drop the ratings earned on archive causes.
- **Fix:**
  - Read each deployment separately. A failure marks the profile partial (rating hidden), and the rest still renders.
  - An unpinned deployment is skipped, not counted as a failure.
  - Count after removing unlisted rows.
  - Catalog rows carry the server's organizer rating, computed across all deployments.

### 12. Organization logos are cropped and flattened at upload (user request)
- **Evidence:**
  - On the photo branch, `processAccountPhoto` stores `resize(512, 512, { fit: "cover" })` as a JPEG, and
    `publicAccountPhotoCopy` crops again with `resize(256, 256, { fit: "cover" })` (`web/lib/server/accountPhotoImage.ts`).
  - JPEG has no alpha channel, so sharp flattens transparency to black.
- **Failure:**
  - A wide logo loses its edges at upload.
  - A transparent PNG ends up on black.
  - DESIGN's "fit: contain at serve" only shrinks the already-cropped square.
- **Fix:**
  - Flatten onto white before encoding.
  - For organization accounts, store and serve with `fit: "contain"` on white. The kind is decided at upload by the
    rule in issue 13.

### 13. Deriving "organization" from any `company` row is ambiguous, and the cited screen is a demo (user request)
- **Evidence:**
  - DESIGN cites `PrototypeKycScreen.tsx:75` as the live NGO choice. That screen shows "Sumsub · not connected" and
    "This sample flow sends no documents or request to Sumsub" (`:72,90`, route `/you/verify/preview`).
  - The live choice is in `KycTierScreen.tsx:219-224,314`. Requesting an access token creates a row with status
    `not_started` (`api/verification/sumsub/access-token/route.ts:26`, `sumsub.ts:211`).
  - The primary key `(owner_id, wallet_address, applicant_type)` allows both kinds for one account
    (`20261130100000_sumsub_sandbox_applicants.sql:13`).
- **Failure:** someone who tapped "Verify as an organization" once and gave up, or who has both rows, shows a logo.
- **Fix:** the account counts as an organization only when its `company` row has started (status is not
  `not_started`) and is newer than any started `individual` row. Correct the citation.

### 14. Seed organizers' real photos are in no runbook (user request)
- **Evidence:** PR-16 re-seeds 12 causes for 5 organizers and says nothing about their photos. The photo branch adds
  `web/scripts/set-organizer-avatar.mts`, and its example targets `@primelendrow`, one of the seed organizers.
- **Failure:** the 12 headline causes launch with initials, or someone fills the gap with a generated face.
- **Fix:**
  - G4 adds a step: each organizer adds a real photo of themself, or their organization's real logo.
  - They upload it in the app, or an operator runs the script with an image the person supplied and with their consent.
  - Never use a generated image. Without a photo, keep the initials.
  - The organizer's kind comes only from the live KYC choice.

### 15. PR-17's API shape and merge order collide with the photo branch (user request)
- **Evidence:**
  - The branch adds `photoUrl` to `PublicCauseOrganizer` and to `causeOrganizer.ts` `readOrganizer`.
  - It also edits `CauseV1CausesScreen.tsx`, `home-campaigns.ts`, `causeV2Ticker.ts`, `causeV2Activity.ts` and
    `cause-v2-recent-donations.ts` (`git diff origin/main...origin/feat/organizer-public-photo`).
  - PR-17 proposes a separate `photo: { kind, url }`, and PR-04, PR-05 and PR-07 rewrite the same files.
- **Fix:** merge the photo branch before PR-04. PR-17 then adds only `photoKind` next to `photoUrl`.

### 16. The base moved to `21bacc3`, and #191 added a transfer poster outside the design
- **Evidence:**
  - Two commits landed after `96b17d3`: `07b1a03` (#190) and `21bacc3` (#191).
  - The poster amount is `marketAmount ? "≈ $…" : "10 USDC"` (`TransferActivityDetail.tsx:117-120,240`). Send passes
    `posterAmount` (`SendScreen.tsx:417`), and `WalletSuccessScreen.tsx:52-56` formats its own amount.
- **Failure:** a USDC poster says "10 USDC", where the owner rule says "$10.00". A historic XLM poster uses today's quote.
- **Fix:**
  - PR-07 covers `lib/transfer-share.ts`, `lib/transfer-poster.ts` and the `TransferShareSheet` callers.
  - PR-13 makes historic XLM posters use `usdAtTime`, or show XLM only.
  - Re-base line numbers: `SendScreen` is +4 after `:112`, `TransferActivityDetail` +5 after `:153`, and
    `referrals.ts` +15 after `:115`.

### 17. Legacy XLM donation flows stay open after the flip
- **Evidence:** D4 `campaignDonate` (`campaign-actions.ts:404`, used by `CampaignScreen.tsx:237,789`), D5
  `recurringCampaignDonate` (`recurring-campaign-actions.ts:357`) and Circles `donateCircleTestnet`
  (`circle-donation-actions.ts:13`) still move XLM. The owner rule is "XLM only pays Stellar network fees".
- **Fix:** new owner question Q10. Default proposal: close these donations at the flip the way Cause v1 was closed.

### 18. The unified route parser cannot keep today's bare-id meanings
- **Evidence:** DESIGN says "a bare number means v1, as today". In fact:
  - `/cause/<n>` treats a bare number as a D4 campaign and redirects (`app/cause/[id]/page.tsx:67`).
  - Saved causes and reports treat it as v1 (`saved-causes.ts:1-2,12`).
  - v2 server actions treat it as v2.
- **Fix:** the parser returns `{ bare }` for an unprefixed id, and each caller keeps its own meaning.

### 19. NGO partners and the featured disaster need explicit vault pairing
- **Evidence:** partner assignment and acceptance have no trustline check (`disaster-v4-actions.ts:245-250,267-279`).
  The featured-disaster read scans the current deployment only (`causeCampaignV2.ts:242-311`).
- **Fix:**
  - `AssignPartners` and acceptance pre-check the partner's trustline and offer Enable USDC.
  - `/vault` features only v3 disasters, whose fees fund the USDC vault. `/vault/legacy-v4` features v2.

### 20. `memoizeSuccess` takes no key, so the claimed test compatibility is wrong
- **Evidence:** `memoize-success.ts:7` has no key parameter. `section-loading.test.mts:62-69` requires exactly one
  `memoizeSuccess(readVerifiedCauseV2Deployment…` call.
- **Fix:** add a keyed `memoizeSuccessByKey` with its own tests, and update the assertion in PR-04.

### 21. The E2E harness conflicts with "unpinned v3 → notFound", and CI never exercises `default`
- **Evidence:** PR-05 adds `v3-90001` and also says unpinned v3 routes call `notFound()`. The harness runs before the
  deployment read (`app/cause/[id]/page.tsx:20`, `e2eHarness.ts:15-17`). CI sets no rollout variable (`ci.yml:203`).
- **Fix:**
  - The harness is checked before the pin check.
  - Add a harness-only `salapi_e2e_phase=default` cookie, so specs can drive archive closure and v3 listing.

---

## Low

### 22. "≈ $Y earlier in Testnet XLM, valued per donation date" has no formula
- **Evidence:** profile totals come from on-chain `netTotal` (`causeOrganizer.ts:36-44`). Prices at donation time
  exist only for app donations that have receipts. Refunds and direct contract calls have none.
- **Fix:** show XLM for archive totals unless every donation to that cause has a receipt quote and nothing was
  refunded. In that case, USD = Σ `amountUsd` × net/gross. The landing archive figure follows the same rule.

### 23. Draft resume must not copy an in-flight publish
- **Evidence:** draft statuses include `prepared` and `submitted` (`20261130140000_cause_campaign_v2.sql:92`). PR-08
  copies an XLM draft to v3 on resume.
- **Fix:** copy only `draft` and `media_uploaded`. Drafts that are `prepared` or `submitted` reconcile on their own
  contract first (issue 1).

### 24. Archive causes should keep every setting that moves no money
- **Evidence:** the manage methods are `set_paused`, `set_unlisted` and `end` (`cause-v2-actions.ts:34,806-812`).
  DESIGN keeps only "unlist" for archive causes.
- **Fix:** archive causes keep pause, unlist and end.

### 25. Guests and the demo signer under USDC
- **Evidence:** a guest's Home balance comes from the demo signer, through `resolveReadySigner(false)`
  (`web/lib/server/userWallet.ts:132-147`). PR-12 doesn't say what guests see.
- **Fix:** guests see "Sign in to get 100 Testnet USDC". The demo key never gets a trustline or a grant.

### 26. Recipients and beneficiaries that never existed on chain
- **Evidence:** the recipient pre-check (§1.5, PR-11) doesn't cover a Horizon 404, and the beneficiary is free text at create.
- **Fix:** a 404 means "can't receive USDC yet". Create warns when the beneficiary account doesn't exist.

### 27. The user key's scope in the grant envelope
- **Evidence:** §1.6 decrypts the custodial key inside `after()` and the cron job.
- **Fix:** the user key signs only after the exact 4-op shape is validated, and never signs the payment-only shape.

### 28. Treasury checks read balances, not availability, and keep no referral reserve
- **Evidence:** §1.6 step 7.
- **Fix:**
  - XLM: available XLM, from `availableBalanceFromHorizon` (which already counts `num_sponsoring`), must cover the
    floor + 0.5 XLM + the fee.
  - USDC: the treasury trustline must be authorized, and available USDC must be at least 100 + a referral reserve of 200.

### 29. Fee and price-history details
- **Evidence:**
  - The grant transaction uses a fixed 100 stroops per operation.
  - CoinGecko's range endpoint returns daily points for ranges over 90 days.
  - The lazy fill runs inside the Activity request.
- **Fix:**
  - Take the fee from `fee_stats` p70, capped at 10,000 stroops per operation.
  - Request windows of 90 days or less.
  - Run the lazy fill in `after()`, and show XLM only when the price is missing.

### 30. Inconsistencies inside DESIGN.md
- **Evidence and fix:**
  - R8 promises treasury balances in the admin snapshot, but no PR adds them. Fix: PR-14 adds them.
  - G2 says the screens are "identical", but PR-07 visibly changes USDC rows. Fix: G2 notes that exception.
  - R18 leaves out redeploying and re-pinning the contracts after a Testnet reset. Fix: add it.
  - §3.5 adds guardians to the owners list, which switches their whole account to USDC. Fix: guardians use an
    explicit `?vault=usdc-v4` instead.

### 31. Money-path inventory and CI gaps
- **Evidence:** §1.4 inventories only three files (`check-money-path.mjs:7-8`).
- **Fix:**
  - Also inventory `marketPriceHistory.ts` and `usdcGrants.ts`.
  - Add tests for:
    - phase-only public routes (issue 8)
    - confirm binding and bare-id refusal (issues 1 and 2)
    - vault-key and asset mismatch (issue 9)
    - the rebuild guard (issue 5)

---

## Checked, no change needed
- **Service worker:** `web/public/sw.js` caches only icons, the manifest and the offline page. Navigations go to the
  network first, and API and RSC requests are not intercepted. No cache bump is needed.
- **Contract amounts:** neither contract has an amount threshold in base units. The constants at
  `contracts/cause-campaign-v2/src/lib.rs:13-40` are TTL, time, count and bps values, and `BelowThreshold` is the
  ratings count (`:1155`, `:1214`).
- **Proof storage paths:** the only check is on length (`20261130140000_cause_campaign_v2.sql:158`), and file names
  are UUIDs. The `v3/` prefix needs no migration.
- **Cause v2 tables:** `cause_v2_donor_display` and `cause_v2_updates` are read and written with a `contract_id`
  filter (`cause-v2-updates-actions.ts:42,49,63`; `causeV2Ticker.ts:44,51`).
- **Edge cache across a phase change:** Vercel purges the CDN on each Production deployment, and an env change needs
  a redeploy. Confirm this once on the first preview deploy.
- **Live Send is USD-only:** outside local preview `sendCurrency = "en"` (`SendScreen.tsx:84`), so USD converts to
  USDC exactly with no quote.
