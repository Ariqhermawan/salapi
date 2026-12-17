// Signed-in pages read each thing once, in parallel (perf round 2): no duplicate account reads from repeated Auth
// events, one Server Action for You, and the vault's partner read beside its pool instead of behind it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
// Objects made inside the VM have its own prototypes: compare their JSON.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const ownerA = "11111111-1111-4111-8111-111111111111", ownerB = "22222222-2222-4222-8222-222222222222";

function ownedRead() {
  const fetches: { path: string; signal: AbortSignal; reply: (value: unknown) => void }[] = [];
  let auth: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
  let state: unknown; let effect: (() => () => void) | undefined; const refs: { current: unknown }[] = []; let refAt = 0;
  const exports = {} as { useOwnedAccountRead(path: string, validate: (value: unknown) => boolean): { status: string; value: unknown } };
  // The real stale-while-revalidate cache (lib/ui/private-cache.ts), one per page load, without sessionStorage.
  const privateCache = {} as Record<string, unknown>;
  runInNewContext(compile("../lib/ui/private-cache.ts"), { exports: privateCache });
  runInNewContext(compile("../lib/ui/useOwnedAccountRead.ts"), {
    exports, queueMicrotask, AbortController, AbortSignal,
    window: { addEventListener() {}, removeEventListener() {} },
    fetch: (path: string, options: { signal: AbortSignal }) => new Promise(resolve => {
      fetches.push({ path, signal: options.signal, reply: value => resolve({ ok: true, json: async () => value }) });
    }),
    require(name: string) {
      if (name === "react") return {
        useState(initial: unknown) { if (state === undefined) state = initial; return [state, (next: unknown) => { state = typeof next === "function" ? (next as (v: unknown) => unknown)(state) : next; }]; },
        useCallback: (callback: unknown) => callback,
        useRef(initial: unknown) { const i = refAt++; return refs[i] ?? (refs[i] = { current: initial }); },
        useEffect(callback: () => () => void) { effect = callback; },
      };
      if (name === "@/lib/supabase/client") return { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: typeof auth) {
        auth = callback; return { data: { subscription: { unsubscribe() {} } } };
      } } }) };
      if (name === "@/lib/supabase/env") return { supabaseConfigured: () => true };
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/ui/private-cache") return privateCache;
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const valid = (value: unknown): value is { ok: true; ownerId: string } => !!value && typeof value === "object";
  const render = () => { refAt = 0; return exports.useOwnedAccountRead("/api/account/spending", valid); };
  render(); effect!();
  return { fetches, render, emit: (event: string, owner: string | null) => auth!(event, owner ? { user: { id: owner } } : null) };
}

test("an account read fires once per page load: the same owner's repeated Auth events never abort and refetch it", async () => {
  // supabase-js reports a restored session as SIGNED_IN and INITIAL_SESSION (and TOKEN_REFRESHED later). Notifications
  // and Send fetched each account read twice, the first aborted ~14 ms in.
  const h = ownedRead();
  h.emit("SIGNED_IN", ownerA); h.emit("INITIAL_SESSION", ownerA); await flush(); h.emit("TOKEN_REFRESHED", ownerA); await flush();
  assert.equal(h.fetches.length, 1); assert.equal(h.fetches[0].signal.aborted, false);
  h.fetches[0].reply({ ok: true, ownerId: ownerA }); await flush();
  assert.equal(h.render().status, "ready");
  // Another owner still discards the old read and reads again; a sign-out reads nothing.
  h.emit("SIGNED_IN", ownerB); await flush();
  assert.equal(h.fetches.length, 2); assert.equal(h.render().status, "loading");
  h.emit("SIGNED_OUT", null); await flush();
  // The other owner's read may finish (it can be shared with a warm-up), but its answer is never shown to a guest.
  assert.equal(h.fetches.length, 2); h.fetches[1].reply({ ok: true, ownerId: ownerB }); await flush();
  assert.equal(h.render().status, "guest");
});

