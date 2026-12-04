import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import {
  QUOTE_REFRESH_MS, QUOTE_MAX_AGE_MS, validateMarketPrices, formatMarketValue,
  marketCurrency, type MarketPriceResult,
} from "../lib/market-prices.ts";
import * as market from "../lib/market-prices.ts";

const baseTime = Math.floor(Date.now() / 1000) * 1000;
const fakeKey = "isolated-demo-key-not-a-credential";
function quote(time = baseTime): MarketPriceResult {
  return { status: "fresh", source: "CoinGecko", fetchedAt: time / 1000,
    assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5200 }, updatedAt: time / 1000 },
      usdc: { prices: { usd: 0.999, php: 55, idr: 16000, vnd: 26000 }, updatedAt: time / 1000 },
    } };
}
function providerBody(time = baseTime) {
  const q = quote(time);
  assert.notEqual(q.status, "unavailable");
  if (q.status === "unavailable") throw new Error("Fixture is invalid");
  return { stellar: { ...q.assets.xlm.prices, last_updated_at: q.assets.xlm.updatedAt },
    "usd-coin": { ...q.assets.usdc.prices, last_updated_at: q.assets.usdc.updatedAt } };
}
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status }); }
function compile(path: string) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
type ResponseFixture = Response | Error | "hang" | "body-hang";
function service(options: { responses?: ResponseFixture[]; key?: string; preview?: boolean; immediateTimeout?: boolean; timeoutOnRecovery?: boolean } = {}) {
  let now = baseTime;
  const env: Record<string, string | undefined> = { COINGECKO_DEMO_API_KEY: options.key ?? fakeKey };
  const queue = [...options.responses ?? []];
  const calls: { url: string; options: RequestInit & { next?: { revalidate: number } } }[] = [];
  const deadlines: number[] = [];
  let cleared = 0;
  let expire: (() => void) | undefined;
  const sandboxModule = { exports: {} as { getMarketPrices(options?: { forceRefresh?: boolean }): Promise<MarketPriceResult> } };
  runInNewContext(compile("../lib/server/marketPrices.ts"), {
    module: sandboxModule, exports: sandboxModule.exports, process: { env }, AbortController, TextDecoder,
    Date: class extends Date { static now() { return now; } },
    setTimeout: (callback: () => void, delay: number) => {
      deadlines.push(delay);
      expire = callback;
      if (options.immediateTimeout) { queueMicrotask(callback); return 1; }
      return setTimeout(callback, delay);
    },
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => { cleared++; clearTimeout(timer); },
    fetch: async (url: string, fetchOptions: RequestInit & { next?: { revalidate: number } }) => {
      calls.push({ url, options: fetchOptions });
      if (options.timeoutOnRecovery && calls.length === 2) queueMicrotask(() => expire?.());
      assert.equal(new URL(url).origin, "https://api.coingecko.com");
      assert.equal(fetchOptions.redirect, "error");
      if (fetchOptions.cache === "no-store") assert.equal(fetchOptions.next, undefined);
      else { assert.equal(fetchOptions.cache, undefined); assert.equal(fetchOptions.next?.revalidate, 60); }
      assert.ok(fetchOptions.signal);
      assert.ok(queue.length, "No undeclared provider request may run");
      const item = queue.shift()!;
      if (item instanceof Error) throw item;
      if (item === "hang") return new Promise<Response>(() => {});
      if (item === "body-hang") return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          const fail = () => controller.error(new Error("Isolated aborted body"));
          if (fetchOptions.signal!.aborted) fail();
          else fetchOptions.signal!.addEventListener("abort", fail, { once: true });
        },
      }));
      return item;
    },
    require: (name: string) => {
      if (name === "server-only") return {};
      if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
      if (name === "@/lib/market-prices") return { ...market,
        validateMarketPrices: (value: unknown, current = now) => validateMarketPrices(value, current) };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return { api: sandboxModule.exports, calls, env, deadlines, get cleared() { return cleared; },
    advance(ms: number) { now += ms; }, setTime(value: number) { now = value; } };
}

