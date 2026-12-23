import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import type { UsernameStatus, UsernameSaveResult } from "../lib/username-onboarding.ts";
import type { UsernameClaim } from "../components/UsernameOnboarding.tsx";
import { usernameOnboardingCopy } from "../lib/i18n/username-onboarding.ts";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const required = (id = ownerId): UsernameStatus => ({ status: "required", ownerId: id, address });
const ready = (id = ownerId, handle = "fixture_user"): UsernameStatus => ({ status: "ready", ownerId: id, address, handle });
function deferred<T>() { let resolve!: (x: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; }
async function flush() { for (let n = 0; n < 20; n++) await Promise.resolve(); }
type Effect = { callback: () => void | (() => void); deps: readonly unknown[]; cleanup?: () => void };
type Node = React.ReactElement<Record<string, unknown>>;
type Availability = "available" | "taken" | "invalid" | "unavailable";

// Actual component handlers and effects run with isolated Auth/read/write
// boundaries. This is test-double evidence, not a new Gmail E2E registration.
function setup(locale: Locale = "en", preview = false, configured = true, props?: Record<string, unknown>) {
  let query = "", web = false;
  let cursor = 0; const cells: unknown[] = []; const setters: ((x: unknown) => void)[] = []; const effects = new Map<number, Effect>(); const scheduled = new Map<number, Effect>();
  let authCallback: (event: string, session: unknown) => void = () => {};
  const reads: { owner: string; refresh: boolean; result: ReturnType<typeof deferred<UsernameStatus>> }[] = [];
  const writes: { owner: string; name: string; result: ReturnType<typeof deferred<UsernameSaveResult>> }[] = [];
  const lookups: { name: string; result: ReturnType<typeof deferred<Availability>> }[] = [];
  const timers: (() => void)[] = [];
  const calls = { asked: 0, replacements: [] as string[], backs: 0, toasts: [] as string[], subscriptions: 0, unsubscriptions: 0, statusChecks: [] as string[], backFallbacks: [] as string[] };
  const localStorage = new Map<string, string>();
  let transactionResult: unknown = { ok: false, pending: true, hash: "a".repeat(64), error: "Still pending" };
  const hooks = {
    // A state setter keeps one identity for the component's life, as React's does.
    useState(initial: unknown) { const n = cursor++; if (!(n in cells)) cells[n] = initial; return [cells[n], setters[n] ??= (x: unknown) => { cells[n] = typeof x === "function" ? x(cells[n]) : x; }]; },
    useRef(initial: unknown) { const n = cursor++; return cells[n] ?? (cells[n] = { current: initial }); },
    useCallback(callback: unknown, deps: readonly unknown[]) {
      const n = cursor++; const prev = cells[n] as { callback: unknown; deps: readonly unknown[] } | undefined;
      if (!prev || deps.some((x, i) => !Object.is(x, prev.deps[i]))) cells[n] = { callback, deps };
      return (cells[n] as { callback: unknown }).callback;
    },
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++; const prev = effects.get(n);
      if (!prev || deps.length !== prev.deps.length || deps.some((x, i) => !Object.is(x, prev.deps[i]))) scheduled.set(n, { callback, deps });
    },
  };
  const component = appRequire({ globals: {
    document: { getElementById(id: string) { assert.equal(id, "phone-layer"); return { id }; } },
    window: {
      setTimeout(callback: () => void) { timers.push(callback); return timers.length; }, clearTimeout() {},
      localStorage: { getItem(key: string) { return localStorage.get(key) ?? null; }, setItem(key: string, value: string) { localStorage.set(key, value); } },
    },
  }, stubs: {
    react: hooks,
    "react-dom": { createPortal: (node: React.ReactNode) => node },
    "next/navigation": { useSearchParams: () => new URLSearchParams(query), useRouter: () => ({ replace: (p: string) => calls.replacements.push(p) }) },
    "@/app/username-onboarding-actions": { completeUsername(owner: string, username: string) { const result = deferred<UsernameSaveResult>(); writes.push({ owner, name: username, result }); return result.promise; } },
    "@/app/username/actions": { checkUsernameAvailability(username: string) { const result = deferred<Availability>(); lookups.push({ name: username, result }); return result.promise; } },
    "@/app/actions": { async checkSubmittedTransaction(hash: string) { calls.statusChecks.push(hash); return transactionResult; } },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(cb: typeof authCallback) { calls.subscriptions++; authCallback = cb; return { data: { subscription: { unsubscribe() { calls.unsubscriptions++; } } } }; } } }) },
    "@/lib/supabase/env": { supabaseConfigured: () => configured },
    "@/lib/local-preview": { isLocalPreview: preview, PREVIEW_USERNAME_KEY: "preview-username" },
    "@/lib/username-onboarding-client": { usernameOnboardingReader: {
      setOwner() {}, async read(owner: string, refresh = false) { const result = deferred<UsernameStatus>(); reads.push({ owner, refresh, result }); return result.promise; },
    } },
    "@/lib/entry-toast": { showToast: (text: string) => calls.toasts.push(text) },
    "@/lib/ui/useGoBack": { useGoBack: (fallback: string) => { calls.backFallbacks.push(fallback); return () => { calls.backs++; }; } },
    "@/lib/ui/username-ask": { noteUsernameAsked() { calls.asked++; } },
    "@/lib/analytics": { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) },
    "@/components/I18nProvider": { useT: () => ({ locale }) },
    "@/components/WebView": { useWebLayoutShown: () => web },
    "@/components/web/WebEntryCard": { default: ({ children }: { children: React.ReactNode }) => React.createElement("div", { "data-web-entry": "" }, children) },
    "@/lib/ui/private-cache": instantTapStub("@/lib/ui/private-cache"),
  } })<{ default: (props?: Record<string, unknown>) => React.ReactElement | null }>("@/components/UsernameOnboarding");
  function render() { cursor = 0; const tree = props ? component.default(props) : component.default(); const pending = [...scheduled.entries()]; scheduled.clear();
    for (const [n, effect] of pending) { effects.get(n)?.cleanup?.(); effects.set(n, { ...effect, cleanup: effect.callback() || undefined }); } return tree;
  }
  function settle() { render(); return render(); }
  function nodes(value: unknown): Node[] { if (Array.isArray(value)) return value.flatMap(nodes); if (!React.isValidElement<Record<string, unknown>>(value)) return []; return [value, ...nodes(value.props.children)]; }
  const html = () => { const tree = settle(); return tree ? renderToStaticMarkup(tree) : ""; };
  const all = () => nodes(settle());
  const input = () => all().find(x => x.type === "input");
  const claimButton = () => { const found = all().find(x => x.type === "button" && x.props.className === "btn btnPrimary"); assert.ok(found); return found; };
  const type = (value: string) => { const field = input(); assert.ok(field); (field.props.onChange as (e: unknown) => void)({ target: { value } }); settle(); };
  const runTimers = async () => { while (timers.length) timers.shift()!(); await flush(); settle(); };
  // The pinned Claim button submits the screen's form; awaiting the form's handler awaits the claim.
  const claim = () => { assert.equal(claimButton().props.disabled, false, "Claim must be enabled"); return submit(); };
  const submit = () => { const form = all().find(x => x.type === "form"); assert.ok(form); return (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} }); };
  const retry = () => { const found = all().find(x => x.type === "button" && x.props.children === usernameOnboardingCopy(locale).retry); assert.ok(found); (found.props.onClick as () => void)(); };
  return { render: settle, nodes, html, input, claimButton, type, runTimers, claim, submit, retry, reads, writes, lookups, calls, localStorage, all,
    auth(id: string | null, event = "INITIAL_SESSION", anonymous = false) { authCallback(event, id ? { user: { id, is_anonymous: anonymous } } : null); },
    query(next: string) { query = next; }, web() { web = true; }, txResult(next: unknown) { transactionResult = next; }, cleanup() { for (const effect of effects.values()) effect.cleanup?.(); },
  };
}
async function load(h: ReturnType<typeof setup>, value: UsernameStatus = required()) {
  h.render(); h.auth(ownerId); await flush(); assert.equal(h.reads.length, 1); h.reads[0].result.resolve(value); await flush(); h.render();
}
async function available(h: ReturnType<typeof setup>, name = "fixture_user", result: Availability = "available", typed = name) {
  h.type(typed); await h.runTimers(); const lookup = h.lookups.at(-1); assert.ok(lookup); assert.equal(lookup.name, name); lookup.result.resolve(result); await flush(); h.render();
}

