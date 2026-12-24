# Cause v2 seed pack (Stellar Testnet)

24 fictional example causes (2 per create-wizard category) for the Cause v2 catalog, each with three
realistic Gemini concept photos, and a runner that creates them through the app's own `/create` pipeline. People and organizations
are invented; places are real. Nothing is appended to the stories (owner decision, 2026-12-03).

| File | What it is |
|---|---|
| `causes.json` | The pack: title, category, one-line summary, story, beneficiary, location, USD goal and budget, funding days, organizer fee, recurring stages, photos with alt text |
| `cause-pack.ts` | Pack rules (wizard, draft validator and contract limits) and the exact `/create` draft form for a cause |
| `app-modules.ts` | Loads `app/` and `lib/` modules into Node with only named modules replaced |
| `identity.ts` | The replaced request identity: organizer from the registry and custodial wallet row, in-process single-use intents |
| `memory-supabase.ts` | In-memory Supabase used by the dry run and tests |
| `photos/` | Gemini concept photos, three per cause (final exports, retouches included). The code-drawn covers were removed on 2026-12-07: a cause cover is never a cartoon (owner) |
| `plan.ts` | Pure rules: organizer assignment, the seed log (schema 2, run ids), skip sets, the unlist plan |
| `../seed-cause-v2.mts` | The runner |

Tests: `npm run test:cause-seed` (pack rules, images, the dry-run argument builder, catalog acceptance, idempotency,
organizer assignment, log migration, unlist planning, and the USDC run in `cause-seed-usdc.test.mts`).

## Commands (run from `web/`)

```bash
node --experimental-strip-types scripts/seed-cause-v2.mts --offline                 # no network at all
node --experimental-strip-types scripts/seed-cause-v2.mts --organizer imam          # read-only Testnet checks
node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizer imam --network testnet --limit 1
node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --execute --organizer imam --network testnet
```

The dry run runs draft → upload tickets → upload → media finalize (real sharp) → prepare against an
in-memory store, captures the exact `create` call instead of simulating it, then checks each result with
the catalog's own `readPublishedCatalogCause` and `projectCauseV2CatalogCause`. With `--organizer` it
also reads (never writes): the RPC network passphrase, the registry `resolve`/`username_of`, the Cause v2
`version`/`token`/`clock` and campaign pages (duplicate titles, metadata origin), recent create fees,
and the organizer's Horizon balance. Hashes in a dry run belong to dry-run draft ids, media URLs and the
fixture quote (`--quote`, default 0.25 USD/XLM); execute computes its own.

### Several organizers, fresh runs, unlisting the first run (2026-12-04)

```bash
# dry run: per organizer wallet, custody (when the service-role and WALLET_ENC_KEY env is present), XLM balance, assignment table
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts \
  --organizers meizasalsabila,primelendrow,carlovaldez,imam,marioraffael --fresh
# execute the creates, then hide the first run's copies
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts \
  --execute --network testnet --organizers meizasalsabila,primelendrow,carlovaldez,imam,marioraffael --fresh
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts \
  --unlist-old --organizer imam [--execute --network testnet]
# a later run's campaigns: name the logged run
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts \
  --unlist-old --from-run spread-458532a9 --organizer imam [--execute --network testnet]
```

- **Assignment** (`assignOrganizers` over the `--only` selection): causes are ordered by their occurrence within their
  category (every category's first cause, then every second), then cut into shares as even as possible in listed order,
  larger shares first (24 → 5,5,5,5,4; 12 → 3,3,2,2,2). A share left with both causes of a category is fixed by a swap
  when one exists. `--limit` never moves a cause to another organizer; changing `--only` changes the assignment and,
  with `--fresh`, the derived run id.
- **Photos**: every cause uploads its `photos` (Gemini concept photos in `photos/<slug>-{1,2,3}.jpg`, 1500x1000 JPEG
  ≤ 400 KB, each with alt text ending "AI concept scene."); the first is the cover. The pack refuses a cause without
  them. The dry run runs the app's own upload tickets (type and size limits) and media finalize (signature check, sharp
  re-encode). Cause metadata has no alt field, so alt text stays in the pack. 12 causes had photos on 2026-12-04; the
  other 12 got them on 2026-12-07: six from the organizer-history Gemini set (`feat/cause-seed-pack`) and six re-encoded
  (1500x1000 JPEG) from the generated scenes in `public/circles/generated/`.