test("quote parser copies only public fields and keeps exact CoinGecko USDC price", () => {
  const result = validateMarketPrices({ ...quote(), credential: fakeKey }, baseTime);
  assert.equal(result.status, "fresh");
  assert.ok(!JSON.stringify(result).includes(fakeKey));
  assert.equal(result.assets.usdc.prices.usd, 0.999);
  assert.deepEqual(["en", "tl", "id", "vi"].map(value => marketCurrency(value as "en")), ["usd", "php", "idr", "vnd"]);
});

test("quote freshness follows asset timestamps, preserves failure stale state and expires", () => {
  assert.equal(validateMarketPrices(quote(), baseTime + 120_000).status, "fresh");
  assert.equal(validateMarketPrices(quote(), baseTime + 120_001).status, "stale");
  assert.equal(validateMarketPrices(quote(), baseTime + QUOTE_MAX_AGE_MS).status, "stale");
  assert.equal(validateMarketPrices(quote(), baseTime + QUOTE_MAX_AGE_MS + 1).status, "unavailable");
  assert.equal(validateMarketPrices({ ...quote(), status: "stale" }, baseTime).status, "stale");
  const old = quote();
  if (old.status === "unavailable") throw new Error("Bad fixture");
  old.assets.usdc.updatedAt -= 301;
  assert.equal(validateMarketPrices(old, baseTime).status, "unavailable");
});

test("missing, zero, malformed, negative and future market prices never become a fabricated quote", () => {
  for (const input of [null, [], {}, { ...quote(), source: "Other provider" },
    { ...quote(), fetchedAt: Number.NaN }, { ...quote(), fetchedAt: baseTime / 1000 + 61 }]) {
    assert.equal(validateMarketPrices(input, baseTime).status, "unavailable");
  }
  for (const price of [0, -1, Infinity, Number.NaN, "0.2", null, undefined]) {
    const value = quote();
    if (value.status === "unavailable") throw new Error("Bad fixture");
    (value.assets.xlm.prices as Record<string, unknown>).usd = price;
    assert.equal(validateMarketPrices(value, baseTime).status, "unavailable");
  }
  for (const timestamp of [0, -1, 1.5, baseTime / 1000 + 61]) {
    const value = quote();
    if (value.status === "unavailable") throw new Error("Bad fixture");
    value.assets.xlm.updatedAt = timestamp;
    assert.equal(validateMarketPrices(value, baseTime).status, "unavailable");
  }
});

test("native stroops valuation is display-only, respects true zero and rejects invalid signed/decimal amounts", () => {
  assert.equal(formatMarketValue("1000000000", quote(), "en"), "$20.00");
  assert.equal(formatMarketValue("1000000000", quote(), "tl"), "₱1,100.00");
  assert.equal(formatMarketValue("1000000000", quote(), "id"), "Rp 320.000");
  assert.equal(formatMarketValue("1000000000", quote(), "vi"), "520.000 ₫");
  assert.equal(formatMarketValue("0", quote(), "en"), "$0.00");
  for (const input of ["-1", "01", "1.1", "1e7", "", "9223372036854775808", "9".repeat(200)]) {
    assert.equal(formatMarketValue(input, quote(), "en"), null);
  }
  assert.equal(formatMarketValue("10000000", { status: "unavailable", source: "CoinGecko", reason: "not-configured" }, "en"), null);
});

test("required server key and preview guards prevent all external requests", async () => {
  for (const options of [{ key: "" }, { key: "   " }, { preview: true }]) {
    const fixture = service(options);
    const result = await fixture.api.getMarketPrices();
    assert.equal(result.status, "unavailable");
    if (result.status === "unavailable") assert.equal(result.reason, options.preview ? "preview" : "not-configured");
    assert.equal(fixture.calls.length, 0); assert.equal(fixture.deadlines.length, 0);
  }
});

test("one fixed-host request sends key only in server header and filters untrusted provider extras", async () => {
  const fixture = service({ responses: [json({ ...providerBody(), privateDiagnostics: fakeKey })] });
  const result = await fixture.api.getMarketPrices();
  assert.equal(result.status, "fresh"); assert.equal(fixture.calls.length, 1);
  const call = fixture.calls[0];
  const url = new URL(call.url);
  assert.equal(url.pathname, "/api/v3/simple/price");
  assert.equal(url.searchParams.get("ids"), "stellar,usd-coin");
  assert.equal(url.searchParams.get("vs_currencies"), "usd,php,idr,vnd");
  assert.equal(url.searchParams.get("include_last_updated_at"), "true");
  assert.equal((call.options.headers as Record<string, string>)["x-cg-demo-api-key"], fakeKey);
  assert.ok(!call.url.includes(fakeKey)); assert.ok(!JSON.stringify(result).includes(fakeKey));
  assert.deepEqual(fixture.deadlines, [4000]); assert.equal(fixture.cleared, 1);
});

