import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { accountParityCopy } from "../lib/i18n/account-parity.ts";
import { signupSourceCopy } from "../lib/i18n/signup-source.ts";
import { accountDetailsCopy } from "../lib/i18n/account-details.ts";
import { accountCopy } from "../lib/i18n/revamp-account.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import type { AccountDetails, AccountDetailsResult } from "../lib/account-details.ts";
import type { AccountPhoto } from "../lib/account-photo.ts";
import * as organizerSocials from "../lib/organizer-socials.ts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const publicKey = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const profile = (id = ownerId): AccountPhoto => ({ ownerId: id, email: "fixture@example.invalid", photoUrl: null, googlePhotoUrl: null, source: "google" });
const account = (id = ownerId): AccountDetails => ({ ownerId: id, email: `${id === ownerId ? "fixture" : "other"}@example.invalid`,
  address: publicKey, handle: id === ownerId ? "fixture_user" : "other_user", identityUnavailable: false, socials: { instagram: "fixture.ig", x: "fixture_x" } });
const forbidden = () => { throw Error("External boundary forbidden in isolated Account Details UI tests"); };
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function flush() { for (let n = 0; n < 15; n++) await Promise.resolve(); }
type Effect = { deps: readonly unknown[]; callback: () => void | (() => void); cleanup?: () => void };
type PhotoState = { status: "ready" | "loading" | "error"; profile: AccountPhoto | null; pending: boolean };

