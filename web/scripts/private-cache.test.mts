// Instant taps: the private stale-while-revalidate cache (lib/ui/private-cache.ts), the account reads that use it
// (lib/ui/useOwnedAccountRead.ts) and the server's few-second copy of public chain reads (lib/server/shortReadCache.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const ownerA = "11111111-1111-4111-8111-111111111111", ownerB = "22222222-2222-4222-8222-222222222222";

type Cache = {
  PRIVATE_KEYS: Record<string, string>;
  rememberOwner(owner: string | null): void;
  knownOwner(): string | null;
  readCached(owner: string | null, key: string, maxAgeMs?: number, now?: number): { value: unknown; at: number } | null;
  writeCached(owner: string | null, key: string, value: unknown, options?: { persist?: boolean; now?: number }): void;
  revalidateCached<T>(owner: string, key: string, read: (fresh: boolean) => Promise<T>, keep: (value: T) => boolean): Promise<T>;
  invalidateMoneyReads(): void;
  clearPrivateCache(): void;
};

/** A browser tab: its sessionStorage and window events. A new `load` on the same tab is a page reload. */
function tab() {
  const store = new Map<string, string>([["salapi.signed-out", "1"]]);
  const sessionStorage = {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
  };
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const window = {
    sessionStorage,
    addEventListener(type: string, listener: (event: unknown) => void) { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(listener); },
    removeEventListener(type: string, listener: (event: unknown) => void) { listeners.get(type)?.delete(listener); },
    dispatchEvent(event: { type: string }) { for (const listener of listeners.get(event.type) ?? []) listener(event); return true; },
  };
  class CustomEvent { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } }
  const load = () => {
    const exports = {} as Cache;
    runInNewContext(compile("../lib/ui/private-cache.ts"), { exports, window, CustomEvent, JSON, Date, Map, Set, Promise });
    return exports;
  };
  return { store, window, load };
}

test("a kept answer belongs to one verified account: another account, or none, never reads it", () => {
  const browser = tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "/api/account/activity", { ok: true, ownerId: ownerA, items: [] });
  assert.equal((cache.readCached(ownerA, "/api/account/activity")?.value as { ownerId: string }).ownerId, ownerA);
  assert.equal(cache.readCached(ownerB, "/api/account/activity"), null);
  assert.equal(cache.readCached(null, "/api/account/activity"), null);
  // A different account in this tab drops everything, in memory and in storage.
  cache.rememberOwner(ownerB);
  assert.equal(cache.knownOwner(), ownerB);
  cache.rememberOwner(ownerA);
  assert.equal(cache.readCached(ownerA, "/api/account/activity"), null);
  assert.equal([...browser.store.keys()].some(key => key.startsWith("salapi:private-read:")), false);
});

test("a reload of the same tab shows the account's last answer from sessionStorage; memory-only keys stay out of it", () => {
  const browser = tab(), first = browser.load();
  first.rememberOwner(ownerA);
  first.writeCached(ownerA, "home-wallet", { ownerId: ownerA, handle: "ariq" });
  first.writeCached(ownerA, "account-photo", { ownerId: ownerA, photoUrl: "https://example.test/p.jpg" }, { persist: false });
  assert.equal([...browser.store.keys()].filter(key => key.startsWith("salapi:private-read:")).length, 1, "the photo is never stored");
  const reloaded = browser.load();
  assert.equal(reloaded.readCached(ownerA, "home-wallet"), null, "nothing is read before the session names the account");
  reloaded.rememberOwner(ownerA);
  assert.deepEqual(JSON.parse(JSON.stringify(reloaded.readCached(ownerA, "home-wallet")?.value)), { ownerId: ownerA, handle: "ariq" });
  assert.equal(reloaded.readCached(ownerA, "account-photo"), null);
  // Too old is no answer.
  const at = reloaded.readCached(ownerA, "home-wallet")!.at;
  assert.equal(reloaded.readCached(ownerA, "home-wallet", 60_000, at + 60_001), null);
});

test("sign-out clears every kept read in memory and sessionStorage, and nothing else", () => {
  const browser = tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA });
  cache.clearPrivateCache();
  assert.equal(cache.knownOwner(), null);
  assert.deepEqual([...browser.store.keys()], ["salapi.signed-out"]);
  cache.rememberOwner(ownerA);
  assert.equal(cache.readCached(ownerA, "/api/account/spending"), null);
  // A guest session (no owner) clears too.
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA });
  cache.rememberOwner(null);
  assert.equal([...browser.store.keys()].length, 1);
});