test("concurrent requests and repeated manual refreshes deduplicate then refresh after60s", async () => {
  const fixture = service({ responses: [json(providerBody()), json(providerBody(baseTime + 60_000))] });
  const results = await Promise.all(Array.from({ length: 15 }, () => fixture.api.getMarketPrices()));
  assert.ok(results.every(result => result.status === "fresh")); assert.equal(fixture.calls.length, 1);
  await fixture.api.getMarketPrices(); fixture.advance(59_999); await fixture.api.getMarketPrices();
  assert.equal(fixture.calls.length, 1);
  fixture.advance(1); assert.equal((await fixture.api.getMarketPrices()).status, "fresh");
  assert.equal(fixture.calls.length, 2); assert.equal(QUOTE_REFRESH_MS, 60_000);
});

test("provider statuses, network errors, malformed/oversized bodies fail neutral and back off", async () => {
  for (const item of [json({}, 401), json({}, 404), json({}, 429), json({}, 503), new Error(fakeKey),
    new Response("invalid-json"), json({ stellar: providerBody().stellar }),
    new Response(" ".repeat(16_385)), new Response("{}", { headers: { "content-length": "200000" } })]) {
    const fixture = service({ responses: [item] });
    const result = await fixture.api.getMarketPrices();
    assert.equal(result.status, "unavailable"); assert.ok(!JSON.stringify(result).includes(fakeKey));
    await fixture.api.getMarketPrices(); assert.equal(fixture.calls.length, 1);
  }
});

test("manual quote retry bypasses automatic cooldown but is limited to one request per 10 seconds", async () => {
  const fixture = service({ responses: [json({}, 503), json(providerBody()), json(providerBody(baseTime + 20_000))] });
  assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
  fixture.advance(1_000);
  assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
  assert.equal(fixture.calls.length, 1, "Automatic requests honor the 60-second backoff");

  assert.equal((await fixture.api.getMarketPrices({ forceRefresh: true })).status, "fresh");
  assert.equal(fixture.calls.length, 2, "A user-requested retry bypasses the automatic backoff");
  assert.equal(fixture.calls[1].options.cache, "no-store", "A manual retry bypasses the framework's HTTP quote cache too");
  assert.equal(fixture.calls[1].options.next, undefined);
  fixture.advance(1_000);
  assert.equal((await fixture.api.getMarketPrices({ forceRefresh: true })).status, "fresh");
  assert.equal(fixture.calls.length, 2, "Repeated clicks cannot trigger another provider request during cooldown");
  fixture.advance(9_000);
  assert.equal((await fixture.api.getMarketPrices({ forceRefresh: true })).status, "fresh");
  assert.equal(fixture.calls.length, 2, "A quote that is already fresh here, with time to spare, spends no credit");
  fixture.advance(90_000);
  assert.equal((await fixture.api.getMarketPrices({ forceRefresh: true })).status, "fresh");
  assert.equal(fixture.calls.length, 3, "A quote due for renewal gets a new uncached read");
  assert.equal(fixture.calls[2].options.cache, "no-store");
});

test("a manual refresh that joins an automatic read still reads uncached when that read was not fresh", async () => {
  // Next's copy and CoinGecko itself are 200 s behind for the automatic read; the user's retry then gets a fresh one.
  const fixture = service({ responses: [json(providerBody(baseTime - 200_000)), json(providerBody(baseTime - 200_000)), json(providerBody())] });
  const automatic = fixture.api.getMarketPrices();
  const manual = fixture.api.getMarketPrices({ forceRefresh: true });
  assert.equal((await automatic).status, "stale");
  assert.equal((await manual).status, "fresh");
  assert.deepEqual(fixture.calls.map(call => call.options.cache ?? "data-cache"), ["data-cache", "no-store", "no-store"]);
  assert.equal((await fixture.api.getMarketPrices()).status, "fresh", "Later automatic callers get the manual read");
  assert.equal(fixture.calls.length, 3);
});