// A small hooks adapter executes the real screen's handlers/effects. The real
// photo editor and React SSR render its returned JSX. Auth/action boundaries
// alone are fixtures; these checks are not browser or Supabase E2E evidence.
function setup({ locale = "en", initialPhoto = { status: "ready", profile: profile(), pending: false }, clipboardFails = false }:
  { locale?: Locale; initialPhoto?: PhotoState; clipboardFails?: boolean } = {}) {
  const copies: string[] = []; const toasts: string[] = []; const timers: (() => void)[] = [];
  let photo = initialPhoto;
  const cells: unknown[] = []; const effects = new Map<number, Effect>(); const scheduled = new Map<number, Effect>();
  const reads: { owner: string; result: ReturnType<typeof deferred<AccountDetailsResult>> }[] = [];
  const saves: { owner: string; socials: Record<string, string> }[] = [];
  const calls = { reloads: 0, backs: 0 }; let cursor = 0;
  const hooks = {
    useState(initial: unknown) {
      const n = cursor++; if (!(n in cells)) cells[n] = typeof initial === "function" ? initial() : initial;
      return [cells[n], (value: unknown) => { cells[n] = typeof value === "function" ? value(cells[n]) : value; }];
    },
    useRef(initial: unknown) { const n = cursor++; return cells[n] ?? (cells[n] = { current: initial }); },
    useCallback(callback: unknown, deps: readonly unknown[]) {
      const n = cursor++; const previous = cells[n] as { callback: unknown; deps: readonly unknown[] } | undefined;
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) cells[n] = { callback, deps };
      return (cells[n] as { callback: unknown }).callback;
    },
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++; const previous = effects.get(n);
      if (!previous || deps.length !== previous.deps.length || deps.some((value, i) => !Object.is(value, previous.deps[i])))
        scheduled.set(n, { callback, deps });
    },
    useTransition() {
      const n = cursor++; const cell = (cells[n] ??= { pending: 0 }) as { pending: number };
      return [cell.pending > 0, (callback: () => unknown) => {
        cell.pending++;
        try {
          const result = callback();
          if (result && typeof (result as Promise<unknown>).then === "function")
            void (result as Promise<unknown>).finally(() => { cell.pending--; });
          else cell.pending--;
        } catch (error) { cell.pending--; throw error; }
      }];
    },
  };
  // The real shared copy hook (components/useCopyAddress.ts) on the same hooks, with a fixture clipboard and timer.
  const copyHook = {};
  runInNewContext(compile("../components/useCopyAddress.ts"), { exports: copyHook,
    navigator: { clipboard: { writeText: async (text: string) => { if (clipboardFails) throw Error("Denied fixture"); copies.push(text); } } },
    window: { setTimeout: (callback: () => void) => { timers.push(callback); return timers.length; } },
    require(name: string) { assert.equal(name, "react"); return hooks; } });
  const Screen = {} as { default: () => React.ReactElement };
  runInNewContext(compile("../components/screens/AccountDetailsScreen.tsx"), { exports: Screen, require(name: string) {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "next/link") return { __esModule: true, default: (props: { href: string; children: React.ReactNode }) => React.createElement("a", { href: props.href }, props.children) };
    if (name === "@/app/account-details-actions") return {
      accountDetails(owner: string) { const result = deferred<AccountDetailsResult>(); reads.push({ owner, result }); return result.promise; },
      saveSocials(owner: string, socials: Record<string, string>) { saves.push({ owner, socials }); return Promise.resolve({ ok: true, socials: {} }); },
    };
    if (name === "@/lib/organizer-socials") return organizerSocials;
    if (name === "@/components/ui/kit") return { Btn: (props: { type: "submit"; disabled?: boolean; children: React.ReactNode }) =>
      React.createElement("button", { type: props.type, disabled: props.disabled }, props.children) };
    if (name === "@/lib/i18n/account-details") return { accountDetailsCopy };
    if (name === "@/lib/i18n/account-parity") return { accountParityCopy };
    if (name === "@/lib/i18n/revamp-account") return { accountCopy };
    if (name === "@/components/useCopyAddress") return copyHook;
    if (name === "./AccountKit") return { useToast: () => [null, (text: string) => { toasts.push(text); }] };
    if (name === "@/lib/i18n/signup-source") return { signupSourceCopy };
    if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
    if (name === "@/components/useAccountPhoto") return { useAccountPhoto: () => ({ ...photo, code: null, message: null,
      reload() { calls.reloads++; }, upload: forbidden, restore: forbidden }) };
    // The phone screen alone: the web version is off (its settings page is tested in e2e/web-settings.spec.ts).
    if (name === "@/components/WebView") return { useWebView: () => false, useWebLayoutShown: () => false };
    if (name === "@/components/web/WebSettings") return { __esModule: true, default: () => null };
    if (name === "@/lib/ui/useGoBack") return { useGoBack(fallback: string) { assert.equal(fallback, "/settings"); return () => { calls.backs++; }; } };
    if (name.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
    throw Error(`Unexpected Account Details dependency ${name}`);
  } });
  function render(runEffects = true) {
    cursor = 0; const tree = Screen.default();
    if (runEffects) {
      const waiting = [...scheduled.entries()]; scheduled.clear();
      for (const [n, effect] of waiting) { effects.get(n)?.cleanup?.(); effects.set(n, { ...effect, cleanup: effect.callback() || undefined }); }
    }
    return tree;
  }
  function nodes(node: unknown): React.ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!React.isValidElement<Record<string, unknown>>(node)) return [];
    return [node, ...nodes(node.props.children)];
  }
  const html = () => renderToStaticMarkup(render());
  const clickRetry = () => {
    const result = nodes(render()).find(node => node.type === "button" && node.props.children === accountDetailsCopy(locale).retry);
    assert.ok(result, "Actual retry control must exist"); (result.props.onClick as () => void)();
  };
  return { render, html, nodes, clickRetry, reads, saves, calls, copies, toasts, timers,
    setPhoto(next: typeof photo) { photo = next; }, cleanup() { for (const effect of effects.values()) effect.cleanup?.(); },
  };
}

