// Signed-in pages read each thing once, in parallel (perf round 2): no duplicate account reads from repeated Auth
// events, one Server Action for You, and the vault's partner read beside its pool instead of behind it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";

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
  // The real stale-while-revalidate cache (lib/ui/private-cache.ts), one per page load, without sessionStorage.
  const hook = appRequire({ globals: {
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } },
    fetch: (path: string, options: { signal: AbortSignal }) => new Promise(resolve => {
      fetches.push({ path, signal: options.signal, reply: value => resolve({ ok: true, json: async () => value }) });
    }),
  }, stubs: {
    react: {
      useState(initial: unknown) { if (state === undefined) state = initial; return [state, (next: unknown) => { state = typeof next === "function" ? (next as (v: unknown) => unknown)(state) : next; }]; },
      useCallback: (callback: unknown) => callback,
      useRef(initial: unknown) { const i = refAt++; return refs[i] ?? (refs[i] = { current: initial }); },
      useEffect(callback: () => () => void) { effect = callback; },
    },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: typeof auth) {
      auth = callback; return { data: { subscription: { unsubscribe() {} } } };
    } } }) },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
  } })<{ useOwnedAccountRead(path: string, validate: (value: unknown) => boolean): { status: string; value: unknown } }>("@/lib/ui/useOwnedAccountRead");
  const valid = (value: unknown): value is { ok: true; ownerId: string } => !!value && typeof value === "object";
  const render = () => { refAt = 0; return hook.useOwnedAccountRead("/api/account/spending", valid); };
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

const walletA = "GBZKV6ES57B5SWSWOOUNLYHXRFKJHJQHP73JRUOF33RXHPLMJCRGWO57";
type YouOverviewExports = { youOverview(options?: unknown): Promise<{ handle: Promise<unknown>; wallet: Promise<unknown>; counts: Promise<unknown>; profile: Promise<unknown>; tabs: Promise<unknown> }> };
function youOverviewHarness() {
  const started: string[] = [];
  const parts = { handle: deferred<unknown>(), wallet: deferred<unknown>(), owner: deferred<string | null>(), saved: deferred<unknown>(),
    address: deferred<string | null>(), count: deferred<number | null>(), profile: deferred<unknown>(), organized: deferred<unknown>() };
  const call = (name: keyof typeof parts) => { started.push(name); return parts[name].promise; };
  // The owned-cause Stellar reads stay out: You counts causes from the account's launch rows.
  const exports = appRequire({ forbid: ["@/app/cause-v1-actions", "@/app/cause-v2-actions"], stubs: {
    "@/app/actions": { walletState: () => call("wallet") },
    "@/app/account-actions": { settingsHandle: () => call("handle") },
    "@/app/cause-saved-actions": { readAccountSavedCauses: (owner: string) => { assert.equal(owner, ownerA); return call("saved"); } },
    "@/lib/server/ownedCauseCount": { readOwnedCauseCount: (owner: string, wallet: string) => {
      assert.equal(owner, ownerA); assert.equal(wallet, walletA); return call("count"); } },
    "@/lib/server/userWallet": { currentUserId: () => call("owner"),
      storedWalletPublicKey: (owner: string) => { assert.equal(owner, ownerA); return call("address"); } },
    "@/lib/server/youProfile": { readYouProfile: () => call("profile") },
    "@/lib/server/youCauses": { readYouCauses: () => { started.push("causes"); return Promise.resolve({ ok: false }); } },
    "@/lib/you-causes": { organizedCauses: (causes: unknown[], wallet: string, handle: string | null) => causes.map(cause => ({ cause, wallet, handle })) },
    // Your causes reads the public organizer profile only for You's tabs, never for this overview without them.
    "@/lib/server/causeOrganizer": { readOrganizedCauses: (wallet: string) => { assert.equal(wallet, walletA); return call("organized"); } },
  } })<YouOverviewExports>("@/app/you-read-actions");
  return { started, parts, exports };
}

