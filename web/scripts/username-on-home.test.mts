import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { entryCopy } from "../lib/i18n/home-entry.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { ASK_AGAIN_MS } from "../lib/ui/username-ask.ts";
import { appRequire } from "./app-require.ts";

// Home's "Choose a username" popup (Ariq, 23 Dec 2026): components/UsernameOnHome.tsx decides when,
// components/UsernameHomeSheet.tsx draws it. The real components run here with a fake Home around them.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const owner = "00000000-0000-4000-8000-000000000001";
const HOUR = 60 * 60_000;
type Node = React.ReactElement<Record<string, unknown>>;

/** A device: what it stored, its clock, and whether storage takes writes. `load()` is a page load on it. */
function device({ fullStorage = false } = {}) {
  const store = new Map<string, string>([["salapi.home-tour.v1", "1"]]);
  const clock = { now: Date.parse("2026-12-23T03:00:00Z") };
  const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem(key: string, value: string) { if (fullStorage) throw Error("QuotaExceededError"); store.set(key, value); } };
  function load(options: { name?: string | null; status?: string; cookie?: boolean; owner?: string | null; path?: string } = {}) {
    // Home as the popup sees it. `name`: Home's own read (null: none, undefined: not read yet).
    const home = { name: "name" in options ? options.name : null, status: options.status ?? "required", cookie: options.cookie ?? true,
      owner: "owner" in options ? options.owner ?? null : owner, path: options.path ?? "/app", quiet: true, update: "none", pendingAction: false, typing: false };
    let reads = 0, imports = 0, cursor = 0;
    let tick: (() => void) | null = null;
    let effect: { home: unknown; cleanup?: () => void } | null = null;
    const cells: unknown[] = [];
    const hooks = {
      useState(initial: unknown) { const n = cursor++; if (!(n in cells)) cells[n] = initial; return [cells[n], (value: unknown) => { cells[n] = value; }]; },
      useEffect(run: () => void | (() => void), deps: unknown[]) { if (effect && Object.is(effect.home, deps[0])) return; effect?.cleanup?.(); effect = { home: deps[0] }; effect.cleanup = run() || undefined; },
    };
    const window = { localStorage, sessionStorage: {}, location: { search: "" }, setInterval(run: () => void) { tick = run; return 1; }, clearInterval() { tick = null; } };
    const FakeDate = class extends Date { static now() { return clock.now; } };
    const app = appRequire({ stubs: {
      react: hooks,
      "next/navigation": { usePathname: () => home.path },
      "@/lib/app-update": { appUpdate: { state: () => home.update } },
      "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/supabase/client": { hasAuthCookie: () => home.cookie },
      "@/lib/supabase/env": { supabaseConfigured: () => true },
      "@/lib/ui/auto-update": { readGuards: () => ({ pendingAction: home.pendingAction }) },
      "@/lib/ui/home-quiet": { homeIsQuiet: () => home.quiet },
      "@/lib/ui/private-cache": { knownOwner: () => home.owner,
        readCached: (id: string | null) => id && home.name !== undefined ? { value: { ownerId: id, handle: home.name } } : null },
      "@/lib/username-onboarding-client": { usernameOnboardingReader: { setOwner() {},
        async read() { reads++; if (home.status === "throws") throw Error("offline"); return { status: home.status, ownerId: owner }; } } },
      get "@/components/UsernameHomeSheet"() { imports++; return { default: "popup" }; },
    }, globals: { window, document: { activeElement: { matches: () => home.typing } }, Date: FakeDate } });
    const note = app<typeof import("../lib/ui/username-ask.ts")>("@/lib/ui/username-ask");
    const component = app<{ default: () => Node | null }>("@/components/UsernameOnHome");
    const render = () => { cursor = 0; component.default(); cursor = 0; return component.default(); };
    /** Seconds on Home, a look every two of them. */
    async function wait(seconds: number) { for (let at = 0; at < seconds; at += 2) { clock.now += 2000; tick?.(); for (let n = 0; n < 20; n++) await Promise.resolve(); render(); } }
    const shown = () => render()?.props.open === true;
    render();
    return { home, wait, shown, close: () => { (render()!.props.onClose as () => void)(); render(); }, leave: () => { effect?.cleanup?.(); },
      note, get reads() { return reads; }, get imports() { return imports; }, get waiting() { return tick !== null; } };
  }
  return { load, clock, store };
}

test("a signed-in account the registry says has no name is asked, once Home is quiet, with one read", async () => {
  const h = device().load(); assert.equal(h.shown(), false);
  await h.wait(2); assert.equal(h.shown(), false, "two quiet looks in a row, never the first");
  await h.wait(2); assert.equal(h.shown(), true); assert.equal(h.reads, 1); assert.equal(h.waiting, false);
});