test("an expired successful Next cache body recovers with one bounded no-store request, shared by callers", async () => {
  const fixture = service({ responses: [json(providerBody(baseTime - QUOTE_MAX_AGE_MS - 1000)), json(providerBody())] });
  const results = await Promise.all(Array.from({ length: 12 }, () => fixture.api.getMarketPrices()));
  assert.ok(results.every(result => result.status === "fresh"));
  assert.equal(fixture.calls.length, 2);
  assert.equal(fixture.calls[0].options.next?.revalidate, 60);
  assert.equal(fixture.calls[1].options.cache, "no-store");
  assert.equal(fixture.calls[1].options.next, undefined);
  assert.equal(fixture.calls[0].options.signal, fixture.calls[1].options.signal);
  assert.deepEqual(fixture.deadlines, [4000]);
  await fixture.api.getMarketPrices(); assert.equal(fixture.calls.length, 2);
});

test("expired cache bypass happens at most once and never turns expired or failed provider results into a price", async () => {
  for (const recovery of [json(providerBody(baseTime - QUOTE_MAX_AGE_MS - 1000)), json({}, 429), new Error(fakeKey)]) {
    const fixture = service({ responses: [json(providerBody(baseTime - QUOTE_MAX_AGE_MS - 1000)), recovery] });
    assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
    assert.equal(fixture.calls.length, 2); assert.deepEqual(fixture.deadlines, [4000]);
    await fixture.api.getMarketPrices(); assert.equal(fixture.calls.length, 2);
  }
});

test("expired-cache recovery cannot reset the original deadline for stalled headers or body", async () => {
  for (const response of ["hang", "body-hang"] as const) {
    const fixture = service({ responses: [json(providerBody(baseTime - QUOTE_MAX_AGE_MS - 1000)), response], timeoutOnRecovery: true });
    assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
    assert.equal(fixture.calls.length, 2); assert.deepEqual(fixture.deadlines, [4000]);
    assert.equal(fixture.calls[0].options.signal, fixture.calls[1].options.signal);
    assert.equal(fixture.calls[1].options.signal!.aborted, true); assert.equal(fixture.cleared, 1);
  }
});

test("malformed or future timestamps do not authorize expired-cache bypass", async () => {
  for (const timestamp of [0, -1, 1.5, baseTime / 1000 + 61]) {
    const body = providerBody(baseTime - QUOTE_MAX_AGE_MS - 1000);
    body.stellar.last_updated_at = timestamp;
    const fixture = service({ responses: [json(body)] });
    assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
    assert.equal(fixture.calls.length, 1);
  }
});

test("an aged (stale, not expired) Next cache copy gets one uncached read and the server answers fresh", async () => {
  // Production evidence: the data cache answered with a quote whose provider timestamp was 230 s old. Before this fix
  // only copies older than 5 minutes were bypassed, so the server kept answering "stale" and Send stayed blocked.
  const fixture = service({ responses: [json(providerBody(baseTime - 230_000)), json(providerBody(baseTime - 10_000))] });
  const results = await Promise.all(Array.from({ length: 5 }, () => fixture.api.getMarketPrices()));
  assert.ok(results.every(result => result.status === "fresh"));
  const [first] = results;
  if (first.status === "unavailable") throw new Error("Expected a quote");
  assert.equal(first.assets.xlm.updatedAt, (baseTime - 10_000) / 1000, "The uncached quote is served, not the aged copy");
  assert.equal(fixture.calls.length, 2);
  assert.equal(fixture.calls[0].options.next?.revalidate, 60);
  assert.equal(fixture.calls[1].options.cache, "no-store");
  assert.equal(fixture.calls[0].options.signal, fixture.calls[1].options.signal);
  assert.deepEqual(fixture.deadlines, [4000]);
});

test("a copy not yet due for renewal is used as is, without an uncached read", async () => {
  const fixture = service({ responses: [json(providerBody(baseTime - 99_000))] });
  assert.equal((await fixture.api.getMarketPrices()).status, "fresh");
  assert.equal(fixture.calls.length, 1);
});