test("You reads everything in ONE Server Action, every part started at once, each part arriving on its own", async () => {
  const { started, parts, exports } = youOverviewHarness();
  const overview = await exports.youOverview();
  // Nothing waits for anything else but the verified owner (the saved list and the saved wallet address need it).
  assert.deepEqual(started.slice().sort(), ["handle", "owner", "profile"]);
  parts.handle.resolve({ ok: true, handle: "ariq" });
  assert.deepEqual(await overview.handle, { ok: true, handle: "ariq" }, "the @username does not wait for the wallet or the counts");
  let counted: unknown = null; void overview.counts.then(value => { counted = value; });
  parts.owner.resolve(ownerA); await flush();
  assert.ok(started.includes("saved") && started.includes("address")); assert.equal(counted, null);
  // You shows the wallet's address, never its balance: a signed-in account's is its saved address, with no walletState
  // (Horizon) read.
  parts.address.resolve(walletA);
  assert.deepEqual(await overview.wallet, { address: walletA });
  assert.ok(!started.includes("wallet"));
  // "Your causes" comes from the account's launch rows for its own wallet, never from Stellar.
  parts.saved.resolve({ ok: true, causeIds: ["v3-1", "v3-2"] }); await flush();
  assert.ok(started.includes("count")); assert.equal(counted, null);
  parts.count.resolve(3);
  assert.deepEqual(await overview.counts, { ownerId: ownerA, causes: 3, saved: 2 });
  // The profile part (socials, follows, giving) arrives on its own too; a guest gets null.
  parts.profile.resolve(null);
  assert.equal(await overview.profile, null);
  // News, Supported and Saved are asked only by You's profile view, so Settings and the panel never read them.
  assert.equal(await overview.tabs, null);
  assert.ok(!started.includes("causes"));
});

test("You without a saved wallet address reads walletState as before, and an unknown causes count shows no number", async () => {
  const guest = youOverviewHarness();
  const guestOverview = await guest.exports.youOverview();
  guest.parts.owner.resolve(null); await flush();
  assert.ok(guest.started.includes("wallet") && !guest.started.includes("address") && !guest.started.includes("count"));
  guest.parts.wallet.resolve({ ok: false, error: "Your wallet balance is unavailable." });
  assert.deepEqual(await guestOverview.wallet, { ok: false, error: "Your wallet balance is unavailable." });
  assert.deepEqual(await guestOverview.counts, { ownerId: null, causes: null, saved: null });

  // A signed-in account whose wallet row is not there yet (or not readable) gets walletState too, and no causes count.
  const unsaved = youOverviewHarness();
  const unsavedOverview = await unsaved.exports.youOverview();
  unsaved.parts.owner.resolve(ownerA); await flush();
  unsaved.parts.address.resolve(null); unsaved.parts.saved.resolve({ ok: true, causeIds: [] }); await flush();
  assert.ok(unsaved.started.includes("wallet") && !unsaved.started.includes("count"));
  unsaved.parts.wallet.resolve({ address: walletA, pesos: 1 });
  assert.deepEqual(await unsavedOverview.wallet, { address: walletA, pesos: 1 });
  assert.deepEqual(await unsavedOverview.counts, { ownerId: ownerA, causes: null, saved: 0 });
});