test("You reads everything in ONE Server Action, every part started at once, each part arriving on its own", async () => {
  const started: string[] = [];
  const parts = { handle: deferred<unknown>(), wallet: deferred<unknown>(), owner: deferred<string | null>(), saved: deferred<unknown>(),
    v1: deferred<unknown>(), v2: deferred<unknown>(), v3: deferred<unknown>(), profile: deferred<unknown>() };
  const call = (name: keyof typeof parts) => { started.push(name); return parts[name].promise; };
  const exports = {} as { youOverview(options?: unknown): Promise<{ handle: Promise<unknown>; wallet: Promise<unknown>; counts: Promise<unknown>; profile: Promise<unknown>; tabs: Promise<unknown> }> };
  runInNewContext(compile("../app/you-read-actions.ts"), { exports, Promise, require(name: string) {
    if (name === "./actions") return { walletState: () => call("wallet") };
    if (name === "./account-actions") return { settingsHandle: () => call("handle") };
    if (name === "./cause-saved-actions") return { readAccountSavedCauses: (owner: string) => { assert.equal(owner, ownerA); return call("saved"); } };
    if (name === "./cause-v1-actions") return { causeV1ReadOwnedCauses: () => call("v1") };
    if (name === "./cause-v2-actions") return { causeV2ReadOwnedCauses: (_: string, key = "v2") => call(key === "v3" ? "v3" : "v2") };
    if (name === "@/lib/server/userWallet") return { currentUserId: () => call("owner") };
    if (name === "@/lib/server/youProfile") return { readYouProfile: () => call("profile") };
    if (name === "@/lib/server/youTiming") return { timeYouRead: (read: () => unknown) => read(), youStep: () => undefined };
    if (name === "@/lib/server/youCauses") return { readYouCauses: () => { started.push("causes"); return Promise.resolve({ ok: false }); } };
    if (name === "@/lib/you-causes") return { YOU_TAB_CAUSES: 12, supportedCauses: () => [], youCauseRoutes: (value: unknown) => value };
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const overview = await exports.youOverview();
  // Nothing waits for anything else (the saved list needs only the verified owner).
  assert.deepEqual(started.sort(), ["handle", "owner", "profile", "v1", "v2", "v3", "wallet"]);
  parts.handle.resolve({ ok: true, handle: "ariq" });
  assert.deepEqual(await overview.handle, { ok: true, handle: "ariq" }, "the @username does not wait for the wallet or the counts");
  let counted: unknown = null; void overview.counts.then(value => { counted = value; });
  parts.owner.resolve(ownerA); await flush(); assert.ok(started.includes("saved")); assert.equal(counted, null);
  parts.saved.resolve({ ok: true, causeIds: ["v3-1", "v3-2"] });
  const page = (count: number) => ({ ok: true, causes: Array.from({ length: count }), nextBefore: null });
  parts.v1.resolve(page(1)); parts.v2.resolve(page(0)); parts.v3.resolve(page(2));
  assert.deepEqual(plain(await overview.counts), { ownerId: ownerA, causes: 3, saved: 2 });
  // A partial history shows no number rather than a wrong one, and a failed part never rejects.
  parts.wallet.resolve({ ok: false, error: "Your wallet balance is unavailable." });
  assert.deepEqual(await overview.wallet, { ok: false, error: "Your wallet balance is unavailable." });
  // The profile part (socials, follows, giving) arrives on its own too; a guest gets null.
  parts.profile.resolve(null);
  assert.equal(await overview.profile, null);
  // News, Supported and Saved are asked only by You's profile view, so Settings and the panel never read them.
  assert.equal(await overview.tabs, null);
  assert.ok(!started.includes("causes"));
});

test("You's screen calls only that one Server Action, and shows counts only for the account the photo read verified", () => {
  const settings = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(settings, /import \{ youOverview, type YouCounts \} from "@\/app\/you-read-actions";/);
  assert.doesNotMatch(settings, /from "@\/app\/(actions|account-actions|cause-saved-actions|cause-v1-actions|cause-v2-actions)"/);
  assert.equal(settings.match(/youOverview\(/g)?.length, 1);
  const counts = {} as { useAccountCounts(owner: string | null, counts: unknown): unknown };
  runInNewContext(compile("../components/screens/useAccountCounts.ts"), { exports: counts, require: () => ({}) });
  assert.deepEqual(plain(counts.useAccountCounts(ownerA, { ownerId: ownerA, causes: 3, saved: 2 })), { causes: 3, saved: 2 });
  assert.deepEqual(plain(counts.useAccountCounts(ownerA, { ownerId: ownerB, causes: 3, saved: 2 })), { causes: null, saved: null });
  assert.deepEqual(plain(counts.useAccountCounts(null, { ownerId: ownerA, causes: 3, saved: 2 })), { causes: null, saved: null });
});

test("the vault's partner assignment is a private GET read beside the pool, with the Server Action's own answer", async () => {
  const calls: unknown[][] = [];
  const route = {} as { dynamic: string; GET(request: Request): Promise<Response> };
  runInNewContext(compile("../app/api/vault/partner-assignment/route.ts"), { exports: route, URL, Response, require(name: string) {
    if (name === "@/app/disaster-v4-actions") return { disasterV4PartnerAssignment: async (...args: unknown[]) => { calls.push(args); return { ok: true, assignment: null, viewer: null, released: false }; } };
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  assert.equal(route.dynamic, "force-dynamic");
  for (const query of ["", "?vault=usdc-v4", "?ref=42", "?vault=a&vault=b&ref=42", "?vault=usdc-v4&ref=42&owner=x"]) {
    const response = await route.GET(new Request(`https://salapi.app/api/vault/partner-assignment${query}`));
    assert.equal(response.status, 400, query);
  }
  assert.equal(calls.length, 0);
  const response = await route.GET(new Request("https://salapi.app/api/vault/partner-assignment?vault=usdc-v4&ref=42"));
  assert.equal(response.status, 200); assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.equal(response.headers.get("Vary"), "Cookie");
  assert.deepEqual(calls, [["42", "usdc-v4"]]);
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /fetch\(`\/api\/vault\/partner-assignment\?\$\{new URLSearchParams\(\{ vault: vaultKey, ref: reference \}\)\}`/);
  assert.match(screen, /import \{ disasterV4State, disasterV4Contribute, type disasterV4PartnerAssignment \}/);
});

test("Receive reads its wallet once per owner, however many times the SDK reports the same session", () => {
  const receive = readFileSync(new URL("../components/screens/ReceiveScreen.tsx", import.meta.url), "utf8");
  const apply = receive.slice(receive.indexOf("function applyOwner("), receive.indexOf("const request = ++revision.current;"));
  assert.match(apply, /if \(owner\.current === nextOwner\) return;/);
});

test("the @username read does not wait for its directory-cache write", () => {
  const actions = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");
  const handle = actions.slice(actions.indexOf("export async function myHandle("), actions.indexOf("export async function lookupRecipient("));
  assert.match(handle, /void cacheVerifiedWalletUsername\(publicKey, u\);/);
  assert.doesNotMatch(handle, /await cacheVerifiedWalletUsername/);
});

test("the proxy refreshes the session with getClaims, never an Auth server getUser in front of every request", () => {
  const proxy = readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /await supabase\.auth\.getClaims\(\);/);
  assert.doesNotMatch(proxy, /auth\.getUser\(/);
});

test("the desktop introduction's links do not prefetch their routes on every page load", () => {
  const aside = readFileSync(new URL("../components/MarketingAside.tsx", import.meta.url), "utf8");
  for (const href of ["/causes", "/send", "/docs"]) assert.match(aside, new RegExp(`<Link href="${href}" prefetch=\\{false\\}>`));
});