test("a copy that reaches renewal inside the data cache's minute gets the uncached read before it turns stale", async () => {
  // CoinGecko's own response can be up to a minute old when Next stores it, so rereads of that entry at 100, 110 and
  // 120 s return the same copy. Waiting for it to pass the 2-minute mark left Send blocked as stale until the next poll.
  for (const storedAge of [40_000, 55_000, 70_000]) {
    const priced = baseTime - storedAge;
    const fixture = service({ responses: [
      json(providerBody(priced)), // stored by Next at this age
      json(providerBody(priced)), // the same copy again at 100 s: due for renewal
      json(providerBody(priced + 90_000)), // the uncached read: CoinGecko's current quote
    ] });
    const xlmTime = (result: MarketPriceResult) => result.status === "unavailable" ? null : result.assets.xlm.updatedAt;
    assert.equal((await fixture.api.getMarketPrices()).status, "fresh");
    fixture.setTime(priced + 99_999); await fixture.api.getMarketPrices();
    assert.equal(fixture.calls.length, 1, `stored at ${storedAge} ms: not read again before renewal is due`);
    fixture.setTime(priced + 100_000); let result = await fixture.api.getMarketPrices();
    assert.deepEqual(fixture.calls.map(call => call.options.cache ?? "data-cache"), ["data-cache", "data-cache", "no-store"]);
    assert.equal(result.status, "fresh"); assert.equal(xlmTime(result), (priced + 90_000) / 1000);
    for (const age of [110_000, 120_000, 130_000]) {
      fixture.setTime(priced + age); result = await fixture.api.getMarketPrices();
      assert.equal(result.status, "fresh", `still fresh at ${age} ms`);
    }
    assert.equal(fixture.calls.length, 3, "The renewed quote is not read again for a while");
  }
});

test("a failed uncached read after a valid aged copy answers that copy, not unavailable, and backs off a minute", async () => {
  // A 429 is realistic once the Demo quota is reached; a cold instance used to answer stale here, not unavailable.
  for (const recovery of [json({}, 429), new Error(fakeKey), "hang"] as const) {
    const fixture = service({ responses: [json(providerBody(baseTime - 230_000)), recovery], timeoutOnRecovery: recovery === "hang" });
    const result = await fixture.api.getMarketPrices();
    assert.ok(!JSON.stringify(result).includes(fakeKey));
    if (result.status === "unavailable") throw new Error("Expected the aged copy, not unavailable");
    assert.equal(result.status, "stale"); assert.equal(result.assets.xlm.updatedAt, (baseTime - 230_000) / 1000);
    assert.equal(fixture.calls.length, 2); assert.deepEqual(fixture.deadlines, [4000]);
    fixture.advance(QUOTE_REFRESH_MS - 1); assert.equal((await fixture.api.getMarketPrices()).status, "stale");
    assert.equal(fixture.calls.length, 2, "Automatic reads back off for the minute after a provider failure");
  }
  // A copy that is due for renewal but still inside the fresh window keeps its own label.
  const due = service({ responses: [json(providerBody(baseTime - 105_000)), json({}, 429)] });
  assert.equal((await due.api.getMarketPrices()).status, "fresh");
  assert.equal(due.calls.length, 2);
});

test("when CoinGecko itself is behind, the uncached quote stays labelled stale and nothing more is requested", async () => {
  const fixture = service({ responses: [json(providerBody(baseTime - 200_000)), json(providerBody(baseTime - 190_000))] });
  assert.equal((await fixture.api.getMarketPrices()).status, "stale");
  assert.equal(fixture.calls.length, 2);
});