test("an account with a name costs no request and no code; Home not read yet only waits", async () => {
  const named = device().load({ name: "has_name" }); await named.wait(10);
  assert.deepEqual([named.shown(), named.reads, named.imports, named.waiting], [false, 0, 0, false]);
  const slow = device().load({ name: undefined }); await slow.wait(10); assert.deepEqual([slow.shown(), slow.reads, slow.waiting], [false, 0, true]);
  slow.home.name = null; await slow.wait(4); assert.equal(slow.shown(), true);
});

test("a guest, a failed read, a missing wallet or any answer but 'required' never shows it, and is asked once", async () => {
  const guest = device().load({ cookie: false, owner: null }); await guest.wait(10); assert.deepEqual([guest.shown(), guest.reads, guest.waiting], [false, 0, false]);
  for (const status of ["wallet_missing", "unavailable", "guest", "account_changed", "ready", "throws"]) {
    const h = device().load({ status }); await h.wait(20);
    assert.deepEqual([h.shown(), h.reads, h.imports, h.waiting], [false, 1, 0, false], status);
  }
  const elsewhere = device().load({ path: "/causes" }); await elsewhere.wait(10); assert.deepEqual([elsewhere.shown(), elsewhere.reads], [false, 0], "Home only");
});

test("it waits for the tour, What's new or any sheet, the update card, a money action and a field in use, and starts counting again after", async () => {
  for (const [what, busy, free] of [
    ["an open sheet, the tour or unread notes", (h: Home) => { h.quiet = false; }, (h: Home) => { h.quiet = true; }],
    ["the update card", (h: Home) => { h.update = "ready"; }, (h: Home) => { h.update = "hidden"; }],
    ["a money action", (h: Home) => { h.pendingAction = true; }, (h: Home) => { h.pendingAction = false; }],
    ["typing", (h: Home) => { h.typing = true; }, (h: Home) => { h.typing = false; }],
  ] as const) {
    const h = device().load(); await h.wait(2); busy(h.home); await h.wait(60); assert.equal(h.shown(), false, what);
    free(h.home); await h.wait(2); assert.equal(h.shown(), false, `${what}: something else may be about to show`);
    await h.wait(2); assert.equal(h.shown(), true, what); assert.equal(h.reads, 1, what);
  }
  // A tour still owed to this account (its mark is set when it shows) keeps it away, however quiet Home is.
  const d = device(); d.store.delete("salapi.home-tour.v1"); const h = d.load(); await h.wait(60); assert.deepEqual([h.shown(), h.reads], [false, 0]);
  d.store.set("salapi.home-tour.v1", "1"); await h.wait(4); assert.equal(h.shown(), true);
});
type Home = { quiet: boolean; update: string; pendingAction: boolean; typing: boolean };

test("closed without a claim, it stays away on this device for 24 hours", async () => {
  const d = device(); const first = d.load(); await first.wait(4); first.close(); assert.equal(first.shown(), false);
  first.home.path = "/causes"; first.shown(); first.home.path = "/app"; first.shown(); await first.wait(10); assert.equal(first.shown(), false, "back on Home in the same visit");
  d.clock.now += 23 * HOUR; const soon = d.load(); await soon.wait(10); assert.deepEqual([soon.shown(), soon.reads], [false, 0]);
  d.clock.now += HOUR; const later = d.load(); await later.wait(4); assert.equal(later.shown(), true);
  assert.equal(ASK_AGAIN_MS, 24 * HOUR);
  // A clock set back a year since then does not silence it for a year.
  d.clock.now -= 365 * 24 * HOUR; const back = d.load(); await back.wait(4); assert.equal(back.shown(), true);
});

test("the step at the end of a sign-in counts as asked; with storage full it still asks once a visit only", async () => {
  const d = device(); d.load({ path: "/username" }).note.noteUsernameAsked();
  const h = d.load(); await h.wait(10); assert.deepEqual([h.shown(), h.reads], [false, 0]);
  const full = device({ fullStorage: true }).load(); await full.wait(4); assert.equal(full.shown(), true); full.close();
  full.home.path = "/causes"; full.shown(); full.home.path = "/app"; full.shown(); await full.wait(10); assert.equal(full.shown(), false);
});

test("leaving Home closes it, and an answer that comes after is dropped", async () => {
  const h = device().load(); await h.wait(4); assert.equal(h.shown(), true); h.home.path = "/you"; assert.equal(h.shown(), false);
  const gone = device().load(); await gone.wait(2); gone.leave(); await gone.wait(10); assert.equal(gone.shown(), false);
});