- **Organizers** are each resolved exactly as before (registry `resolve`/`username_of` → one `public.wallets` row →
  non-anonymous auth user → custodial key opens to that wallet), all of them before any write; the payout username
  of each cause is its organizer. Execute refuses if any organizer is short of XLM, unless `--friendbot-if-needed`
  is passed (Testnet Friendbot, which only funds accounts that do not exist yet).
- **Runs**: `seed-log.json` is schema 2. A schema-1 log (the 2026-12-03 run, @imam, v2-6..v2-29) reads as run `first`.
  Entries are keyed by (run, organizer, slug) and record the organizer and wallet. Without `--fresh` the old rule holds
  (a same-title cause this organizer published is skipped). With `--fresh` the run id is `--run-id` or
  `spread-<hash of the organizer list>`, so rerunning the same command resumes it: only draft rows that this run logged
  are skipped, reconciled or resumed, and a cause an earlier run published (e.g. @imam's) is created again as a new
  campaign. A same-title campaign that no publication row explains still stops the run.
- **`--unlist-old [--from-run <runId>] --organizer <u>`** takes every campaign id one logged run (`--from-run`, default
  `first`; a run id the log does not hold is refused) recorded for that organizer, reads each on chain,
  skips the ones already unlisted (or Released/Closed, or created by another wallet), and calls
  `causeV2PrepareManageAction(id, "unlist", true)` → `causeV2ConfirmManageAction` from `app/cause-v2-actions.ts`
  (the Settings toggle's path, which also records `cause_campaign_v2_operations`), signed by that organizer's custodial
  key. The dry run runs the same prepare step against an in-memory store and shows the exact `set_unlisted(id, true)`
  call. Results go to `unlists` in the log.

Execute creates causes one at a time (default 15 s apart), records each step in `seed-log.json`, and
stops at the first error. Reruns skip causes this organizer already published (matched by title),
reconcile a submitted launch by its transaction hash (never resubmitting), resume an unfinished seed
draft, and stop if a same-title campaign exists on chain without a publication row.

### USDC: the 12 photo causes on v3, and the XLM copies (DESIGN.md PR-16, 2026-12-07)

Creating on v3 is closed: since 20 Dec 2026 the app puts new USDC causes on the split-claims contract (route prefix
`v4`) and refuses a new v3 draft, so this run now stops at "Save draft". Hiding or relisting the XLM copies still works.

```bash
# dry run (read-only Testnet: registry, balances, USDC trustlines; with the service-role env also custody and photo state)
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --deployment v3
# execute: 12 creates on the USDC deployment, one per organizer
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts --deployment v3 --execute --network testnet
# after the flip has been stable for 72 h: hide the XLM copies v2-42..66; --relist-xlm-copies is the rollback
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-v2.mts \
  --unlist-xlm-copies [--execute --network testnet --flipped-at <ISO time of the switch to default>]
```

- **Causes and organizers** (owner, 2026-12-07): only the 12 causes of `USDC_ORGANIZERS`, each created once by the simulation
  account that organizes its v2-55..66 XLM copy (`USDC_ORGANIZERS` in `plan.ts`). No `--organizers`, `--fresh` or
  `--run-id`: the run id is `usdc-<hash of the cause → organizer list>`, so rerunning the same command resumes it.
- **The app picks v3.** The runner sets `SALAPI_USDC_ROLLOUT=preview` and adds the organizers' user ids to
  `SALAPI_USDC_ROLLOUT_OWNERS` in its own process only (`enterUsdcPreview`); Production's switch is untouched, so the v3
  causes stay unlisted until the flip. Every step names the v3 contract, and the app itself refuses a v3 draft for an
  account outside the preview. Goals are exact USDC units (cents x 100,000), no quote; metadata goes to
  `/api/public/cause-campaign-v3/metadata/`. Execute verifies each campaign's goal on chain after it confirms.
- **Preflight** prints each organizer's photo state (custom photo, Google photo or initials, from the app's own
  `accountPhotoSource`; never a generated image) and USDC trustline. A missing trustline blocks only a later release.
  Creates still cost Testnet XLM fees; the estimate uses Cause v2's recent creates while v3 has none.
- **Stories only on Cause v2** (fresh start, owner, 2026-12-07): `USDC_EXTRA_ORGANIZERS` in `plan.ts` lists the
  other causes that get a v3 copy, with their photos (`surabaya-river-cleanup`, the story of v2-54). Each runs
  only when `--only` names it (`--deployment v3 --only surabaya-river-cleanup`), as its own `usdc-<hash>` run, so the
  12-cause run `usdc-9ab022f2` keeps its selection and still reads as done.
- **Fresh copies at 0** (owner, 2026-12-07): `--deployment v3 --only <slug,slug> --fresh` creates those causes again on
  v3 (same pack story, photos, category and fixed organizer) as run `usdc-fresh-<hash>` (or `--run-id`); rerunning it
  resumes that run. `--fresh` needs `--only`. Without `--fresh`, a cause its organizer already has on v3 is skipped
  whatever run published it, so an `--only` subset can no longer duplicate a published cause.
- **`--unlist-v3 v3-1,v3-12`** (rollback `--relist-v3`): `set_unlisted` on those v3 campaigns through the Settings path,
  each signed by the organizer `seed-log-usdc.json` recorded for it after checking the on-chain creator; an id no seed
  run published is refused. Donations stay refundable on unlisted causes. Log: `v3-visibility-log.json` (git-ignored).
- **`--owner-waived-72h`**: with `--unlist-xlm-copies --execute`, unlists before the 72 h when the owner chose to;
  `--flipped-at` is still required and the waiver is written to each log entry.
- **Logs**: `seed-log-usdc.json` (v3 runs) and `xlm-copies-log.json` (unlist/relist), both git-ignored like `seed-log.json`.
- **XLM copies** (`XLM_COPIES`): v2-42..66, the 25 XLM seed causes still listed on 2026-12-07 (v2-6..41 were unlisted on
  2026-12-04). Each is changed through the Settings path (`causeV2PrepareManageAction("v2-<id>", "unlist", value)` →
  confirm), signed by the account that created it, after checking the on-chain creator. Released or Closed ones are
  skipped. Refund, release and proof keep working on unlisted causes.

## Env for `--execute` (names only; read from process env, never printed)

Required: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WALLET_ENC_KEY`, `COINGECKO_DEMO_API_KEY`.
Optional: `NEXT_PUBLIC_SITE_URL` (default `https://salapi.app`; must match the origin Production uses in
metadata URIs, which execute checks against existing campaigns), `STELLAR_RPC_URL` (must report the
Testnet passphrase). `NEXT_PUBLIC_LOCAL_PREVIEW` must not be `1`. The contract is pinned to
`CONTRACTS.causeCampaignV2` in `lib/server/stellar.ts`; no env can change it.