test("uncached reads for aged copies are limited to one a minute per instance and never downgrade the held quote", async () => {
  const fixture = service({ responses: [
    json(providerBody(baseTime - 230_000)), json(providerBody(baseTime - 80_000)), // aged copy, then the uncached read
    json(providerBody(baseTime - 230_000)), // still aged 20 s later: the minute's uncached read is spent
    json(providerBody(baseTime - QUOTE_MAX_AGE_MS - 60_000)), // an expired copy with the read spent
    json(providerBody(baseTime + 25_000)), // Next has revalidated its copy in the background
    json(providerBody(baseTime - 230_000)), json(providerBody(baseTime + 85_000)), // a minute on: one uncached read again
  ] });
  const xlmTime = (result: MarketPriceResult) => result.status === "unavailable" ? null : result.assets.xlm.updatedAt;
  let result = await fixture.api.getMarketPrices();
  assert.equal(result.status, "fresh"); assert.equal(xlmTime(result), (baseTime - 80_000) / 1000);
  assert.equal(fixture.calls.length, 2);

  // The held quote is 80 s old, so it is read again 20 s later (20 s before it would be labelled stale), not after 60 s.
  fixture.advance(19_999); await fixture.api.getMarketPrices(); assert.equal(fixture.calls.length, 2);
  fixture.advance(1); result = await fixture.api.getMarketPrices();
  assert.equal(fixture.calls.length, 3, "Only the data cache is read; no second uncached read inside the minute");
  assert.equal(fixture.calls[2].options.next?.revalidate, 60);
  assert.equal(result.status, "fresh"); assert.equal(xlmTime(result), (baseTime - 80_000) / 1000, "The older copy never replaces the newer held quote");

  // Due for renewal now, so the next read is after the 10-second floor.
  fixture.advance(9_999); await fixture.api.getMarketPrices(); assert.equal(fixture.calls.length, 3);
  fixture.advance(1); result = await fixture.api.getMarketPrices();
  assert.equal(fixture.calls.length, 4); assert.equal(fixture.calls[3].options.next?.revalidate, 60);
  assert.equal(result.status, "fresh", "An expired copy with the read spent keeps the held quote, without a failure label");
  assert.equal(xlmTime(result), (baseTime - 80_000) / 1000);

  fixture.advance(10_000); result = await fixture.api.getMarketPrices();
  assert.equal(fixture.calls.length, 5); assert.equal(xlmTime(result), (baseTime + 25_000) / 1000);
  assert.equal(result.status, "fresh");

  fixture.advance(QUOTE_REFRESH_MS); result = await fixture.api.getMarketPrices();
  assert.equal(fixture.calls.length, 7); assert.equal(fixture.calls[6].options.cache, "no-store");
  assert.equal(result.status, "fresh"); assert.equal(xlmTime(result), (baseTime + 85_000) / 1000);
});

test("last verified price remains explicitly stale after failed refresh, then expires without fabricated fallback", async () => {
  const fixture = service({ responses: [json(providerBody()), json({}, 429), json({}, 503)] });
  assert.equal((await fixture.api.getMarketPrices()).status, "fresh");
  fixture.advance(60_000); assert.equal((await fixture.api.getMarketPrices()).status, "stale");
  fixture.advance(10_000); assert.equal((await fixture.api.getMarketPrices()).status, "stale");
  assert.equal(fixture.calls.length, 2);
  fixture.advance(QUOTE_MAX_AGE_MS); assert.equal((await fixture.api.getMarketPrices()).status, "unavailable");
  assert.equal(fixture.calls.length, 3);
});

test("both stalled headers and body are bounded by the same4s deadline", async () => {
  for (const response of ["hang", "body-hang"] as const) {
    const fixture = service({ responses: [response], immediateTimeout: true });
    const result = await fixture.api.getMarketPrices();
    assert.equal(result.status, "unavailable"); assert.deepEqual(fixture.deadlines, [4000]);
    assert.equal(fixture.cleared, 1); assert.equal(fixture.calls[0].options.signal!.aborted, true);
  }
});

test("price route returns only safe quote JSON with browser cache disabled and exposesGET only", async () => {
  const code = compile("../app/api/market-prices/route.ts");
  const sandboxModule = { exports: {} as { GET(request: Request): Promise<Response> } };
  const calls: { forceRefresh?: boolean }[] = [];
  runInNewContext(code, { module: sandboxModule, exports: sandboxModule.exports, Response, URL,
    require: (name: string) => {
      assert.equal(name, "@/lib/server/marketPrices");
      return { getMarketPrices: async (options: { forceRefresh?: boolean }) => { calls.push(options); return { status: "unavailable", source: "CoinGecko", reason: "not-configured" }; } };
    } });
  const response = await sandboxModule.exports.GET(new Request("https://salapi.app/api/market-prices"));
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Object.keys(sandboxModule.exports), ["GET"]);
  assert.deepEqual(await response.json(), { status: "unavailable", source: "CoinGecko", reason: "not-configured" });
  await sandboxModule.exports.GET(new Request("https://salapi.app/api/market-prices?refresh=1"));
  assert.deepEqual(calls.map(call => call.forceRefresh), [false, true]);
});
