// A signed-in Home at a cold start (27 Dec 2026): the server reads the balance and the first causes while the phone still
// loads the app's code (lib/server/homeFirstReads.ts), the page waits for none of it (app/app/page.tsx), and Home draws
// each answer for its own account only, never over a newer one (app/page.tsx, pageReadStands).
import test from "node:test";
import assert from "node:assert/strict";
import { isValidElement, type ReactElement } from "react";
import { appRequire } from "./app-require.ts";

const ownerA = "11111111-1111-4111-8111-111111111111", ownerB = "22222222-2222-4222-8222-222222222222";
const address = "GBUQWP3BOUZX34TOND2QV7QQ7K7VJTG6VSE7WMLBTMDJLLAW7YKGU6EP";
const issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
/** Every answer that is ready has been drawn, and Home's own `setTimeout(…, 0)` has run. */
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

test("Home's action asks who runs a cause beside the balance, not after it", async () => {
  const balance = deferred<unknown>(), asked: (string | null)[] = [];
  const action = (owner: () => Promise<string | null>, own = true) => appRequire({ stubs: {
    "@/app/actions": { walletState: () => balance.promise, myHandle: async () => "edwin" },
    "@/lib/server/causeV5Launch": { homeListsOwnCauses: async (id: string | null) => { asked.push(id); return own; } },
    "@/lib/server/userWallet": { verifiedOwnerOrNull: owner },
  } })<{ homeWalletOverview(): Promise<Record<string, unknown>> }>("@/app/home-read-actions").homeWalletOverview();
  const organizer = action(async () => ownerA), donor = action(async () => ownerA, false);
  const unknown = action(async () => { throw new Error("Auth is down"); });
  await settle();
  assert.deepEqual(asked, [ownerA, ownerA], "asked while the balance is still being read");
  balance.resolve({ address });
  assert.deepEqual(json(await organizer), { wallet: { address }, handle: "edwin", ownerId: ownerA, organizer: true });
  assert.deepEqual(json(await donor), { wallet: { address }, handle: "edwin", ownerId: ownerA });
  assert.deepEqual(json(await unknown), { wallet: { address }, handle: "edwin" }, "Auth did not answer: no account, and no one's causes");
});

test("the page starts a signed-in person's reads with its own document only, and waits for none of them", async () => {
  let request: Record<string, string> = {}, started = 0;
  const never = { wallet: new Promise(() => {}), causes: new Promise(() => {}), prices: new Promise(() => {}) };
  const page = appRequire({ globals: { process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" } } }, stubs: {
    "next/headers": { headers: async () => new Headers(request) }, "@/app/page": { default: () => null },
    "@/lib/server/causePublicRoutes": { firstHomeCauses: async () => { throw new Error("A signed-in page must not wait for the causes."); } },
    "@/lib/server/homeFirstReads": { homeFirstReads: () => { started += 1; return never; } },
    "@/lib/local-preview": { isLocalPreview: false },
  } })<{ default(): Promise<{ props: { first: unknown; reads: unknown } }> }>("@/app/app/page");
  request = { accept: "text/html", cookie: "sb-x-auth-token=1" };
  const { props } = await page.default();
  assert.deepEqual([props.first, props.reads === never, started], [null, true, 1]);
  // A tab tap and the warmed tab ask for no HTML: their answer is kept for five minutes, so it never holds a balance.
  for (const headers of [{ accept: "*/*", rsc: "1", cookie: "sb-x-auth-token=1" }, { cookie: "sb-x-auth-token=1" }, { rsc: "1" }]) {
    request = headers as unknown as Record<string, string>;
    assert.equal((await page.default()).props.reads, null, JSON.stringify(headers));
  }
  assert.equal(started, 1);
});

const horizon = (balances: unknown[]) => ({ account_id: address, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, balances });
const native = { asset_type: "native", balance: "12.5000000", selling_liabilities: "0.0000000" };
const usdc = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: issuer, balance: "41.2500000", is_authorized: true, limit: "1000.0000000" };

