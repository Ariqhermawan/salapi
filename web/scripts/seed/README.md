# Cause v2 seed pack (Stellar Testnet)

24 fictional example causes (2 per create-wizard category) for the Cause v2 catalog, with code-drawn
covers and a runner that creates them through the app's own `/create` pipeline. People and organizations
are invented; places are real. Nothing is appended to the stories (owner decision, 2026-12-03).

| File | What it is |
|---|---|
| `causes.json` | The pack: title, category, one-line summary, story, beneficiary, location, USD goal and budget, funding days, organizer fee, recurring stages, images |
| `cause-pack.ts` | Pack rules (wizard, draft validator and contract limits) and the exact `/create` draft form for a cause |
| `art.ts`, `covers.ts` | SVG primitives and one three-frame scene per cause (cover, what the money buys, result) |
| `render-covers.mts` | Renders the scenes to `covers/<slug>-{1,2,3}.webp` (1500 x 1000) with sharp; `--check` detects drift; `--contact-sheet <png>` |
| `app-modules.ts` | Loads `app/` and `lib/` modules into Node with only named modules replaced |
| `identity.ts` | The replaced request identity, in-process single-use intents: one fixed organizer (`createSeedIdentity`), or a switchable actor (`createSwitchableSeedIdentity` + `withActor`) so one loader acts as any resolved account |
| `memory-supabase.ts` | In-memory Supabase used by the dry run and tests |
| `photos/` | Gemini concept photos (final exports, retouches included) for the 12 causes that have them |
| `plan.ts` | Pure rules: organizer assignment, the seed log (schema 2, run ids), skip sets, the unlist plan |
| `../seed-cause-v2.mts` | The pack runner |
| `history-plan.json`, `history.ts`, `read-only-supabase.ts`, `history-photos/` | The organizer-history plan, its pure rules (guards, schedule, closer math, image and lock rules), the dry run's read-only Supabase view, and the history images |
| `../seed-cause-history.mts` | The organizer-history runner (see "Organizer history" below) |

Tests: `npm run test:cause-seed` (pack rules, images, the dry-run argument builder, catalog acceptance, idempotency,
organizer assignment, log migration, unlist planning, and the organizer-history plan, guards, schedule, money, images,
lock, switchable identity and the app actions it drives).

## Commands (run from `web/`)