test("guest and anonymous visitors are sent to Sign in and never claim or read an owner", async () => {
  const h = setup(); h.render(); h.auth(null); await flush(); h.render();
  assert.deepEqual(h.calls.replacements, ["/signin?next=%2Fusername"]); assert.equal(h.html(), "");
  const anonymous = setup(); anonymous.render(); anonymous.auth(ownerId, "INITIAL_SESSION", true); await flush(); anonymous.render();
  assert.deepEqual(anonymous.calls.replacements, ["/signin?next=%2Fusername"]); assert.equal(anonymous.reads.length, 0); assert.equal(anonymous.writes.length, 0);
});
test("the claim offered at sign-in lets Back skip on to where the sign-in was going; elsewhere Back keeps Home", async () => {
  for (const [query, fallback] of [["next=%2Fdonate%2Fv2-5&signin=1", "/donate/v2-5"], ["next=%2Fapp&signin=1", "/app"],
    ["next=/receive", "/app"], ["", "/app"], ["signin=1", "/app"], ["next=%2Fsend%3Fto%3Dx&signin=1", "/app"]] as const) {
    const h = setup(); h.query(query); h.render();
    assert.equal(h.calls.backFallbacks.at(-1), fallback, query);
    // Asked at the end of a sign-in: Home's popup waits a day, however this step is left (Ariq, 23 Dec 2026).
    assert.equal(h.calls.asked, query.includes("signin=1") ? 1 : 0, query);
  }
  // Claiming there still goes on to `next`, with the usual toast.
  const h = setup(); h.query("next=%2Fdonate%2Fv2-5&signin=1"); await load(h); await available(h);
  const claimed = h.claim(); h.writes[0].result.resolve({ ok: true, ownerId, handle: "fixture_user" }); await claimed; await flush();
  assert.deepEqual(h.calls.replacements, ["/donate/v2-5"]); assert.equal(h.calls.backs, 0);
});
test("on a computer the claim is a card on Sign in's stage, with Claim right under the field and no pinned bar", async () => {
  const phone = setup(); await load(phone); await available(phone);
  assert.match(phone.html(), /class="ctaBar" data-dock="true"/); assert.doesNotMatch(phone.html(), /data-web-entry|data-web-card|webActions/);
  const h = setup(); h.web(); await load(h); await available(h);
  const html = h.html();
  assert.match(html, /<div data-web-entry=""><form id="username-form"[^>]*data-web-card=""/);
  assert.match(html, /<input id="username"[\s\S]*<div class="webActions"><button type="submit" form="username-form"/);
  assert.doesNotMatch(html, /ctaBar|data-dock/);
  // The same claim, written once.
  const claimed = h.claim(); assert.equal(h.writes.length, 1); h.writes[0].result.resolve({ ok: true, ownerId, handle: "fixture_user" }); await claimed; await flush();
  assert.deepEqual(h.calls.toasts.length, 1);
  // A sheet over Donate keeps its own form: never a stage inside a popup.
  const sheet = setup("en", false, true, { sheet: { onClaimed() {}, onCancel() {} } }); sheet.web(); await load(sheet);
  assert.doesNotMatch(sheet.html(), /data-web-entry|webActions/);
});
test("a guest keeps a safe next through Sign in, and an unsafe next is dropped", async () => {
  const h = setup(); h.query("next=/receive"); h.render(); h.auth(null); await flush(); h.render();
  assert.deepEqual(h.calls.replacements, [`/signin?next=${encodeURIComponent("/username?next=%2Freceive")}`]);
  const unsafe = setup(); unsafe.query("next=//evil.example"); unsafe.render(); unsafe.auth(null); await flush(); unsafe.render();
  assert.deepEqual(unsafe.calls.replacements, ["/signin?next=%2Fusername"]);
});
test("an existing username is shown read-only without a write, a toast or a redirect", async () => {
  const h = setup(); await load(h, ready());
  assert.equal(h.input()!.props.readOnly, true); assert.equal(h.input()!.props.value, "fixture_user");
  assert.ok(h.html().includes(entryCopy("en", "@{name} is your username.", { name: "fixture_user" })));
  assert.equal(h.claimButton().props.disabled, true); assert.equal(h.writes.length, 0); assert.deepEqual(h.calls.toasts, []); assert.deepEqual(h.calls.replacements, []);
});
test("a slow initial read never offers the claim field to an existing account", async () => {
  const h = setup(); h.render(); h.auth(ownerId); await flush();
  assert.equal(h.reads.length, 1); assert.equal(h.input(), undefined, "checking is not evidence that a username needs claiming");
  assert.ok(h.html().includes(usernameOnboardingCopy("en").checking));
  h.auth(ownerId, "TOKEN_REFRESHED"); await flush(); assert.equal(h.reads.length, 1);
  h.reads[0].result.resolve(ready()); await flush(); assert.equal(h.input()!.props.readOnly, true);
});
test("the editable field appears only after the registry confirms the name is missing", async () => {
  const h = setup(); h.render(); h.auth(ownerId); await flush(); assert.equal(h.input(), undefined);
  h.reads[0].result.resolve(required()); await flush(); assert.equal(h.input()!.props.readOnly, false);
});
test("verification failures offer recovery without asking to claim an existing username", async () => {
  const h = setup(); await load(h, { status: "unavailable" });
  assert.equal(h.input(), undefined); assert.ok(h.html().includes(usernameOnboardingCopy("en").unavailable));
  assert.equal(h.claimButton().props.disabled, true);
});
for (const locale of LOCALES) test(`${locale}: the optional screen has Back, the source copy, a labelled field and no blocking dialog`, async () => {
  const h = setup(locale); await load(h); const html = h.html();
  for (const phrase of ["Choose a username", "People send you money by this name.", "You can't change your username after you claim it.", "3 to 32 letters, numbers or underscores.", "Claim"] as const)
    assert.ok(html.includes(entryCopy(locale, phrase).replaceAll("'", "&#x27;")), `${locale}: ${phrase}`);
  assert.match(html, new RegExp(`aria-label="${entryCopy(locale, "Back")}"`)); assert.doesNotMatch(html, /<dialog/);
  assert.equal(h.input()!.props["aria-label"], entryCopy(locale, "Username")); assert.equal(h.input()!.props.maxLength, 33);
  assert.equal(h.claimButton().props.disabled, true);
});
test("Receive's reason replaces the first line when it asked for the claim", async () => {
  const h = setup(); h.query("next=/receive"); await load(h);
  assert.ok(h.html().includes(entryCopy("en", "You need a username to receive money. People send to it by name.")));
});
test("available and taken are read from the registry as the person types, and a stale answer is ignored", async () => {
  const h = setup(); await load(h);
  h.type("ab"); await h.runTimers(); assert.equal(h.lookups.length, 0, "two characters are still being typed");
  h.type("first_name"); await h.runTimers(); h.type("@Second_Name"); await h.runTimers();
  assert.deepEqual(h.lookups.map(x => x.name), ["first_name", "second_name"]);
  h.lookups[1].result.resolve("taken"); await flush(); h.lookups[0].result.resolve("available"); await flush();
  assert.ok(h.html().includes(entryCopy("en", "@{name} is taken. Try another.", { name: "second_name" }))); assert.equal(h.claimButton().props.disabled, true);
  await available(h, "free_name"); assert.ok(h.html().includes(entryCopy("en", "@{name} is available", { name: "free_name" })));
  assert.equal(h.claimButton().props.disabled, false);
  h.type("bad name"); await h.runTimers(); assert.ok(h.html().includes(entryCopy("en", "Use 3–32 letters, numbers or underscores.")));
  assert.equal(h.claimButton().props.disabled, true); assert.equal(h.lookups.length, 3);
});
test("claim normalizes input, locks duplicate submission and continues only after verified success", async () => {
  const h = setup(); h.query("next=/receive"); await load(h); await available(h, "fixture_user", "available", " @Fixture_User ");
  const first = h.claim(); const second = h.submit();
  assert.equal(h.writes.length, 1); assert.equal(h.writes[0].owner, ownerId); assert.equal(h.writes[0].name, "fixture_user");
  assert.deepEqual(h.calls.toasts, []); assert.equal(h.input()!.props.disabled, true);
  h.writes[0].result.resolve({ ok: true, ownerId, handle: "fixture_user" }); await first; await second;
  assert.deepEqual(h.calls.toasts, [entryCopy("en", "@{name} is yours", { name: "fixture_user" })]);
  assert.deepEqual(h.calls.replacements, ["/receive"]); assert.equal(h.calls.backs, 0);
});
test("without next a claim goes back where it began", async () => {
  const h = setup(); await load(h); await available(h); const promise = h.claim();
  h.writes[0].result.resolve({ ok: true, ownerId, handle: "fixture_user" }); await promise;
  assert.equal(h.calls.backs, 1); assert.deepEqual(h.calls.replacements, []);
});
test("an invalid username never invokes registration", async () => {
  const h = setup(); await load(h); h.type("bad name"); await h.submit(); assert.equal(h.writes.length, 0); assert.match(h.html(), /role="alert"/);
});
for (const code of ["taken", "failed", "invalid"] as const) test(`a ${code} response stays on the screen with retryable input`, async () => {
  const h = setup(); await load(h); await available(h); const promise = h.claim(); h.writes[0].result.resolve({ ok: false, code }); await promise;
  const words = code === "taken" ? entryCopy("en", "@{name} is taken. Try another.", { name: "fixture_user" }) : usernameOnboardingCopy("en")[code];
  assert.ok(h.html().includes(words)); assert.deepEqual(h.calls.toasts, []); assert.equal(h.input()!.props.disabled, false);
});
test("a pending outcome blocks another claim and checks the existing hash read-only", async () => {
  const h = setup(); await load(h); await available(h); const promise = h.claim(); h.writes[0].result.resolve({ ok: false, code: "pending", hash: "a".repeat(64) }); await promise;
  assert.equal(h.input(), undefined); assert.ok(h.html().includes(usernameOnboardingCopy("en").pending)); assert.equal(h.claimButton().props.disabled, true);
  h.retry(); await flush(); assert.deepEqual(h.calls.statusChecks, ["a".repeat(64)]); assert.equal(h.writes.length, 1);
  assert.equal(h.reads[1].refresh, true); h.reads[1].result.resolve(ready()); await flush();
  assert.deepEqual(h.calls.toasts, [entryCopy("en", "@{name} is yours", { name: "fixture_user" })]);
});
test("a transport rejection never reports success or enables a blind resubmit", async () => {
  const h = setup(); await load(h); await available(h); const promise = h.claim(); h.writes[0].result.reject(Error("Transport interrupted")); await promise;
  assert.equal(h.input(), undefined); assert.ok(h.html().includes(usernameOnboardingCopy("en").pending)); assert.deepEqual(h.calls.toasts, []);
  assert.equal(h.claimButton().props.disabled, true);
});
test("a confirmed failed transaction allows a fresh claim only after a fresh owner read", async () => {
  const h = setup(); await load(h); await available(h); const promise = h.claim(); h.writes[0].result.resolve({ ok: false, code: "pending", hash: "a".repeat(64) }); await promise;
  h.txResult({ ok: false, error: "Confirmed failure" }); h.retry(); await flush(); h.reads[1].result.resolve(required()); await flush();
  assert.equal(h.input()!.props.readOnly, false); assert.equal(h.writes.length, 1);
});
test("an account switch clears the old input at once and discards a delayed old save", async () => {
  const h = setup(); await load(h); await available(h, "old_name"); const promise = h.claim();
  h.auth(otherId, "SIGNED_IN"); await flush(); assert.doesNotMatch(h.html(), /old_name/);
  h.reads[1].result.resolve(required(otherId)); await flush(); h.writes[0].result.resolve({ ok: true, ownerId, handle: "old_name" }); await promise;
  assert.deepEqual(h.calls.toasts, []); assert.equal(h.input()!.props.value, "");
});
test("a late owner read cannot release the new owner's field", async () => {
  const h = setup(); h.render(); h.auth(ownerId); await flush(); h.auth(otherId, "SIGNED_IN"); await flush();
  h.reads[1].result.resolve(required(otherId)); await flush(); h.reads[0].result.resolve(ready()); await flush();
  assert.equal(h.input()!.props.readOnly, false);
});
test("an unexpected response owner fails closed", async () => {
  const h = setup(); await load(h, ready(otherId)); assert.ok(h.html().includes(usernameOnboardingCopy("en").unavailable)); assert.equal(h.input(), undefined);
});
test("token refresh does not refetch the registry, and leaving unsubscribes", async () => {
  const h = setup(); await load(h, ready()); h.auth(ownerId, "TOKEN_REFRESHED"); h.render(); await flush();
  assert.equal(h.reads.length, 1); assert.equal(h.calls.subscriptions, 1); h.cleanup(); assert.equal(h.calls.unsubscriptions, 1);
});
test("a missing wallet offers setup, not a registry write or an invented identity", async () => {
  const h = setup(); await load(h, { status: "wallet_missing", ownerId }); assert.match(h.html(), /\/wallet\/setup\?next=%2Fusername/);
  assert.equal(h.input(), undefined); assert.equal(h.writes.length, 0);
});
test("without Supabase the screen sends the visitor to Sign in and reads nothing", async () => {
  const h = setup("en", false, false); h.render(); h.render();
  assert.deepEqual(h.calls.replacements, ["/signin?next=%2Fusername"]); assert.equal(h.calls.subscriptions, 0); assert.equal(h.reads.length, 0);
});
test("local demonstration cannot hit Auth or registry mutations", async () => {
  const h = setup("en", true); h.render(); h.type("local_name"); await h.runTimers(); await h.claim();
  assert.equal(h.localStorage.get("preview-username"), "local_name"); assert.equal(h.calls.backs, 1);
  assert.equal(h.calls.subscriptions, 0); assert.equal(h.reads.length, 0); assert.equal(h.writes.length, 0); assert.equal(h.lookups.length, 0);
});