test("the page's balance is the one Home's action answers, from reads that never create, fund or sign", async () => {
  for (const [phase, balances, sponsored] of [["default", [native, usdc], false], ["default", [native], true], ["off", [native, usdc], false], ["off", [native], false]] as const) {
    const asked: string[] = [], account = horizon([...balances]);
    const load = appRequire({
      globals: {
        process: { env: { SALAPI_USDC_ROLLOUT: phase } },
        fetch: async (url: string, init?: RequestInit) => {
          asked.push(`${init?.method ?? "GET"} ${new URL(url).host}${new URL(url).pathname}`);
          if (url.includes("/ledgers")) return Response.json({ _embedded: { records: [{ sequence: 1, base_reserve_in_stroops: 5_000_000, base_fee_in_stroops: 100 }] } });
          return Response.json(account);
        },
      },
      stubs: {
        "@/lib/local-preview": { isLocalPreview: false },
        "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null },
        "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: ownerA, address }) },
        "@/lib/server/causePublicRoutes": { firstHomeCauses: async () => null },
        "@/lib/server/causeV5Launch": { homeListsOwnCauses: async () => true },
        "@/lib/server/causeV5Lists": { ownedCausesV5: async (owner: string, wallet: string) => [{ routeId: "v5-7", owner, wallet }] },
        "@/lib/server/marketPrices": { getMarketPrices: async () => { throw new Error("CoinGecko is down"); } },
        "@/lib/server/userWallet": { walletBalanceSnapshot: async () => ({ publicKey: address, ownerId: ownerA, nativeBalance: 125_000_000n, account }) },
        "@/lib/server/stellar": { networkFeeSponsored: () => sponsored },
        "@/lib/server/walletUsername": { walletHandle: async (of: string, fresh: boolean) => { assert.deepEqual([of, fresh], [address, true]); return "edwin"; } },
      },
    });
    const reads = load<{ homeFirstReads(): Record<string, Promise<{ ownerId: string; organizer: string | null; wallet: unknown } | null>> }>("@/lib/server/homeFirstReads").homeFirstReads();
    const drawn = await reads.wallet;
    const answered = json(await load<{ walletState(options: object): Promise<Record<string, unknown>> }>("@/app/actions").walletState({ networkFee: true })) as Record<string, unknown>;
    delete answered.pesoLabel;
    assert.deepEqual(json(drawn!.wallet), answered, `${phase}: the same figures, so the action's answer changes nothing on screen`);
    assert.deepEqual([drawn!.ownerId, drawn!.organizer], [ownerA, ownerA]);
    // The same card read behind another screen (app/api/account/home): whole, and as read-only.
    assert.deepEqual(json(await load<{ homeCard(fresh: boolean): Promise<unknown> }>("@/lib/server/homeFirstReads").homeCard(true)), { ownerId: ownerA, wallet: answered, handle: "edwin", organizer: true });
    assert.deepEqual(json(await reads.causes), { first: null, organizer: ownerA });
    assert.deepEqual(json(await reads.own), { ownerId: ownerA, rows: [{ routeId: "v5-7", owner: ownerA, wallet: address }] }, "their own causes start here too, for the account the server verified");
    assert.equal(await reads.prices, null, "a failed quote is no quote");
    assert.ok(asked.length > 0 && asked.every(call => /^GET horizon-testnet\.stellar\.org\/(accounts|ledgers)/.test(call)), asked.join(", "));
  }
});

test("no wallet, one that is not active yet, a guest and an outage are no balance: never zero, never a rejection", async () => {
  for (const [account, status] of [[{ ok: false, code: "guest" }, 200], [{ ok: false, code: "no_wallet", ownerId: ownerA }, 200], [{ ok: false, code: "unavailable" }, 200],
    [{ ok: true, ownerId: ownerA, address }, 404], [{ ok: true, ownerId: ownerA, address }, 503]] as const) {
    const asked: string[] = [], organizers: string[] = [];
    const load = appRequire({
      globals: { process: { env: {} }, fetch: async (url: string) => { asked.push(url); return new Response("{}", { status }); } },
      stubs: {
        "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null },
        "@/lib/server/accountWallet": { readAccountWallet: async () => account },
        "@/lib/server/causePublicRoutes": { firstHomeCauses: async () => null },
        "@/lib/server/causeV5Launch": { homeListsOwnCauses: async (id: string) => { organizers.push(id); return false; } },
        "@/lib/server/causeV5Lists": { ownedCausesV5: async () => { throw new Error("Only an organizer has a list."); } },
        "@/lib/server/marketPrices": { getMarketPrices: async () => null },
        "@/lib/server/walletUsername": { walletHandle: async () => null },
      },
    });
    const { homeFirstReads, homeCard } = load<{ homeFirstReads(): Record<string, Promise<unknown>>; homeCard(fresh: boolean): Promise<unknown> }>("@/lib/server/homeFirstReads");
    assert.equal(await homeCard(false).catch(() => null), null, "nor a card");
    organizers.length = 0;
    const reads = homeFirstReads();
    assert.deepEqual([await reads.wallet, await reads.own], [null, null], `${JSON.stringify(account)} ${status}`);
    assert.deepEqual(organizers, "ownerId" in account ? [ownerA] : [], "only for a verified account");
    assert.ok(asked.every(url => url.startsWith("https://horizon-testnet.stellar.org/accounts/")), "never the faucet");
  }
});