```bash
node --experimental-strip-types scripts/seed/render-covers.mts --contact-sheet <dir>/contact-sheet.png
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
- **Photos**: a cause with `photos` (Gemini concept photos in `photos/<slug>-{1,2,3}.jpg`, 1500x1000 JPEG ≤ 400 KB,
  each with alt text ending "AI concept scene.") uploads those instead of its drawn covers; the first is the cover.
  The dry run runs the app's own upload tickets (type and size limits) and media finalize (signature check, sharp
  re-encode). Cause metadata has no alt field, so alt text stays in the pack. 12 causes have photos (2026-12-04).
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
- KYC is not needed to create. It applies at payout (Sumsub pass or the Testnet waiver).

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

## Organizer history (`seed-cause-history.mts`, 2026-12-05)

Gives each of the six seed organizers (synthetic simulation accounts: @intanlestari, @rizkymaulana, @ekofirmanto,
@francissantiago, @angelamercado, @mikaelareyes) one finished one-time cause, made only through the app's own actions
and signed by the synthetic account that acts. Owner decision of 4 Dec 2026: 6 causes, 1 per organizer; the 12 live
causes v2-42..v2-53 are never touched.

| Cause (pack slug) | Organizer | Wave | Donations | Raters (stars) |
|---|---|---|---:|---|
| surabaya-river-cleanup | @ekofirmanto | canary | 8 | 5, 5, 5 |
| bandung-home-compost | @intanlestari | A | 10 | 5, 5, 4 |
| gianyar-dog-sterilisation | @rizkymaulana | A | 13 | 5, 4, 4 |
| mandaue-rescued-cats | @francissantiago | A | 10 | 5, 4, 5 |
| gialam-ceramics-studio | @angelamercado | A | 17 | 4, 5, 3 |
| bentre-rainwater-jars | @mikaelareyes | A | 18 | 5, 4, 5 |

What a cause goes through, each step an app action as the account named:

1. **create** (organizer): the `/create` pipeline of the pack runner (`prepareCause` → `causeV2ConfirmPublish`), with the
   narrator edits of `history-plan.json` applied to the pack story (gianyar, gialam, bentre) and the three photos from
   `history-photos/`.
2. **donate** (other synthetic accounts): `causeV2PrepareDonation(id, usd)` → `causeV2ConfirmDonation(intent, show)`.
   The three raters give first; the others only once all three raters' contributions are on chain; the closer last.
   The closer's USD is computed right before signing from the chain's remaining net and a fresh quote (whole dollars
   plus a 1% margin, at least $1); a closer whose prepared net falls short is cancelled (`causeV2CancelDonation`) and
   prepared again. When the closer would pass its cap, it gives what the cap allows and a fallback closer (region list,
   those who have not given to the cause first) finishes the close.
3. **proof** (organizer): `causeV2PrepareProof(id, note, File)` → `causeV2ConfirmProof`. The note is sent exactly as
   written in the plan (owner decision 2026-12-05: no AI-image label). A retry after an abandoned prepare uses a
   re-encoding of the same image whose sha256 no earlier proof row of the stage used (the row is unique on its metadata
   hash).
4. **rate + comment** (the three raters): `causeV2PrepareRating(id, stars)` → `causeV2ConfirmRating`, then the written
   comment through `causeV2SaveReview(hash, text)` in the same session (the app accepts it for 24 h). A confirmed rating
   without its comment gets a `comment` step (`causeV2ReadReviewOpening` → save).
5. **release** (organizer): `causeV2PrepareRelease(id, true)` → `causeV2ConfirmRelease` (`release_testnet`; refused if the
   prepare did not pick the Testnet waiver).
6. **follow** (synthetic accounts): `setOrganizerFollowing(organizerWallet, true)` (PR #208's action; rate-limited in the
   database). Raters follow after the approval, other donors after the close, the rest after the release.

### Commands (run from `web/`)

```bash
# offline: plan checks and the projected schedule, no network at all
node --experimental-strip-types scripts/seed-cause-history.mts --offline [--start 2026-12-08T09:00:00+07:00]
# read-only Testnet dry run: every account resolved (registry, one wallet row, non-anonymous, app_metadata.synthetic,
# custody key opens), balances, the Production quote, the live causes' state, images, the app's draft validator,
# comment and follow actions in memory, and a captured donate prepare on v2-31 (nothing signed or sent)
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-history.mts [--start <ISO>]
# execute what is due now, one step at a time, then stop; --watch keeps running and sleeps until the next step
NEXT_PUBLIC_SITE_URL=https://salapi.app node --env-file=<path> --experimental-strip-types scripts/seed-cause-history.mts --execute --network testnet [--watch] [--wave canary] [--limit N]
```

Other flags: `--phase create,fund,proof,rate,release,follow`, `--only <slug,…>`, `--skip <slug:donate:user,…>` (a
non-rater donation the operator gives up on), `--delay-ms` (≥ 10 s), `--max-hours` (with `--watch`), `--json` (dry run),
`--compressed` (dry-run projection only; refused with `--execute`), `--clear-stale-lock`.

### Schedule (chain-anchored, CRITIQUE C5)

Every time is computed from a chain time, so a crash, a reboot or a later session keeps the calendar. Times outside
07:00-22:00 Asia/Jakarta move to the next morning.

- **D0** canary create; rater gifts at created_at + 20/45/75 min; the others spread over + 110-420 min; the closer at
  about + 450 min.
- **D1** canary proof at close + 16-18 h. Wave A starts a day after the canary began and only once the canary's proof is
  on chain (≥ 20 min after it), 35 min apart; its gifts follow the same offsets.
- **D2** canary ratings at proof + 24 h, + 25.5 h and + 27 h (each with its comment), release at approval + 75-130 min;
  wave A proofs.
- **D3** wave A ratings and releases. Follows trail into D4.

Every step stays far inside the contract windows (proof ≤ 7 days after the close, ratings ≤ 7 days after the proof,
payout ≤ 30 days after approval); the runner prints a warning for any open step with less than 48 h left.

### Guards and resume

- **Live causes:** every action on v2-42..v2-53 is refused, prepare-only captures included (pure function, unit-tested;
  a history cause that somehow resolved to one of those ids is blocked at every step). Proof, rate, comment and release
  run only on campaigns this history created (the organizer's own publication row for the cause's title).
- **Images:** a cause starts only when its three photos and its proof image are in `history-photos/` as 1500x1000 JPEGs
  of at most 400 KB (`<slug>-{1,2,3}.jpg`, `<slug>-proof.jpg`). There is no fallback to drawn covers. Alt text for the
  photos is in `history-plan.json`; check it against the final image.
- **Accounts:** execute resolves every account first (registry, one wallet row, non-anonymous user with
  `app_metadata.synthetic === true`, custodial key opens to the wallet) and refuses if any fails. It also refuses while
  `SALAPI_USDC_ROLLOUT` is not off or the Testnet KYC waiver is disabled.
- **Money:** no account gives more than 45% of the balance it started the history with (organizers 25%) or keeps less
  than 500 XLM; the check runs before every gift, with the real prepared amount and fee.
- **Resume from the chain:** done means `contribution(id, donor).amount > 0` (a gift), `funding_closed_at` (the close),
  the stage proof hash (proof), `rating(id, 0, donor)` (a rating), a `cause_v2_reviews` row (a comment), `released`
  (release) and an `organizer_follows` row (a follow). Before an account's next step its submitting/pending operations on
  history causes are reconciled with `causeV2CheckOperation` (never resubmitted).
- **One runner at a time:** `history-run.lock` (exclusive create). A lock left by a dead runner is removed only with
  `--clear-stale-lock`. No unattended scheduler.
- **Log:** `history-log.json` (audit trail, written atomically; resume never depends on it). The lock and the log are
  git-ignored, like `seed-log.json`.