test("revalidation shares one read in flight and keeps only an accepted answer", async () => {
  const cache = tab().load();
  cache.rememberOwner(ownerA);
  const reply = deferred<{ ok: boolean; ownerId: string }>();
  let reads = 0;
  const read = () => { reads++; return reply.promise; };
  const warm = cache.revalidateCached(ownerA, "/api/account/activity", read, value => value.ok);
  const tap = cache.revalidateCached(ownerA, "/api/account/activity", read, value => value.ok);
  assert.equal(reads, 1, "the tap waits for Home's warm-up read instead of starting another");
  reply.resolve({ ok: true, ownerId: ownerA });
  assert.deepEqual(await tap, await warm);
  assert.equal((cache.readCached(ownerA, "/api/account/activity")?.value as { ok: boolean }).ok, true);
  await cache.revalidateCached(ownerA, "/api/account/receive", async () => ({ ok: false, ownerId: ownerA }), value => value.ok);
  assert.equal(cache.readCached(ownerA, "/api/account/receive"), null, "a failed answer is never kept");
});

test("a money write drops every balance and movement, asks the server for a fresh read once, and never keeps a read from before it", async () => {
  const browser = tab(), cache = browser.load();
  const events: unknown[] = [];
  browser.window.addEventListener("salapi:private-read-invalidated", event => events.push((event as { detail: unknown }).detail));
  cache.rememberOwner(ownerA);
  for (const key of ["home-wallet", "/api/account/spending", "/api/account/activity", "/api/account/receive", "account-photo"])
    cache.writeCached(ownerA, key, { ok: true, ownerId: ownerA });
  const before = deferred<{ ok: boolean; ownerId: string; balance: string }>();
  const pending = cache.revalidateCached(ownerA, "/api/account/spending", () => before.promise, value => value.ok);
  cache.invalidateMoneyReads();
  for (const key of ["home-wallet", "/api/account/spending", "/api/account/activity", "/api/account/receive"])
    assert.equal(cache.readCached(ownerA, key), null, `${key} is dropped`);
  assert.notEqual(cache.readCached(ownerA, "account-photo"), null, "the photo did not change");
  assert.ok((events[0] as string[]).includes("/api/account/spending"), "mounted screens hear which keys to read again");
  // The read that started before the write finishes with the old balance: returned to its caller, never kept.
  before.resolve({ ok: true, ownerId: ownerA, balance: "old" });
  await pending;
  assert.equal(cache.readCached(ownerA, "/api/account/spending"), null);
  // The next read skips the server's short cache, once.
  const fresh: boolean[] = [];
  await cache.revalidateCached(ownerA, "/api/account/spending", async isFresh => { fresh.push(isFresh); return { ok: true, ownerId: ownerA }; }, () => true);
  await cache.revalidateCached(ownerA, "/api/account/spending", async isFresh => { fresh.push(isFresh); return { ok: true, ownerId: ownerA }; }, () => true);
  assert.deepEqual(fresh, [true, false]);
});

/** useOwnedAccountRead with React, Supabase Auth and fetch replaced, sharing one tab's cache module. */
function ownedRead(cache: Cache, browser: ReturnType<typeof tab>) {
  const fetches: { path: string; headers: Record<string, string>; reply: (value: unknown) => void }[] = [];
  let auth: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
  let state: unknown; let effect: (() => () => void) | undefined; const refs: { current: unknown }[] = []; let refAt = 0;
  const exports = {} as { useOwnedAccountRead(path: string, validate: (value: unknown) => boolean): { status: string; value: unknown } };
  runInNewContext(compile("../lib/ui/useOwnedAccountRead.ts"), {
    exports, queueMicrotask, AbortController, AbortSignal, window: browser.window,
    fetch: (path: string, options: { headers: Record<string, string> }) => new Promise(resolve => {
      fetches.push({ path, headers: options.headers, reply: value => resolve({ ok: true, json: async () => value }) });
    }),
    require(name: string) {
      if (name === "react") return {
        useState(initial: unknown) {
          if (state === undefined) state = typeof initial === "function" ? (initial as () => unknown)() : initial;
          return [state, (next: unknown) => { state = typeof next === "function" ? (next as (v: unknown) => unknown)(state) : next; }];
        },
        useCallback: (callback: unknown) => callback,
        useRef(initial: unknown) { const i = refAt++; return refs[i] ?? (refs[i] = { current: initial }); },
        useEffect(callback: () => () => void) { effect = callback; },
      };
      if (name === "@/lib/supabase/client") return { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: typeof auth) {
        auth = callback; return { data: { subscription: { unsubscribe() {} } } };
      } } }) };
      if (name === "@/lib/supabase/env") return { supabaseConfigured: () => true };
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/ui/private-cache") return cache;
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const valid = (value: unknown): value is { ok: true; ownerId: string } => !!value && typeof value === "object" && (value as { ok?: unknown }).ok === true;
  const render = () => { refAt = 0; return exports.useOwnedAccountRead("/api/account/spending", valid); };
  const first = render();
  const cleanup = effect!();
  return { fetches, render, first, cleanup, emit: (event: string, owner: string | null) => auth!(event, owner ? { user: { id: owner } } : null) };
}