for (const locale of LOCALES) {
  test(`${locale}: Account details shows the four Account60 rows, then the social links, with no photo, email or privacy controls`, async () => {
    const h = setup({ locale }); h.render(); assert.equal(h.reads[0].owner, ownerId);
    h.reads[0].result.resolve({ ok: true, account: account() }); await flush();
    const html = h.html(); const c = accountDetailsCopy(locale); const p = accountParityCopy(locale);
    assert.ok(html.includes(c.title)); assert.match(html, /@fixture_user/);
    assert.ok(html.includes(p.walletAddress)); assert.doesNotMatch(html, /href="\/receive"/);
    assert.ok(html.includes(`aria-label="${accountCopy(locale).copyWalletAddress}"`), "Wallet address is a copy button, as on the profile card");
    assert.ok(html.includes(p.limits)); assert.match(html, /href="\/you\/tiers"/); assert.ok(html.includes(p.levelZero));
    assert.doesNotMatch(html, /type="checkbox"|type="file"|fixture@example\.invalid|href="\/you\/kyc-tier"|stellar\.expert/);
    assert.doesNotMatch(html, /localStorage|sessionStorage/);
    // Social links (14 Dec 2026): one field per site, filled with what is saved; Save waits for a change.
    assert.ok(html.includes(c.socials)); assert.match(html, /id="social-links"/);
    assert.equal(html.match(/<input /g)?.length, 4);
    assert.match(html, /value="fixture\.ig"/); assert.match(html, /value="fixture_x"/);
    assert.match(html, /<button type="submit" disabled="">/);
    assert.equal(h.saves.length, 0);
    // One page (owner, 14 Dec 2026): the screen is marked, and a notice replaces the hint in its own line instead of
    // adding one, so checking or saving never pushes Save under the tab bar (measured per PR; CI has no session).
    assert.match(html, /data-one-page=""/);
    assert.ok(html.includes(`aria-live="polite">${c.socialsHint}</p>`));
    assert.doesNotMatch(html, /role="alert"|role="status"/);
  });
}

test("loading and confirmed guest stay neutral without reading or exposing any account", () => {
  for (const status of ["loading", "ready"] as const) {
    const h = setup({ initialPhoto: { status, profile: null, pending: false } }); const html = h.html();
    assert.equal(h.reads.length, 0); assert.doesNotMatch(html, /fixture@example|fixture_user|type="file"/);
    if (status === "loading") assert.ok(html.includes(accountDetailsCopy("en").loading));
    else assert.match(html, /href="\/signin"/);
  }
});

test("photo failure offers real retry without inventing an owner or exposing account details", () => {
  const h = setup({ initialPhoto: { status: "error", profile: null, pending: false } });
  assert.match(h.html(), /role="alert"/); h.clickRetry(); assert.equal(h.calls.reloads, 1); assert.equal(h.reads.length, 0);
});

test("an unclaimed username offers Claim, and a missing wallet is never invented", async () => {
  const h = setup(); h.render(); h.reads[0].result.resolve({ ok: true, account: { ...account(), handle: null, address: null } }); await flush();
  const html = h.html(); assert.match(html, /href="\/username"/); assert.ok(html.includes(accountParityCopy("en").claim));
  assert.doesNotMatch(html, /href="\/receive"/);
});

test("owner switch hides previous identity immediately and drops the delayed previous-account read", async () => {
  const h = setup(); h.render(); h.setPhoto({ status: "ready", profile: profile(otherId), pending: false });
  const beforeEffect = renderToStaticMarkup(h.render(false)); assert.doesNotMatch(beforeEffect, /fixture_user/);
  h.render(); assert.equal(h.reads[1].owner, otherId);
  h.reads[1].result.resolve({ ok: true, account: account(otherId) }); await flush();
  h.reads[0].result.resolve({ ok: true, account: account() }); await flush();
  assert.match(h.html(), /@other_user/); assert.doesNotMatch(h.html(), /fixture_user/);
});

test("mismatched read owner or rejected read shows an honest error and retry", async () => {
  for (const mismatch of [true, false]) {
    const h = setup(); h.render();
    if (mismatch) h.reads[0].result.resolve({ ok: true, account: account(otherId) });
    else h.reads[0].result.reject(Error("Network fixture failed"));
    await flush(); assert.match(h.html(), /role="alert"/); assert.doesNotMatch(h.html(), /other_user/);
    h.clickRetry(); assert.equal(h.reads.length, 2); assert.equal(h.reads[1].owner, ownerId);
    h.reads[1].result.resolve({ ok: true, account: account() }); await flush(); assert.match(h.html(), /@fixture_user/);
  }
});

test("unmount invalidates a delayed read instead of rendering a stale account", async () => {
  const unread = setup(); unread.render(); unread.cleanup(); unread.reads[0].result.resolve({ ok: true, account: account() }); await flush();
  assert.doesNotMatch(unread.html(), /fixture_user/);
});