test("You's Your causes lists as many causes as its count, Cause v5 included, whatever the public profile shows", async () => {
  const row = (id: number) => ({ routeId: `v5-${id}`, title: `Books ${id}`, photoUrl: null, state: "Open", donatedUnits: "0" });
  const listed = { ok: true, handle: "ariq", causes: [{ version: "v5", id: "8", title: "Books 8", state: "Funding", netTotal: "0" }, { version: "v4", id: "3", title: "Roof", state: "Funding", netTotal: "0" }] };
  const tabs = async (own: () => Promise<unknown[]>, phase = "default") => {
    const calls: string[] = [];
    const exports = appRequire({ stubs: {
      "@/app/actions": { walletState: async () => null }, "@/app/account-actions": { settingsHandle: async () => ({ ok: true }) },
      "@/app/cause-saved-actions": { readAccountSavedCauses: async () => ({ ok: true, causeIds: [] }) },
      "@/lib/server/ownedCauseCount": { readOwnedCauseCount: async () => 3 },
      "@/lib/server/userWallet": { currentUserId: async () => ownerA, storedWalletPublicKey: async () => walletA },
      "@/lib/server/youProfile": { readYouProfile: async () => null }, "@/lib/server/youCauses": { readYouCauses: async () => ({ ok: false }) },
      // The public profile lists a Cause v5 only once the switch is default (causeOrganizer.ts, tested in cause-organizer-lookup).
      "@/lib/server/causeOrganizer": { readOrganizedCauses: async () => phase === "default" ? listed : { ...listed, causes: listed.causes.filter(cause => cause.version !== "v5") } },
      "@/lib/server/causeV5Rollout": { causeV5Phase: () => phase },
      "@/lib/server/causeV5Lists": { ownedCausesV5: async (owner: string, wallet: string) => { calls.push(`${owner}:${wallet}`); return own(); } },
    } })<YouOverviewExports>("@/app/you-read-actions");
    const read = await (await exports.youOverview({ tabs: true })).tabs as { organized: Array<{ route: string; offProfile?: true }> | null };
    return { routes: read.organized?.map(cause => cause.route) ?? null, offProfile: read.organized?.filter(cause => cause.offProfile).map(cause => cause.route) ?? null, calls };
  };
  // v5-7 is hidden, so only its organizer sees it. v5-8 is on the public profile too, and listed once.
  assert.deepEqual(await tabs(async () => [row(8), row(7)]), { routes: ["v5-8", "v5-7", "v4-3"], offProfile: ["v5-7"], calls: [`${ownerA}:${walletA}`] });
  const preview = await tabs(async () => [row(8), row(7)], "preview");
  assert.deepEqual([preview.routes, preview.offProfile], [["v5-8", "v5-7", "v4-3"], ["v5-8", "v5-7"]], "in preview the public profile lists no Cause v5");
  assert.deepEqual((await tabs(async () => { throw new Error("down"); })).routes, null, "never a shorter list");
  assert.deepEqual((await tabs(async () => [row(8)], "off")).calls, [], "off: nothing of Cause v5 is read");
});

test("the causes count is the account's confirmed launches on the pinned deployments, and null rather than a guess", async () => {
  type Result = { data: unknown; error: unknown };
  function counter(results: Record<string, Result>, deployments = [
    { draftsTable: "cause_campaign_v1_drafts", contractId: "CV1" }, { draftsTable: "cause_campaign_v2_drafts", contractId: "CV2" },
    { draftsTable: "cause_campaign_v2_drafts", contractId: "CV3" },
  ]) {
    const queries: Record<string, unknown[][]> = {};
    const admin = { from(table: string) {
      const calls: unknown[][] = queries[table] = [];
      const builder = {
        select: (...args: unknown[]) => { calls.push(["select", ...args]); return builder; },
        eq: (...args: unknown[]) => { calls.push(["eq", ...args]); return builder; },
        in: (...args: unknown[]) => { calls.push(["in", ...args]); return builder; },
        limit: (...args: unknown[]) => { calls.push(["limit", ...args]); return builder; },
        abortSignal: () => Promise.resolve(results[table]),
      };
      return builder;
    } };
    const exports = appRequire({ stubs: {
      "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
      "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
      "@/lib/server/causeDeployments": { pinnedCauseDeployments: () => deployments },
    } })<{ readOwnedCauseCount(owner: string, wallet: string): Promise<number | null> }>("@/lib/server/ownedCauseCount");
    return { count: () => exports.readOwnedCauseCount(ownerA, walletA), queries };
  }
  const published = (n: number) => ({ data: Array.from({ length: n }, () => ({ status: "published" })), error: null });
  const both = counter({ cause_campaign_v1_drafts: published(1), cause_campaign_v2_drafts: published(2) });
  assert.equal(await both.count(), 3);
  assert.deepEqual(both.queries.cause_campaign_v2_drafts, [["select", "status"], ["eq", "owner_id", ownerA],
    ["eq", "creator_wallet", walletA], ["in", "contract_id", ["CV2", "CV3"]], ["in", "status", ["submitted", "published"]], ["limit", 500]]);
  assert.deepEqual(both.queries.cause_campaign_v1_drafts[3], ["in", "contract_id", ["CV1"]]);
  // A launch sent but not yet confirmed may or may not be on Stellar: no number until it is settled.
  assert.equal(await counter({ cause_campaign_v1_drafts: published(0),
    cause_campaign_v2_drafts: { data: [{ status: "published" }, { status: "submitted" }], error: null } }).count(), null);
  assert.equal(await counter({ cause_campaign_v1_drafts: { data: null, error: { message: "down" } }, cause_campaign_v2_drafts: published(2) }).count(), null);
  assert.equal(await counter({ cause_campaign_v1_drafts: published(0), cause_campaign_v2_drafts: published(500) }).count(), null);
  assert.equal(await counter({ cause_campaign_v1_drafts: published(0), cause_campaign_v2_drafts: published(0) }).count(), 0);
  assert.equal(await counter({}, []).count(), null);
});