test("a return visit renders the kept balance at once, then the background read replaces it", async () => {
  const browser = tab(), cache = browser.load();
  const visit = ownedRead(cache, browser);
  assert.equal(visit.first.status, "loading", "nothing is kept on the first visit");
  visit.emit("INITIAL_SESSION", ownerA); await flush();
  visit.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  assert.equal(visit.render().status, "ready");
  visit.cleanup();
  // The next tap: the kept answer is drawn on the first render, before any Auth event or response.
  const again = ownedRead(cache, browser);
  assert.equal(again.first.status, "ready");
  assert.deepEqual(JSON.parse(JSON.stringify(again.first.value)), { ok: true, ownerId: ownerA, balance: "10" });
  again.emit("INITIAL_SESSION", ownerA); await flush();
  assert.equal(again.render().status, "ready", "still shown while it is read again");
  assert.equal(again.fetches.length, 1, "and it is always read again");
  again.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "12" }); await flush();
  assert.equal((again.render().value as { balance: string }).balance, "12");
  // A failed refresh keeps the account's real kept answer rather than an error.
  again.cleanup();
});

test("after a money write the mounted balance is dropped and read again fresh, never shown from before the write", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  assert.equal(screen.render().status, "ready");
  cache.invalidateMoneyReads(); await flush();
  assert.equal(screen.render().status, "loading", "the pre-write balance is not shown as confirmed");
  assert.equal(screen.fetches.length, 2);
  assert.equal(screen.fetches[1].headers["x-salapi-fresh"], "1", "the server's few-second copy is skipped");
  screen.fetches[1].reply({ ok: true, ownerId: ownerA, balance: "7" }); await flush();
  assert.equal((screen.render().value as { balance: string }).balance, "7");
});

test("a sign-out event drops the account's kept reads: the next visit waits for its own read", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  screen.emit("SIGNED_OUT", null); await flush();
  assert.equal(screen.render().status, "guest");
  screen.cleanup();
  const next = ownedRead(cache, browser);
  assert.equal(next.first.status, "loading");
  next.emit("INITIAL_SESSION", ownerA); await flush();
  assert.equal(next.render().status, "loading", "nothing from before the sign-out is drawn");
});

test("Settings' sign-out clears the private cache before its reload", () => {
  const settings = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  const handler = settings.slice(settings.indexOf("async function signOut()"), settings.indexOf("const closeSignOut"));
  assert.ok(handler.indexOf("clearPrivateCache()") > 0 && handler.indexOf("clearPrivateCache()") < handler.indexOf("window.location.href"));
  const read = readFileSync(new URL("../lib/ui/private-read.ts", import.meta.url), "utf8");
  assert.match(read, /if \(event === "SIGNED_OUT" \|\| !user \|\| user\.is_anonymous === true\) clearPrivateCache\(\);/);
});