## Organizer prerequisites (verified in code)

- The username is registered in the Testnet registry, and `resolve(username)` and `username_of(wallet)` agree.
- Exactly one `public.wallets` row has that `public_key`; its `user_id` is a non-anonymous `auth.users`
  account; `secret_cipher` decrypts with `WALLET_ENC_KEY` to that same key (checked before any write).
- The wallet exists on Testnet with enough XLM (execute refuses below 2 x the estimated fees + 2 XLM; it never uses Friendbot).
- KYC is not needed to create. It applies at payout (identity check pass or the Testnet waiver).

Execute reads `wallets` (by `public_key`, then `user_id`), `auth.users` (by id) and the organizer's
`cause_campaign_v2_drafts` rows. It writes what `/create` writes: `cause_campaign_v2_drafts` rows and
objects in `cause-campaign-v1-media` (`drafts/...` staging, then `public/<draftId>/...`), and one
`create` transaction per cause, signed with the organizer's custodial key.

## What differs from a browser launch, and what blocks scripting

- Every create server action needs the organizer's Supabase cookie session (`getConfirmationWallet` →
  `readAccountWallet`, `getAuthenticatedSigner`). A script cannot have one without the user's sign-in, so
  the runner replaces those identity modules: it resolves the organizer by username and signs with the
  custodial key, which needs the service-role key and `WALLET_ENC_KEY`. This acts as the custodian on
  the organizer's behalf (approved for @imam).
- Confirmation intents stay in the process. `wallet_confirmation_intents` gets no rows.
- The pipeline needs at least 3 photos per cause (`MIN_PHOTOS`), so each cause has a cover and two gallery images.
- The payout username must be the organizer's own, so every cause pays out to the organizer's wallet.
  Beneficiary name and kind are metadata only.
- One story language, one category: metadata holds a single `story` and `category`.
- The on-chain summary is the story's first 280 bytes, as in `/create`. It can stop mid-word, so each story opens with its summary sentence.
- No beneficiary proof files are uploaded (they are optional). Inventing letters or ID papers would be fabricated records.
- No rate limit or per-owner draft limit applies to this path (no DB trigger; HTTP proxy limits are not involved).
- An interrupted run leaves an unfinished draft, which `/create` offers to resume for that organizer.
  Rerun the script rather than finishing it by hand.