test("You's screen calls only that one Server Action, and shows counts only for the account the photo read verified", () => {
  const settings = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(settings, /import \{ youOverview, type YouCounts \} from "@\/app\/you-read-actions";/);
  assert.doesNotMatch(settings, /from "@\/app\/(actions|account-actions|cause-saved-actions|cause-v1-actions|cause-v2-actions)"/);
  assert.equal(settings.match(/youOverview\(/g)?.length, 1);
  const counts = appRequire()<{ useAccountCounts(owner: string | null, counts: unknown): unknown }>("@/components/screens/useAccountCounts");
  assert.deepEqual(counts.useAccountCounts(ownerA, { ownerId: ownerA, causes: 3, saved: 2 }), { causes: 3, saved: 2 });
  assert.deepEqual(counts.useAccountCounts(ownerA, { ownerId: ownerB, causes: 3, saved: 2 }), { causes: null, saved: null });
  assert.deepEqual(counts.useAccountCounts(null, { ownerId: ownerA, causes: 3, saved: 2 }), { causes: null, saved: null });
});

test("the vault's partner assignment is a private GET read beside the pool, with the Server Action's own answer", async () => {
  const calls: unknown[][] = [];
  const route = appRequire({ stubs: {
    "@/app/disaster-v4-actions": { disasterV4PartnerAssignment: async (...args: unknown[]) => { calls.push(args); return { ok: true, assignment: null, viewer: null, released: false }; } },
  } })<{ dynamic: string; GET(request: Request): Promise<Response> }>("@/app/api/vault/partner-assignment/route");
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

test("Your causes: the public organizer profile is read only for an account whose launch rows say it started causes", async () => {
  async function tabsWith(count: number | null) {
    const { started, parts, exports } = youOverviewHarness();
    const overview = await exports.youOverview({ tabs: true });
    parts.owner.resolve(ownerA); parts.address.resolve(walletA); parts.saved.resolve({ ok: true, causeIds: [] });
    parts.profile.resolve({ gifts: [] }); parts.count.resolve(count); for (let i = 0; i < 5; i++) await flush();
    return { started, parts, tabs: overview.tabs };
  }
  const none = await tabsWith(0);
  assert.deepEqual(await none.tabs, { ok: false, organized: [] });
  assert.ok(!none.started.includes("organized"), "no organizer read for an account that started no cause");

  const some = await tabsWith(2);
  assert.ok(some.started.includes("organized"));
  some.parts.organized.resolve({ handle: "ariq", causes: ["v4-1"] });
  assert.deepEqual(await some.tabs, { ok: false, organized: [{ cause: "v4-1", wallet: walletA, handle: "ariq" }] });

  // A count the rows cannot confirm (null) still reads; an unread profile is null, never an empty list.
  const unknown = await tabsWith(null);
  unknown.parts.organized.resolve(null);
  assert.deepEqual(await unknown.tabs, { ok: false, organized: null });
});