type LiveData = { wallet: { usdcUnits?: string } | null; walletLoading: boolean; walletError: string; handlePending: boolean; liveHold: boolean; prices: unknown;
  catalog: { status: string; causes: { id: string }[] }; onRetryWallet(): void };
type Cache = { PRIVATE_KEYS: Record<string, string>; rememberOwner(owner: string | null): void; clearPrivateCache(): void; invalidateMoneyReads(): void;
  readCached(owner: string, key: string): { value: unknown } | null; writeCached(owner: string, key: string, value: unknown, options?: { since?: number }): void };
const wallet = (usdcUnits: string) => ({ address, pesos: 0, nativeStroops: "125000000", asset: "USDC" as const, usdcUnits });
const answer = (usdcUnits: string, more: object = {}) => ({ wallet: wallet(usdcUnits), handle: "edwin", ownerId: ownerA, ...more });
const cause = { id: "v5-7", title: "A cause", createdAt: "1", fundingDeadline: "9999999999", goal: "10", total: "1", netTotal: "1", donorCount: 1 };
const causes = { now: "500", causes: [cause] };

/** Home itself on React's own order (render, layout effects, effects, again while something changed), its children stubbed.
 *  `mount()` again is a return to Home in the same tab, with the same page the router kept. */
function openHome({ kept, session = async () => ownerA, clock = { ahead: 0 }, keeps = true, own = async () => [{ id: "7" }] }: { /** Home's own read of the organizer's causes. */ own?: () => Promise<unknown[]>;
  kept?: (cache: Cache) => void; session?: () => Promise<string | null>;
  /** Milliseconds this phone's clock has moved on since the load. */ clock?: { ahead: number }; /** False: the device refuses to keep anything. */ keeps?: boolean } = {}) {
  const actions: ReturnType<typeof deferred<unknown>>[] = [], lists: ReturnType<typeof deferred<unknown>>[] = [];
  const reads = { wallet: deferred<unknown>(), causes: deferred<unknown>(), own: deferred<unknown>(), prices: deferred<unknown>() };
  const cover = { gone: 0 };
  const store = new Map<string, string>(), heard = new Map<string, Set<(event: unknown) => void>>();
  const window = {
    localStorage: { get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null, getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { if (!keeps) throw new Error("QuotaExceededError"); store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } },
    addEventListener(type: string, listener: (event: unknown) => void) { (heard.get(type) ?? heard.set(type, new Set()).get(type)!).add(listener); },
    removeEventListener(type: string, listener: (event: unknown) => void) { heard.get(type)?.delete(listener); },
    dispatchEvent(event: { type: string }) { for (const listener of heard.get(event.type) ?? []) listener(event); return true; },
  };
  type Slot = { value?: unknown; deps?: unknown[]; stop?: (() => void) | void };
  let slots: Slot[] = [], at = 0, dirty = false, queue: { slot: Slot; run: () => (() => void) | void; layout: boolean }[] = [];
  const effect = (layout: boolean) => (run: () => (() => void) | void, deps?: unknown[]) => {
    const slot = slots[at++] ??= {}, last = slot.deps;
    if (last && deps && deps.every((value, i) => Object.is(value, last[i]))) return;
    slot.deps = deps ?? []; queue.push({ slot, run, layout });
  };
  const react = {
    useState(first: unknown) {
      const slot = slots[at++] ??= { value: typeof first === "function" ? (first as () => unknown)() : first };
      return [slot.value, (next: unknown) => {
        const value = typeof next === "function" ? (next as (now: unknown) => unknown)(slot.value) : next;
        if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; }
      }];
    },
    useRef: (first: unknown) => (slots[at++] ??= { value: { current: first } }).value,
    useCallback: (run: unknown) => (slots[at++] ??= { value: run }).value,
    useEffect: effect(false), useLayoutEffect: effect(true), startTransition: (run: () => void) => run(),
  };
  class Later extends Date { static now() { return Date.now() + clock.ahead; } }
  const load = appRequire({ globals: { Date: Later, window, document: { cookie: "", documentElement: { dataset: {}, removeAttribute() {}, getAttribute: () => null } } }, stubs: {
    react, "next/dynamic": { default: () => () => null }, "next/navigation": { useRouter: () => ({ prefetch() {} }), useSearchParams: () => new URLSearchParams() },
    "@/app/home-read-actions": { homeWalletOverview: () => { const read = deferred<unknown>(); actions.push(read); return read.promise; } },
    "@/lib/home-campaigns": { readPublicHomeCauses: () => { const read = deferred<unknown>(); lists.push(read); return read.promise; }, readHomeRecentDonations: () => new Promise(() => {}) },
    "@/lib/local-preview": { isLocalPreview: false }, "@/lib/supabase/env": { supabaseConfigured: () => true, SUPABASE_URL: "https://x.supabase.co" },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: async () => {} }) },
    "@/lib/ui/session-owner": { sessionCookieOwner: () => ownerA },
    "@/lib/ui/private-read": { privateCacheOwner: session, keptOwnCauses: () => null, readOwnCauses: own, warmPrivateReads: async () => {} },
    "@/components/useAccountPhoto": { useAccountPhoto: () => ({ status: "loading" }) }, "@/components/UsdcSignInOffer": { useUsdcSignInOffer: () => false },
    "@/components/SessionCookieHint": { useNoSessionCookie: () => false }, "@/components/XlmDisplayProvider": { useCatalogDollarsOnly: () => false },
    "@/components/welcome/WelcomeProvider": { useWelcome: () => ({ open: false }) }, "@/components/WebView": { useWebView: () => false },
    "@/components/screens/PrototypeHomeScreen": { default: () => null }, "@/lib/ui/cold-start": { coldStartDone: () => { cover.gone += 1; } },
    "@/lib/ui/screen-settled": { whenScreenSettled: () => () => {}, connectionAllowsExtras: () => true },
  } });
  const cache = load<Cache>("@/lib/ui/private-cache"), home = load<{ default(props: object): ReactElement }>("@/app/page").default;
  if (kept) { cache.rememberOwner(ownerA); kept(cache); }
  const page = { wallet: reads.wallet.promise, causes: reads.causes.promise, own: reads.own.promise, prices: reads.prices.promise };
  let screen: { liveData: LiveData; organizer?: object };
  const draw = () => {
    do {
      dirty = false; at = 0; queue = [];
      const live = home({ reads: page });
      const tree = (live.type as (props: unknown) => ReactElement)(live.props);
      assert.ok(isValidElement(tree));
      screen = tree.props as typeof screen;
      for (const layout of [true, false]) for (const { slot, run } of queue.filter(each => each.layout === layout)) { slot.stop?.(); slot.stop = run(); }
    } while (dirty);
  };
  const now = async () => { await settle(); while (dirty) { draw(); await settle(); } return screen!; };
  draw();
  return { actions, lists, reads, cache, now, first: screen!, store, cover,
    mount() { for (const slot of slots) slot.stop?.(); slots = []; draw(); return screen!; } };
}
const units = ({ liveData }: { liveData: LiveData }) => liveData.walletError || (liveData.wallet?.usdcUnits ?? (liveData.walletLoading ? "loading" : "none"));