// Claim in place (Cause donate Review, owner request 4 Dec 2026): the same form in a sheet hands the name back.
function sheetSetup() {
  const handed: Array<[string, boolean]> = []; const cancels: boolean[] = []; const busy: boolean[] = [];
  const h = setup("en", false, true, { sheet: { onClaimed: (name: string, submitted: boolean) => handed.push([name, submitted]),
    onCancel: (submitted: boolean) => cancels.push(submitted), onBusy: (value: boolean) => busy.push(value) } });
  return { h, handed, cancels, busy };
}
const sheetSubmit = (h: ReturnType<typeof setup>) => { const found = h.all().find(x => x.type === "button" && x.props.type === "submit"); assert.ok(found); return found; };
const sheetCancel = (h: ReturnType<typeof setup>) => { const found = h.all().find(x => x.type === "button" && x.props.children === entryCopy("en", "Cancel")); assert.ok(found); return found; };

test("in a sheet, a claim hands the registry's name back as sent from the account, and never navigates", async () => {
  const { h, handed, busy } = sheetSetup(); await load(h); await available(h);
  const html = h.html();
  assert.match(html, /data-testid="username-sheet"/); assert.doesNotMatch(html, /data-testid="username-screen"/);
  assert.doesNotMatch(html, new RegExp(`aria-label="${entryCopy("en", "Back")}"`), "the sheet has no screen header");
  assert.equal(sheetSubmit(h).props.disabled, false);
  const promise = h.submit();
  assert.equal(busy.at(-1), true, "the flow underneath knows a claim is being written");
  h.writes[0].result.resolve({ ok: true, ownerId, handle: "fixture_user" }); await promise; h.render();
  assert.deepEqual(handed, [["fixture_user", true]], "a registration was sent from the account");
  assert.equal(busy.at(-1), false);
  assert.deepEqual(h.calls.toasts, [entryCopy("en", "@{name} is yours", { name: "fixture_user" })]);
  assert.deepEqual(h.calls.replacements, []); assert.equal(h.calls.backs, 0);
  h.render(); assert.equal(handed.length, 1, "handed back once");
});
test("in a sheet, an account that already has a username hands it back as not sent, without a write or a toast", async () => {
  const { h, handed } = sheetSetup(); await load(h, ready()); h.render();
  assert.deepEqual(handed, [["fixture_user", false]]); assert.equal(h.writes.length, 0); assert.deepEqual(h.calls.toasts, []);
  assert.deepEqual(h.calls.replacements, []); assert.equal(h.calls.backs, 0);
});
test("in a sheet, Cancel closes with nothing claimed, and says whether a claim was already sent", async () => {
  const { h, handed, cancels } = sheetSetup(); await load(h);
  (sheetCancel(h).props.onClick as () => void)();
  assert.deepEqual(cancels, [false]); assert.deepEqual(handed, []); assert.equal(h.writes.length, 0); assert.deepEqual(h.calls.replacements, []);
  // A claim left pending was sent from the account: Cancel says so, so the flow can prepare its own transaction again.
  const pending = sheetSetup(); await load(pending.h); await available(pending.h);
  const promise = pending.h.submit(); pending.h.writes[0].result.resolve({ ok: false, code: "pending", hash: "a".repeat(64) }); await promise;
  assert.equal(sheetCancel(pending.h).props.disabled, false);
  (sheetCancel(pending.h).props.onClick as () => void)();
  assert.deepEqual(pending.cancels, [true]); assert.deepEqual(pending.handed, []);
});
test("in a sheet, Cancel is disabled while a claim is being written", async () => {
  const { h } = sheetSetup(); await load(h); await available(h);
  const promise = h.submit();
  assert.equal(sheetCancel(h).props.disabled, true);
  h.writes[0].result.resolve({ ok: false, code: "taken" }); await promise;
  assert.equal(sheetCancel(h).props.disabled, false);
});
test("over Home, the account the registry just named as unnamed gets the field at once, with no second read, and says itself that it worked", async () => {
  // The popup's own drawing (components/UsernameAtWork.tsx) stands in as "face": what it is handed is what it shows.
  const setupFor = (unnamed: string) => { const cancels: boolean[] = []; const handed: string[] = [];
    return { cancels, handed, h: setup("en", false, true, { sheet: { unnamed, Face: "face", onClaimed: (name: string) => handed.push(name), onCancel: (sent: boolean) => cancels.push(sent) } }) }; };
  const face = (h: ReturnType<typeof setup>) => { const found = h.all().find(x => (x.type as unknown) === "face"); assert.ok(found); return found.props as unknown as UsernameClaim; };
  const typed = async (h: ReturnType<typeof setup>, result: Availability = "available", name = "Fixture_User") => { face(h).onText(name); h.render(); assert.equal(face(h).status, "checking");
    await h.runTimers(); h.lookups.at(-1)!.result.resolve(result); await flush(); h.render(); };
  const submit = async (h: ReturnType<typeof setup>, result: UsernameSaveResult) => { face(h).onSubmit({ preventDefault() {} } as never); await flush(); assert.equal(face(h).busy, true);
    assert.equal(face(h).claimed, null, "nothing is claimed while it is being sent"); h.writes.at(-1)!.result.resolve(result); await flush(); h.render(); };
  const { h, cancels, handed } = setupFor(ownerId);
  h.render(); assert.equal(face(h).recovery, null, "the field, never a checking line first");
  h.auth(ownerId); await flush(); h.render();
  assert.equal(h.reads.length, 0); assert.equal(face(h).recovery, null); assert.equal(h.calls.asked, 0, "the popup notes that itself");
  assert.deepEqual([face(h).status, face(h).canClaim], ["typing", false]);
  face(h).onClose(); assert.deepEqual(cancels, [false]);
  await typed(h, "taken", "maria"); assert.deepEqual([face(h).status, face(h).canClaim], ["taken", false]);
  await typed(h); assert.deepEqual([face(h).status, face(h).canClaim], ["available", true]);
  const hash = "c".repeat(64); await submit(h, { ok: true, ownerId, handle: "fixture_user", hash });
  assert.deepEqual(face(h).claimed, { handle: "fixture_user", hash }); assert.deepEqual(handed, ["fixture_user"]);
  assert.deepEqual(h.calls.toasts, [], "the popup says it, not a toast"); assert.deepEqual(h.calls.replacements, []);
  // The account had its name already: no transaction of this claim, and none is made up from what came back.
  for (const without of [undefined, "javascript:alert(1)"]) { const had = setupFor(ownerId); had.h.render(); had.h.auth(ownerId); await flush(); await typed(had.h);
    await submit(had.h, { ok: true, ownerId, handle: "older_name", hash: without }); assert.deepEqual(face(had.h).claimed, { handle: "older_name", hash: null }); }
  // An unsettled claim: a card says so in the field's place, and success waits for the registry. Its transaction is shown
  // only when Testnet confirms it and the registry gives the name it was sent for.
  for (const [confirmed, registered, shown] of [[true, "fixture_user", hash], [true, "other_name", null], [false, "fixture_user", null]] as const) {
    const late = setupFor(ownerId); late.h.render(); late.h.auth(ownerId); await flush(); await typed(late.h);
    await submit(late.h, { ok: false, code: "pending", hash }); assert.ok(face(late.h).recovery); assert.equal(face(late.h).claimed, null);
    late.h.txResult(confirmed ? { ok: true, hash, link: "" } : { ok: false, pending: true, hash, error: "Still pending" });
    const again = late.h.nodes(face(late.h).recovery).find(x => x.type === "button"); assert.ok(again); (again.props.onClick as () => void)(); await flush();
    assert.equal(face(late.h).claimed, null); late.h.reads.at(-1)!.result.resolve(ready(ownerId, registered)); await flush(); late.h.render();
    assert.deepEqual(face(late.h).claimed, { handle: registered, hash: shown }); assert.deepEqual(late.h.calls.statusChecks, [hash]);
  }
  // Signed out in another tab: a guest never keeps the popup.
  const out = setupFor(ownerId); out.h.render(); out.h.auth(ownerId); await flush(); out.h.render(); assert.deepEqual(out.cancels, []);
  out.h.auth(null, "SIGNED_OUT"); await flush(); out.h.render(); assert.ok(out.cancels.length > 0); assert.deepEqual(out.h.calls.replacements, []);
  // Another account signed in meanwhile: the popup was not for it, so it closes and nothing is read or shown for it.
  const other = setupFor(ownerId); other.h.render(); other.h.auth(otherId); await flush(); other.h.render();
  assert.ok(other.cancels.length > 0); assert.deepEqual(other.h.reads, []); assert.deepEqual(other.handed, []); assert.equal(face(other.h).claimed, null);
});
test("in a sheet, a guest is not sent to Sign in: the flow underneath stays", async () => {
  const { h, handed } = sheetSetup(); h.render(); h.auth(null); await flush(); h.render();
  assert.deepEqual(h.calls.replacements, []); assert.deepEqual(handed, []);
  assert.ok(h.html().includes(usernameOnboardingCopy("en").unavailable));
});