function popup() {
  const calls = { closed: 0, kept: [] as unknown[], dropped: [] as string[] }; let ref: { current: unknown } | null = null;
  const component = appRequire({ stubs: {
    react: { useRef: (initial: unknown) => (ref ??= { current: initial }) },
    "@/components/cause/CauseParts": { CauseSheet: "sheet" },
    "@/components/I18nProvider": { useT: () => ({ locale: "id" }) },
    "@/components/UsernameOnboarding": { default: "form" }, "@/components/UsernameAtWork": { default: "at-work" },
    "@/lib/ui/private-cache": {
      writeCached: (...args: unknown[]) => calls.kept.push(args), invalidateCached: (match: (key: string) => boolean) => calls.dropped.push(...["home-wallet", "home-handle", "you-overview"].filter(match)) },
  } })<{ default: (props: Record<string, unknown>) => Node }>("@/components/UsernameHomeSheet");
  const sheet = component.default({ open: true, owner, onClose: () => { calls.closed++; } });
  const form = (sheet.props.children as Node).props.sheet as { unnamed: string; onClaimed(handle: string, sent: boolean): void; onCancel(sent: boolean): void; onBusy(busy: boolean): void };
  return { sheet, form, calls, close: sheet.props.onClose as () => void };
}

test("the sheet cannot be closed while the claim is being sent, and can before and after", () => {
  const { sheet, form, calls, close } = popup();
  assert.equal(sheet.props.title, "Pilih username kamu"); assert.equal(sheet.props.closeLabel, "Tutup"); assert.equal(form.unnamed, owner);
  form.onBusy(true); close(); assert.equal(calls.closed, 0);
  form.onBusy(false); close(); assert.equal(calls.closed, 1); form.onCancel(false); assert.equal(calls.closed, 2);
});

test("a claim leaves it open to say so, and hands Home the new name before Home reads again", () => {
  const { form, calls, close } = popup(); form.onClaimed("fixture_user", true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), { closed: 0, kept: [[owner, "home-handle", { ownerId: owner, handle: "fixture_user" }]], dropped: ["home-wallet"] });
  close(); assert.equal(calls.closed, 1);
  // The key Home listens for, and the kept name it greets by while the fresh read runs.
  const home = read("../app/page.tsx");
  assert.match(home, /keys\.includes\(PRIVATE_KEYS\.homeWallet\)\) void loadWallet\(\)/);
  assert.match(home, /else \{ const name = keptHandle\(owner\); if \(name !== undefined\) setHandle\(name\); \}/);
});

test("wiring: beside What's new in the layout, its form loaded only for who sees it, words in four languages", () => {
  const layout = read("../app/layout.tsx");
  assert.match(layout, /<WhatsNewOnHome \/>\n\s*<UsernameOnHome \/>/);
  const source = read("../components/UsernameOnHome.tsx");
  assert.match(source, /await import\("@\/components\/UsernameHomeSheet"\)/); assert.doesNotMatch(source, /^import (?!type).*UsernameHomeSheet/m);
  for (const locale of ["tl", "id", "vi"] as const) for (const phrase of ["Not now", "Choose a username", "You can't change your username after you claim it."] as const)
    assert.notEqual(entryCopy(locale, phrase), phrase, `${locale}: ${phrase}`);
  assert.match(read("../components/EntryToast.module.css"), /html\[data-view="web"\]\) \.toast \{[^}]*width: max-content/, "the toast is as wide as its words on a computer");
  assert.match(read("../components/cause/CauseSource.module.css"), /\n\.sheet:focus \{ outline: none; \}/, "no line around a sheet that opens by itself");
});

test("the popup's words: four languages, the example marked, and the registry's link when no transaction is this claim's", () => {
  const { AT_WORK_COPY, atWorkCopy } = appRequire()<typeof import("../lib/i18n/username-at-work.ts")>("@/lib/i18n/username-at-work");
  for (const [phrase, row] of Object.entries(AT_WORK_COPY)) for (const [n, text] of row.entries()) {
    assert.ok(text, `${phrase} ${n}`); assert.deepEqual(text.match(/\{\w+\}/g), phrase.match(/\{\w+\}/g), `${phrase}: ${text}`); assert.doesNotMatch(text, /[–—]/);
  }
  const draw = (claimed: { handle: string; hash: string | null } | null, locale: Locale) => {
    const { default: AtWork } = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale }) }, "@/components/UsernameOnboarding": { cleanHandle: (text: string) => text.toLowerCase() } } })
      <{ default: React.ComponentType<Record<string, unknown>> }>("@/components/UsernameAtWork");
    return renderToStaticMarkup(React.createElement(AtWork, { text: "Juan", status: "available", canClaim: true, busy: false, recovery: null, claimed, onText() {}, onSubmit() {}, onClose() {} }));
  };
  for (const locale of LOCALES) {
    const asked = draw(null, locale), done = draw({ handle: "juan", hash: "ab".repeat(32) }, locale), had = draw({ handle: "older", hash: null }, locale);
    for (const html of [asked, done, had]) assert.ok(html.includes(`aria-label="${atWorkCopy(locale, "Example")}"`), locale);
    assert.doesNotMatch(asked, /stellar\.expert/);
    assert.match(done, /href="https:\/\/stellar\.expert\/explorer\/testnet\/tx\/(ab){32}"/);
    assert.match(had, /href="https:\/\/stellar\.expert\/explorer\/testnet\/contract\/C[A-Z0-9]{55}"/); assert.ok(!had.includes("/tx/") && had.includes("@older"));
  }
});