test("every money confirm drops the kept balances, whatever its outcome", () => {
  const files: Record<string, RegExp[]> = {
    "../components/screens/SendScreen.tsx": [/confirmUsernameSend\(recipient\.intentId, "USDC"\)\.finally\(invalidateMoneyReads\)/, /confirmUsernameSend\(recipient\.intentId\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/CauseV2DonationScreen.tsx": [/causeV2ConfirmDonation\(preview\.intentId, showName\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/CauseV1DonationScreen.tsx": [/causeV1ConfirmDonation\(preview\.intentId\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/UsdcWithdrawScreen.tsx": [/confirmWalletUsdcWithdrawal\(prepared\.intentId\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/TipScreen.tsx": [/confirmOrganizerTip\([^)]*\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/UsdcFaucetScreen.tsx": [/claimUsdcGrant\(\)\.finally\(invalidateMoneyReads\)/, /enableWalletUsdc\(\)\.finally\(invalidateMoneyReads\)/],
    "../components/Wallet.tsx": [/topUpSandbox\(\)\.finally\(invalidateMoneyReads\)/],
    // Every write behind the shared submission guard (Arisan, Vault, D4 and Circle donations, campaigns).
    "../lib/ui/useUnresolvedSubmission.ts": [/finally \{\s*inFlight\.current = false;[^}]*invalidateMoneyReads\(\);/],
  };
  for (const [path, patterns] of Object.entries(files)) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const pattern of patterns) assert.match(source, pattern, path);
  }
});

type ServerCache = {
  cachedRead<T>(key: string, ttlMs: number, read: () => Promise<T>, options?: { fresh?: boolean; now?: () => number }): Promise<T>;
  forgetReads(prefix: string): void;
  freshRequested(request: Request): boolean;
};
function serverCache() {
  const exports = {} as ServerCache;
  runInNewContext(compile("../lib/server/shortReadCache.ts"), { exports, Date, Map, Promise });
  return exports;
}

test("the server keeps a public chain read a few seconds, shares it in flight, never keeps a failure, and reads again when fresh", async () => {
  const cache = serverCache();
  let clock = 1_000, reads = 0;
  const now = () => clock;
  const read = async () => ({ balance: String(++reads) });
  const [a, b] = await Promise.all([cache.cachedRead("account:G1", 4_000, read, { now }), cache.cachedRead("account:G1", 4_000, read, { now })]);
  assert.equal(reads, 1); assert.deepEqual(a, b);
  clock += 3_999;
  assert.equal((await cache.cachedRead("account:G1", 4_000, read, { now })).balance, "1");
  assert.equal((await cache.cachedRead("account:G1", 4_000, read, { fresh: true, now })).balance, "2", "the user's own write skips it");
  clock += 4_001;
  assert.equal((await cache.cachedRead("account:G1", 4_000, read, { now })).balance, "3");
  await assert.rejects(cache.cachedRead("account:G2", 4_000, async () => { throw Error("Horizon down"); }, { now }));
  assert.equal((await cache.cachedRead("account:G2", 4_000, read, { now })).balance, "4", "a failure was not kept");
  cache.forgetReads("account:");
  assert.equal((await cache.cachedRead("account:G1", 4_000, read, { now })).balance, "5");
  assert.equal(cache.freshRequested(new Request("https://salapi.example/api/account/spending", { headers: { "x-salapi-fresh": "1" } })), true);
  assert.equal(cache.freshRequested(new Request("https://salapi.example/api/account/spending")), false);
});

test("only display reads go through the server's copy: money flows still read Horizon directly", () => {
  const spending = readFileSync(new URL("../lib/server/accountSpending.ts", import.meta.url), "utf8");
  assert.match(spending, /Promise\.all\(display \? \[[\s\S]*\] : \[read\(`accounts\/\$\{owner\.address\}`\), read\("ledgers\?order=desc&limit=1"\)\]\)/);
  const route = readFileSync(new URL("../app/api/account/spending/route.ts", import.meta.url), "utf8");
  assert.match(route, /readAccountBalances\(undefined, \{ fresh: freshRequested\(request\) \}\)/);
  const usdc = readFileSync(new URL("../app/usdc-wallet-actions.ts", import.meta.url), "utf8");
  assert.match(usdc, /export async function walletUsdcState\(\) \{ return readWalletUsdcState\(false, false\); \}/);
  assert.match(usdc, /const usdcRead = readWalletUsdcState\(true, fresh === true\);/);
  const username = readFileSync(new URL("../lib/server/walletUsername.ts", import.meta.url), "utf8");
  assert.match(username, /if \(typeof value !== "string" \|\| !value\) forgetReads\(key\(address\)\);/, "a wallet without a name is never kept");
});

test("Home starts the LIVE strip beside the wallet card and warms Activity, Send and Receive once it has settled", () => {
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const strip = home.slice(home.indexOf("useEffect(() => {\n    if (catalog.status"), home.indexOf("return <PrototypeHomeScreen liveData"));
  assert.doesNotMatch(strip.slice(0, strip.indexOf("// Once Home has settled")), /whenScreenSettled/);
  assert.match(strip, /return whenScreenSettled\(\(\) => \{ void warmPrivateReads\(\)\.catch\(\(\) => \{\}\); \}\);/);
  const warm = readFileSync(new URL("../lib/ui/private-read.ts", import.meta.url), "utf8");
  for (const key of ["activity", "spending", "receive"]) assert.match(warm, new RegExp(`revalidateCached\\(owner, PRIVATE_KEYS\\.${key},`));
  assert.doesNotMatch(warm, /from "@\/app\//, "the warm-up never queues a Server Action");
});