test("the actual route exports Account Details, and the photo controls open from You's avatar instead", async () => {
  const exports = {} as { default: () => Promise<React.ReactElement>; metadata: { title: string } };
  const marker = () => React.createElement("div", null, "Actual Account Details route fixture");
  const signup = { status: "ready", source: "community" };
  runInNewContext(compile("../app/settings/account/page.tsx"), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return jsxRuntime;
    // The account's own recorded signup source, read on the server (You57 "Joined via").
    if (name === "@/lib/server/referrals") return { readSignupSource: async () => signup };
    // The account's details are read on the server too, beside the signup source (perf round 4).
    if (name === "@/lib/server/accountDetails") return { readCurrentAccountDetails: async () => details };
    assert.equal(name, "@/components/screens/AccountDetailsScreen"); return { __esModule: true, default: marker };
  } });
  const details = { ok: true, account: { ownerId: "owner", email: "", address: null, handle: null, identityUnavailable: false } };
  const element = await exports.default();
  assert.equal(element.type, marker); assert.equal((element.props as { signup: unknown }).signup, signup); assert.match(exports.metadata.title, /Account details/);
  assert.deepEqual(await (element.props as { initialDetails: Promise<unknown> }).initialDetails, details);
  assert.match(readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8"), /<AccountPhotoEditor photo=\{photo\}/);
  assert.doesNotMatch(readFileSync(new URL("../components/screens/AccountDetailsScreen.tsx", import.meta.url), "utf8"), /AccountPhotoEditor|checkbox|consent/i);
});

test("Account60 rows: a claimed name is read-only, the wallet copies its address, Limits shows Level 0, and a recorded source shows", () => {
  const source = readFileSync(new URL("../components/screens/AccountDetailsScreen.tsx", import.meta.url), "utf8");
  assert.match(source, /title=\{c\.username\} value=\{<span className=\{styles\.quiet\}>@\{account\.handle\}<\/span>\} \/>/);
  assert.match(source, /href="\/username" value=\{<span className=\{styles\.action\}>\{p\.claim\}/);
  assert.match(source, /title=\{p\.walletAddress\} onClick=\{\(\) => void copyAddress\(\)\}/);
  assert.doesNotMatch(source, /href="\/receive"/);
  assert.match(source, /title=\{p\.limits\} href="\/you\/tiers" value=\{<span className=\{styles\.quiet\}>\{p\.levelZero\}/);
  assert.match(source, /source === "invite_link" \? signupWords\.inviteLink/);
});

// Tester #4 (19 Dec 2026) tapped Wallet address in Edit profile to copy it and got Receive instead.
test("tapping Wallet address copies the full address with the profile card's feedback, and a failure says so", async () => {
  const h = setup(); h.render(); h.reads[0].result.resolve({ ok: true, account: account() }); await flush();
  const words = accountCopy("en"); const title = accountParityCopy("en").walletAddress;
  const walletRow = (harness: typeof h) => harness.nodes(harness.render()).find(node => node.props.title === title)!;
  assert.equal(walletRow(h).props.label, words.copyWalletAddress);
  (walletRow(h).props.onClick as () => void)(); await flush();
  assert.deepEqual(h.copies, [publicKey], "the full address, never the shortened line");
  assert.equal(walletRow(h).props.label, words.walletAddressCopied);
  assert.ok(h.html().includes(`aria-label="${words.walletAddressCopied}"`)); assert.ok(h.html().includes(`>${words.copied}</span>`));
  // The label changes silently, so a polite live region says it aloud.
  assert.ok(h.html().includes(`<span aria-live="polite" class="sr-only">${words.walletAddressCopied}</span>`));
  h.timers.forEach(run => run()); assert.equal(walletRow(h).props.label, words.copyWalletAddress);
  assert.deepEqual(h.toasts, []);

  const denied = setup({ clipboardFails: true }); denied.render(); denied.reads[0].result.resolve({ ok: true, account: account() }); await flush();
  (walletRow(denied).props.onClick as () => void)(); await flush();
  assert.deepEqual(denied.toasts, [accountParityCopy("en").copyAddressFailed]);
  assert.doesNotMatch(denied.html(), new RegExp(`>${words.copied}<`));
});
