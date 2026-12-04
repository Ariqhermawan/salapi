# CoinGecko market-reference display

## Scope and evidence boundaries

The wallet still holds native Stellar Testnet XLM. A dollar estimate based on
mainnet market prices does not make Testnet tokens redeemable, add a USDC
trustline, or convert XLM to USDC. USDC is a price reference only.

The server wallet DTO includes the confirmed native balance as an exact integer
`nativeStroops` string. Home, the legacy wallet, the faucet balance and the
withdrawal sandbox multiply that amount by CoinGecko's current fiat quote for
display only. USD, PHP, IDR and VND use provider quotes, not fixed exchange rates.
The estimate is approximate; exact XLM remains visible in its details.

Transfer, D3/D4 and Arisan amount conversion and signing are unchanged. Their
existing fixed demo conversion is **not** a CoinGecko execution quote. Send
explicitly warns about this before confirmation. The withdrawal sandbox shows
its separate fixed demo form limit and does not transfer tokens or fiat.
Historical receipts and fictional Circles fixtures are not repriced as real
payments.

## Configuration

Set `COINGECKO_DEMO_API_KEY` in the server environment. For local work, use the
ignored `web/.env.local` file. Never use a `NEXT_PUBLIC_` prefix, a client-side
provider request, a URL query containing the key, or a committed credential.
Restart the local server after changing the environment.

For Vercel, configure the secret separately in the intended Preview or
Production environment and redeploy that environment after authorization.
Git push does not copy a local `.env.local` file to Vercel. Do not alter wallet
encryption keys, Supabase wallet rows, contract IDs, or local-preview flags as
part of configuring the price key.

The server calls the official Demo `/simple/price` endpoint with the
`x-cg-demo-api-key` header. Asset IDs are `stellar` and `usd-coin`, currencies are
`usd,php,idr,vnd`, and each quote includes its provider update timestamp.
`GET /api/market-prices` exposes validated prices and timestamps only. It is
read-only, unauthenticated and never returns credentials or wallet information.

## Refresh, expiry and quota

One app-level provider shares a quote across wallet widgets. It checks every
60 seconds while the app is visible, pauses polling in hidden tabs and refreshes
on return. There is no websocket and no guarantee of receiving every price tick.
The server deduplicates in-flight requests, holds a quote for up to 60 seconds
and uses Next's shared upstream data cache. Caller request/body reading is
bounded to four seconds and 16 KiB. Next's internal background revalidation is
not covered by that caller timeout. Failed requests have a 60-second retry
backoff.

A quote older than two minutes is labelled stale. After a failed refresh, a
previous valid quote is immediately labelled stale. A quote older than five
minutes is removed and the UI shows unavailable, not a made-up zero or a fixed
price fallback. Quote validation rejects missing assets/currencies, nonpositive
prices, malformed timestamps and excessive future skew. Age always counts from
CoinGecko's own `last_updated_at`, never from when Salapi fetched the quote.

### Why a cached quote can arrive stale, and what the server does about it

The quote passes through several caches, and their ages add up: CoinGecko's
own update lag, Next's data cache (`revalidate: 60`), the server instance's held
copy, Vercel's edge (5 s, plus 5 s while it refreshes) and the browser's poll.
Next's data cache does **not** wait for fresh data when its copy has expired.
During a request it answers at once with the expired copy and refreshes it in
the background (stale-while-revalidate). After two to five idle minutes that
copy is already older than the two-minute fresh window. Before this fix, only
copies older than five minutes were bypassed, so the server stamped a new fetch
time on a 230-second-old quote, kept answering "stale" for a minute, and Send
kept "Review transfer" disabled with "The CoinGecko quote is stale".

Current behaviour:

- **Aged data-cache copy.** When the cached read returns a structurally valid
  quote that is due for renewal (100 seconds old, 20 seconds before the stale
  label, or older, up to and past expiry), the server makes one uncached
  (`cache: "no-store"`) read within the same four-second deadline and shared
  in-flight request. Each server instance makes at most one such read a
  minute. The threshold is the renewal point, not the stale label, because
  CoinGecko documents a 60-second cache for the Demo `/simple/price`: its
  answer can be 40 to 70 seconds old when Next stores it, so rereads of that
  entry at 100, 110 and 120 seconds all return the same copy, and nothing else
  would renew it before it turned stale. Malformed data, future timestamps,
  HTTP errors and timeouts never trigger it. An uncached read does not write
  Next's data cache; the background revalidation that Next started does.