test("the page's balance and causes are drawn while Home's own reads are still on their way, which then replace them", async () => {
  const home = openHome();
  assert.equal(units(home.first), "loading", "the server's HTML and the first render agree: no figure");
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  home.reads.causes.resolve({ first: causes, organizer: null });
  home.reads.prices.resolve({ status: "fresh" });
  const early = await home.now();
  assert.equal(home.actions.length, 1, "Home's own read runs all the same");
  assert.deepEqual([units(early), early.liveData.catalog.status, early.liveData.catalog.causes.length], ["5", "ready", 1]);
  assert.equal(early.liveData.liveHold, true, "the LIVE row's place is held, so the cards do not move when it comes");
  assert.deepEqual(json(early.liveData.prices), { status: "fresh" });
  assert.equal([...home.store.keys()].some(key => key.includes(home.cache.PRIVATE_KEYS.homeWallet)), false, "the page's balance is not kept on the device");
  home.actions[0].resolve(answer("7"));
  assert.equal(units(await home.now()), "7");
});

test("the page's balance never replaces a newer one, and an older kept one never replaces it", async () => {
  const late = openHome();
  await late.now();
  late.actions[0].resolve(answer("7"));
  assert.equal(units(await late.now()), "7");
  late.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await late.now()), "7");
  // Back on Home minutes later, with the page the router kept: the answer kept since is the newer one.
  assert.equal(units(late.mount()), "7");
  assert.equal(units(await late.now()), "7");

  // The session could not be read, so Home's own answer was drawn but not kept: it is still the newer one.
  const unkept = openHome({ session: async () => { throw new Error("The session is locked"); } });
  await unkept.now();
  unkept.actions[0].resolve(answer("7"));
  await unkept.now();
  unkept.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await unkept.now()), "7");

  // A card this device kept half an hour ago is drawn first; the page's answer is newer, and Home's read must not go back.
  const old = openHome({ kept: cache => cache.writeCached(ownerA, cache.PRIVATE_KEYS.homeWallet, answer("3"), { since: performance.timeOrigin - 30 * 60_000 }) });
  assert.equal(units(old.first), "3");
  old.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await old.now()), "5");
});