- **Failed uncached read.** If that uncached read fails (a 429, a network
  error, the four-second deadline), the server answers with the valid copy the
  data cache returned, labelled by its own age (stale past two minutes), rather
  than unavailable on an instance that holds nothing yet. It then backs off for
  a minute like any other provider failure.
- **No downgrade.** Caches answer out of order. On the server and in the
  browser, a quote priced earlier never replaces a newer one that is held.
  The one exception: an older quote that is still fresh may replace a newer
  one that is labelled stale only because a refresh failed. If an expired copy
  arrives after this minute's uncached read was already used, the server keeps
  its held quote and does not label it as a failure.
- **Renewal before the label.** The server reads again 20 seconds before its
  held quote would turn stale, instead of a full minute after it was fetched.
  These rereads go through the data cache and are never closer together than
  10 seconds. The browser asks again at the same point, and keeps asking while
  its quote is stale, at most once every 10 seconds and never from a hidden
  tab. Those requests spend no credit of their own: the server limits what
  reaches CoinGecko (data-cache rereads no closer than 10 seconds, at most one
  uncached read a minute per instance, a minute's backoff after a failure). An
  unavailable quote waits for the next minute's poll or a manual refresh.
- **Manual refresh (`?refresh=1`, "Refresh quote", donation and launch server
  actions).** If this instance already holds a fresh quote with more than 20
  seconds to spare, it is returned without using a credit. Otherwise the
  server makes an uncached read, at most one every 10 seconds per instance. A
  manual refresh that arrives while an automatic read is in flight waits for
  that read, then makes its own uncached read if the result was not fresh. The
  browser does the same with a refresh tapped during a poll.

Credits: cached reads cost nothing upstream. Next's background revalidation
uses up to one credit a minute while the app is in use, as before. The
uncached read adds at most one credit a minute per active instance, and under
CoinGecko's 60-second Demo cache it is used in steady use, not only after idle
minutes. A 30-minute simulation of one browser polling continuously (the real
server module and browser provider, Next's stale-while-revalidate, CoinGecko
updating every 60 seconds with 0 to 10 seconds of lag) measured about 1.4
credits a minute in total with one instance and about 1.7 with three instances
behind the 5-second edge copy, with the quote never labelled stale. Before
these changes it used about 1.0 credit a minute but showed the stale label for
roughly 40% of the time. That stays far below the 100 requests/minute limit, but
it is more than one credit a minute of continuous use.

The free Demo account has 10,000 monthly credits and 100 requests/minute as
verified during setup. An uninterrupted global request every minute would need
43,200 requests in 30 days, even before retries, aged-copy bypasses or
multi-instance cache misses.
The current cache is **not a distributed monthly quota limiter**. For low-traffic
testing, watch usage in the CoinGecko dashboard. Before promising continuous
production availability, choose a longer shared refresh interval and expiry
policy, add a centrally enforced quota/cache, or approve a sufficient paid plan.
No paid plan or automatic paid upgrade is configured here. Provider limits or
failures degrade to stale/unavailable display without blocking transaction rails.

Visible linked attribution next to the price follows CoinGecko's attribution
guide. Do not remove it or imply endorsement.

## Historic XLM values in Activity (USDC migration PR-13)

Once the USDC rollout phase is `default` (`SALAPI_USDC_ROLLOUT=default`), an XLM
row in Activity, its receipt and its transfer poster show the dollars **at the
transaction time**, never today's quote: `≈ $1.23` over `12.35 XLM`, with the
receipt line "Value on Dec 3, 2026 · CoinGecko". In `off` and `preview` nothing
changes and nothing is read. The price comes from, in order:

1. Salapi's own receipt for that transaction (Cause v1/v2 donations keep
   `amountUsd` and `quoteUsdPerXlm`);
2. `market_price_history`: one row per UTC hour, the earliest CoinGecko
   `coins/stellar/market_chart/range` point inside that hour;
3. otherwise XLM only, with no `$`.

The conversion is stroops × the stored `numeric` price in bigint math
(`web/lib/market-price-history.ts`, on the money-path inventory).

Filling the table:

- **Daily cron** `GET /api/cron/market-price-history` (bearer `CRON_SECRET`),
  run by `.github/workflows/market-price-history.yml` at 00:40 WIB. Each run
  reads the last two days, then at most two older incomplete windows of the
  readable year (the Demo plan reads 365 days), so an empty table completes in
  a few days for a handful of credits a day. Without the GitHub cron secret the
  workflow skips with a notice; when the server answers `not-configured` (no
  `CRON_SECRET`, `COINGECKO_DEMO_API_KEY` or Supabase service role) it fails red.
- **Lazy fill**: an Activity page whose rows of the **last 48 hours** miss an
  hour schedules one fill in `after()`, outside the request; those rows show XLM
  only until it lands. Older hours are left to the cron. A provider answer is
  final for every hour it covered, so an hour CoinGecko skipped is never asked
  for again (at most once per server instance); only a failed request, or an
  hour still running when asked, is retried after ten minutes. At most one fill
  a minute per instance.
- Every provider request covers a window of **90 days or less**, because the
  range endpoint answers daily points for longer ranges. A stored hour is never
  rewritten.

After the flip, addendum PR-19 removes CoinGecko. **Check before removal:** run
the workflow (or wait for its daily run) until the cron answers
`"ok": true, "backlog": 0`. `backlog` counts the older 90-day windows of the
readable year that were not yet stored when the run started, and each run fills
two of them, so an empty table reaches `backlog: 0` in a few days. The workflow
prints it as a notice and fails red when the server answers `not-configured`.
From then on historic XLM Activity rows are read from the table; the read path
needs only Supabase, the fill does nothing without the key, and an hour that was
never priced shows XLM only. Do not drop the table after that.

These hourly prices value single Activity movements only. Totals do not use
them: an archive cause, the archive vault pool, organizer totals and the landing
show "≈ $" only under [C22], when every confirmed donation to that cause has a
receipt quote and nothing was refunded (Σ receipt `amountUsd` × net/gross), and
XLM with two decimals otherwise.

## Verification

Run all unit tests, typecheck, lint, the exact-money guard and the production
build. The market-price unit suites exercise normalization, expiry, deduplication,
timeouts, failure retention and credential omission. They also use a fake fetch
that returns an aged data-cache body (230 s, as seen in production) to check the
uncached recovery, the once-a-minute limit, renewal timing (including a copy that
reaches renewal inside the data cache's minute), the fallback to the aged copy when
the uncached read fails, renewal while stale and that an older answer never
replaces a newer quote, on the server and in the browser provider
(`npm run test:market`). Browser pricing tests use
clearly isolated wallet/price fixtures. They prove rendered state and refresh
behavior, not deployed Gmail login, real wallet funding or on-chain execution.

With an authorized configured local/Preview server, request
`/api/market-prices` without mocking it. Confirm a valid source, asset prices and
timestamps. Check that browser responses, logs and client bundles do not contain
the API key. Then verify one confirmed QA wallet balance against Horizon and
compare its exact XLM times the provider price. Do not fund or transact another
user's wallet just to test this display.

### Local candidate verification recorded during implementation

- 931/931 unit tests passed; typecheck, lint, money-path guard (including its
  seeded violation check), diff check and production build passed.
- 137 browser tests passed; two opt-in live contract tests were skipped. The
  eight pricing scenarios used synthetic balances and quotes, verified the
  actual unfunded runtime's wallet failure before substitution, and blocked
  all mutation requests. These are not native Android or live-user E2E proof.
- The actual keyed CoinGecko endpoint returned fresh XLM/USDC quotes for all
  four supported currencies after the expired-cache recovery fix. Concurrent
  GET responses matched; credentials were absent from JSON/headers; POST was
  rejected with 405. The configured key was absent from client static bundles.
- No Gmail QA login, wallet funding, token transfer, GitHub push, Vercel
  environment update, or deployment was performed for this pricing check.

## Official references

- Simple price API: https://docs.coingecko.com/demo/reference/simple-price
- Pricing and Demo limits: https://www.coingecko.com/en/api/pricing
- Attribution: https://brand.coingecko.com/resources/attribution-guide