test("another account's balance is never drawn, nor one from before money moved or a sign-out", async () => {
  const other = openHome();
  other.reads.wallet.resolve({ ownerId: ownerB, organizer: ownerB, wallet: wallet("5") });
  const seen = await other.now();
  assert.deepEqual([units(seen), seen.organizer], ["loading", undefined]);

  const moved = openHome();
  moved.cache.invalidateMoneyReads();
  moved.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await moved.now()), "loading");

  // A gift confirmed five seconds before the app was opened again may not be in the page's answer yet.
  const before = openHome();
  before.store.set("salapi:private-read:signal", JSON.stringify({ kind: "money", money: performance.timeOrigin - 5_000, all: 0 }));
  before.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await before.now()), "loading");

  const left = openHome();
  left.cache.clearPrivateCache();
  left.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  assert.equal(units(await left.now()), "loading");
});

test("a failed read leaves the page's balance, and says so once money has moved; with no balance it says so at once", async () => {
  const home = openHome();
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  await home.now();
  home.actions[0].resolve(answer("0", { wallet: { ok: false, error: "Down" } }));
  assert.equal(units(await home.now()), "5", "the action could not read the balance");
  home.cache.invalidateMoneyReads();
  await home.now();
  assert.equal(home.actions.length, 2);
  home.actions[1].reject(new Error("Offline"));
  assert.equal(units(await home.now()), "Your wallet balance is unavailable.");

  const none = openHome();
  none.reads.wallet.reject(new Error("The line broke"));
  await none.now();
  none.actions[0].reject(new Error("Offline"));
  assert.equal(units(await none.now()), "Your wallet balance is unavailable.");
});

test("Back on Home more than an hour later draws no balance from the first load, and a payment seen since is never undone", async () => {
  const clock = { ahead: 0 }, home = openHome({ clock });
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("50") });
  await home.now();
  home.actions[0].resolve(answer("50"));
  await home.now();
  clock.ahead = 30 * 60_000;
  home.cache.writeCached(ownerA, home.cache.PRIVATE_KEYS.homeWallet, answer("70"));
  assert.equal(units(home.mount()), "70");
  // The newer answer is past its hour and gone; the first one is older still.
  clock.ahead = 95 * 60_000;
  home.mount();
  assert.equal(units(await home.now()), "loading");
  home.actions.at(-1)!.reject(new Error("Offline"));
  assert.equal(units(await home.now()), "Your wallet balance is unavailable.");
});

test("on a device that keeps nothing, a balance from before a send is not drawn again", async () => {
  const home = openHome({ keeps: false });
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("50") });
  assert.equal(units(await home.now()), "50");
  home.actions[0].resolve(answer("50"));
  await home.now();
  home.cache.invalidateMoneyReads();
  home.mount();
  assert.equal(units(await home.now()), "loading");
});

test("a failed read beside the page's balance still settles the name", async () => {
  const home = openHome();
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: null, wallet: wallet("5") });
  await home.now();
  home.actions[0].reject(new Error("Offline"));
  const seen = await home.now();
  assert.deepEqual([units(seen), seen.liveData.handlePending], ["5", false]);
});

test("a read that never answers does not hold the page open", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reads = appRequire({ globals: { process: { env: {} }, setTimeout, clearTimeout }, stubs: {
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null }, "@/lib/server/accountWallet": { readAccountWallet: () => new Promise(() => {}) },
    "@/lib/server/causePublicRoutes": { firstHomeCauses: async () => null }, "@/lib/server/causeV5Launch": { homeListsOwnCauses: async () => false },
    "@/lib/server/marketPrices": { getMarketPrices: () => new Promise(() => {}) },
  } })<{ homeFirstReads(): Record<string, Promise<unknown>> }>("@/lib/server/homeFirstReads").homeFirstReads();
  t.mock.timers.tick(5_000);
  assert.deepEqual(await Promise.all([reads.wallet, reads.causes, reads.own, reads.prices]), [null, null, null, null]);
});

test("an organizer's card and own causes come with the page's answer, and a list already drawn stays", async () => {
  const home = openHome();
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: ownerA, wallet: wallet("5") });
  assert.equal(((await home.now()).organizer as { balanceLabel?: string } | undefined)?.balanceLabel, "Personal", "never called the total for a moment");
  home.lists[0].resolve({ now: "600", causes: [{ ...cause, id: "v5-9" }] });
  await home.now();
  home.reads.causes.resolve({ first: causes, organizer: null });
  const { catalog, liveHold } = (await home.now()).liveData;
  assert.deepEqual([catalog.causes.map(each => each.id), liveHold], [["v5-9"], false], "and no row is held over cards already in place");
});

/** The rows Home hands to the organizer's own list. */
const ownRows = (screen: { organizer?: object }) => (screen.organizer as { list: ReactElement<{ rows: unknown }> } | undefined)?.list.props.rows;

test("an organizer's own causes come with the page too: for that account alone, and never over Home's own read of them", async () => {
  const late = deferred<unknown[]>(), home = openHome({ own: () => late.promise });
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: ownerA, wallet: wallet("5") });
  assert.equal(ownRows(await home.now()), null, "their place is kept meanwhile");
  home.reads.own.resolve({ ownerId: ownerA, rows: [{ id: "page" }] });
  assert.deepEqual(json(ownRows(await home.now())), [{ id: "page" }]);
  late.resolve([{ id: "own read" }]);
  assert.deepEqual(json(ownRows(await home.now())), [{ id: "own read" }]);

  const read = openHome();
  read.reads.wallet.resolve({ ownerId: ownerA, organizer: ownerA, wallet: wallet("5") });
  await read.now();
  read.reads.own.resolve({ ownerId: ownerA, rows: [{ id: "page" }] });
  assert.deepEqual(json(ownRows(await read.now())), [{ id: "7" }]);

  for (const spoil of ["another account's", "money moved"] as const) {
    const wrong = openHome({ own: () => new Promise(() => {}) });
    wrong.reads.wallet.resolve({ ownerId: ownerA, organizer: ownerA, wallet: wallet("5") });
    await wrong.now();
    if (spoil === "money moved") wrong.cache.invalidateMoneyReads();
    wrong.reads.own.resolve({ ownerId: spoil === "money moved" ? ownerA : ownerB, rows: [{ id: "page" }] });
    assert.equal(ownRows(await wrong.now()) ?? null, null, spoil);
  }
});

test("the waiting picture goes when all Home opens with is here: the balance or its refusal, the causes, an organizer's own", async () => {
  const late = deferred<unknown[]>(), home = openHome({ own: () => late.promise });
  home.reads.causes.resolve({ first: causes, organizer: ownerA });
  await home.now();
  assert.equal(home.cover.gone, 0, "no balance yet");
  home.reads.wallet.resolve({ ownerId: ownerA, organizer: ownerA, wallet: wallet("5") });
  await home.now();
  assert.equal(home.cover.gone, 0, "their own causes are not here");
  home.reads.own.resolve({ ownerId: ownerA, rows: [{ id: "page" }] });
  await home.now();
  assert.equal(home.cover.gone, 1);

  const refused = openHome();
  refused.reads.wallet.resolve(null);
  await refused.now();
  refused.lists.at(-1)!.resolve(causes);
  refused.actions[0].reject(new Error("Offline"));
  await refused.now();
  assert.equal(refused.cover.gone, 1, "a refused balance is an answer");
});
