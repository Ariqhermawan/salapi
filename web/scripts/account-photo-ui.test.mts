import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as photoHelpers from "../lib/account-photo.ts";
import { accountPhotoCopy } from "../lib/i18n/account-photo.ts";
import { LOCALES } from "../lib/i18n/config.ts";
import { arisanAvailability } from "../lib/arisan-availability.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const profile = (id = ownerId): photoHelpers.AccountPhoto => ({ ownerId: id, email: "fixture@example.invalid", photoUrl: "https://lh3.googleusercontent.com/a/fixture", googlePhotoUrl: "https://lh3.googleusercontent.com/a/fixture", source: "google" });
const forbidden = () => { throw new Error("Unexpected external boundary"); };
function compile(relative: string) {
  return ts.transpileModule(readFileSync(new URL(relative, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function flush() { for (let turn = 0; turn < 12; turn++) await Promise.resolve(); }

// Execute the actual hook with isolated React hooks and auth/read/action boundaries.
// These fixtures prove lifecycle/state behavior, not real Supabase or browser E2E.
type AuthSession = { user: { id: string } } | null;
function hookHarness({ preview = false, configured = true, initialOwner = ownerId as string | null, signOutPending = undefined as (() => boolean) | undefined,
  cookieOwner = null as string | null, kept = null as photoHelpers.AccountPhoto | null } = {}) {
  const state: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const reads: ReturnType<typeof deferred<photoHelpers.AccountPhotoResult>>[] = [];
  const upload = deferred<photoHelpers.AccountPhotoResult>();
  const restore = deferred<photoHelpers.AccountPhotoResult>();
  const remove = deferred<photoHelpers.AccountPhotoResult>();
  const calls = { uploads: [] as { owner: string; data: FormData }[], restores: [] as string[], removes: [] as string[], unsubscribed: 0, reloads: 0 };
  const listeners = new Map<string, () => void>();
  const reloadTasks = new Map<number, () => void>();
  const location = { pathname: "/settings", reload: () => { calls.reloads++; } };
  let timeoutId = 0;
  let stateCursor = 0, refCursor = 0;
  let effect: (() => void | (() => void)) | undefined;
  let layout: (() => void) | undefined;
  let authEvent: ((event: string, session: AuthSession) => void) | undefined;
  const exports = {} as { useAccountPhoto: typeof import("../components/useAccountPhoto").useAccountPhoto };
  runInNewContext(compile("../components/useAccountPhoto.ts"), {
    exports, FormData, File, Event, queueMicrotask, setInterval: () => 1, clearInterval: () => {},
    window: {
      location,
      setTimeout: (callback: () => void) => { const id = ++timeoutId; reloadTasks.set(id, callback); return id; },
      clearTimeout: (id: number) => reloadTasks.delete(id),
      addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name),
      dispatchEvent: (event: Event) => { listeners.get(event.type)?.(); return true; },
    },
    require(dependency: string) {
      if (dependency === "react") return {
        useState(initial: unknown) { const i = stateCursor++; if (i >= state.length) state[i] = typeof initial === "function" ? initial() : initial; return [state[i], (next: unknown) => { state[i] = typeof next === "function" ? next(state[i]) : next; }]; },
        useRef(initial: unknown) { const i = refCursor++; return refs[i] ?? (refs[i] = { current: initial }); },
        useCallback: (callback: unknown) => callback,
        useEffect: (callback: () => void | (() => void)) => { effect = callback; },
        useLayoutEffect: (callback: () => void) => { layout = callback; },
      };
      // The device's copy (lib/ui/private-cache.ts) holds `kept` for its own owner only.
      if (dependency === "@/lib/ui/private-cache" && kept) return { ...(instantTapStub(dependency) as object),
        readCached: (owner: string | null, key: string) => owner === kept.ownerId && key === "account-photo" ? { value: kept, at: 0 } : null };
      if (dependency === "@/lib/ui/session-owner") return { sessionCookieOwner: () => cookieOwner };
      if (dependency === "@/lib/account-photo") return photoHelpers;
      if (dependency === "@/lib/local-preview") return { isLocalPreview: preview };
      if (dependency === "@/lib/supabase/env") return { supabaseConfigured: () => configured };
      if (dependency === "@/lib/supabase/client") return { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: (event: string, session: AuthSession) => void) {
        authEvent = callback;
        queueMicrotask(() => callback("INITIAL_SESSION", initialOwner ? { user: { id: initialOwner } } : null));
        return { data: { subscription: { unsubscribe() { calls.unsubscribed++; } } } };
      } } }) };
      // Shrinking is browser canvas work (scripts/campaign-photo-preparation.test.mts); here the photo passes through.
      // A file named "refused-<code>" stands for a photo the device could not prepare, failing with that code.
      if (dependency === "@/lib/ui/campaign-photo-preparation") return {
        shrinkPhoto: async (file: File) => { if (file.name.startsWith("refused-")) throw { code: file.name.slice(8) }; return file; },
        photoProblem: (failure: { code: string }) => ({ animated: "animated", unsupported_format: "format", too_large: "too_large" } as Record<string, string>)[failure.code] ?? "other",
      };
      if (dependency === "@/lib/ui/account-photo-read") return {
        readAccountPhotoClient() { const request = deferred<photoHelpers.AccountPhotoResult>(); reads.push(request); return request.promise; },
      };
      if (dependency === "@/app/account-photo-actions") return {
        saveAccountPhoto(owner: string, data: FormData) { calls.uploads.push({ owner, data }); return upload.promise; },
        restoreGooglePhoto(owner: string) { calls.restores.push(owner); return restore.promise; },
        removePhoto(owner: string) { calls.removes.push(owner); return remove.promise; },
      };
      if (dependency === "@/lib/arisan-availability") return arisanAvailability(true);
      if (instantTapStub(dependency)) return instantTapStub(dependency);
      if (dependency === "@/components/HomeAccountButton") return { default: () => null };
      throw new Error(`Unexpected dependency ${dependency}`);
    },
  });
  const render = () => { stateCursor = refCursor = 0; return exports.useAccountPhoto(signOutPending); };
  render(); const cleanup = effect!();
  const runReloads = () => { const tasks = [...reloadTasks.values()]; reloadTasks.clear(); for (const callback of tasks) callback(); };
  const drawKept = () => layout?.();
  return { drawKept, render, reads, upload, restore, remove, calls, auth: (event: string, session: AuthSession = event === "SIGNED_OUT" ? null : { user: { id: ownerId } }) => authEvent!(event, session), cleanup, remountEffect: () => effect!(), focus: () => listeners.get("focus")?.(), listeners, reloadTasks, runReloads, location };
}

test("hook starts neutral, reads the verified owner, and uploads once even with two immediate clicks", async () => {
  const h = hookHarness(); assert.equal(h.render().status, "loading"); assert.equal(h.render().profile, null);
  await flush(); assert.equal(h.reads.length, 1); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  assert.equal(h.reloadTasks.size, 0); assert.equal(h.calls.reloads, 0);
  const controller = h.render(); assert.equal(controller.profile?.ownerId, ownerId);
  const file = new File([new Uint8Array([1, 2, 3])], "fixture.png", { type: "image/png" });
  const first = controller.upload(file); const duplicate = controller.upload(file);
  assert.equal(h.render().pending, true, "the lock is taken before the photo is shrunk"); await flush();
  assert.equal(h.calls.uploads.length, 1); assert.equal(h.calls.uploads[0].owner, ownerId); assert.equal(h.calls.uploads[0].data.get("photo"), file);
  assert.equal(h.render().pending, true); assert.equal(h.render().message, null);
  h.upload.resolve({ ok: true, profile: { ...profile(), source: "custom", photoUrl: "https://project.supabase.co/owned.jpg" } }); await Promise.all([first, duplicate]);
  assert.equal(h.render().pending, false); assert.equal(h.render().message, "saved"); assert.equal(h.render().profile?.source, "custom");
  h.cleanup?.();
});

test("one page load reads the photo once: the same owner's SIGNED_IN/TOKEN_REFRESHED never start a second read", async () => {
  // supabase-js reports a restored session as SIGNED_IN beside INITIAL_SESSION. Each used to start a read that
  // superseded the last one, so Home and You fetched /api/account/photo twice and showed the slower answer.
  const h = hookHarness(); h.auth("SIGNED_IN"); await flush(); h.auth("TOKEN_REFRESHED"); await flush();
  assert.equal(h.reads.length, 1);
  h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  assert.equal(h.render().profile?.ownerId, ownerId, "the first read is the one shown, never discarded");
  // A changed user (a new photo or email) still reads again.
  h.auth("USER_UPDATED"); await flush(); assert.equal(h.reads.length, 2); h.cleanup?.();
});

test("a photo the device cannot prepare says why, and nothing is sent (issue #27)", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  for (const [code, message] of [["animated", "file_animated"], ["unsupported_format", "file_format"], ["too_large", "file_too_large"], ["preparation_failed", "file_failed"]]) {
    await h.render().upload(new File(["fixture"], `refused-${code}`, { type: "" }));
    assert.equal(h.render().message, message); assert.equal(h.render().pending, false);
  }
  assert.equal(h.calls.uploads.length, 0); assert.equal(h.render().profile?.photoUrl, profile().photoUrl);
  h.cleanup?.();
});

test("Storage error keeps the previous verified photo and presents no success message", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  const save = h.render().upload(new File(["fixture"], "fixture.png", { type: "image/png" }));
  h.upload.resolve({ ok: false, code: "storage_unavailable" }); await save;
  assert.equal(h.render().profile?.photoUrl, profile().photoUrl); assert.equal(h.render().message, "storage_unavailable"); assert.equal(h.render().pending, false);
  h.cleanup?.();
});

test("sign-out removes the old photo immediately and suppresses an outstanding upload response", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  const save = h.render().upload(new File(["fixture"], "fixture.png", { type: "image/png" }));
  h.auth("SIGNED_OUT"); assert.equal(h.render().profile, null); assert.equal(h.render().pending, false);
  h.upload.resolve({ ok: true, profile: profile() }); await save;
  assert.equal(h.render().profile, null); assert.equal(h.render().message, null); assert.equal(h.render().code, "unauthenticated");
  assert.equal(h.reloadTasks.size, 1); h.runReloads(); assert.equal(h.calls.reloads, 1);
  h.cleanup?.();
});

test("an owner change reloads the document without mixing the next photo with the old wallet identity", async () => {
  const h = hookHarness(); await flush(); h.auth("SIGNED_IN", { user: { id: otherId } }); await flush(); assert.equal(h.reads.length, 1);
  h.focus(); await h.render().reload(); await flush(); assert.equal(h.reads.length, 1);
  h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  assert.equal(h.render().profile, null); assert.equal(h.render().status, "loading");
  assert.equal(h.calls.reloads, 0); assert.equal(h.reloadTasks.size, 1);
  h.runReloads(); assert.equal(h.calls.reloads, 1); h.cleanup?.();
});

test("a latest server response for another owner never renders before the browser Auth event settles", async () => {
  const h = hookHarness(); await flush();
  h.auth("SIGNED_IN", { user: { id: ownerId } }); await flush();
  h.reads.at(-1)!.resolve({ ok: true, profile: profile(otherId) }); await flush();
  assert.equal(h.render().profile, null); assert.equal(h.render().status, "error"); assert.equal(h.render().code, "account_changed");
  const skipped = h.render().upload(new File(["fixture"], "fixture.png", { type: "image/png" })); await skipped;
  assert.equal(h.calls.uploads.length, 0);
  h.auth("SIGNED_IN", { user: { id: otherId } }); await flush();
  assert.equal(h.render().profile, null); assert.equal(h.render().status, "loading");
  h.runReloads(); assert.equal(h.calls.reloads, 1); h.cleanup?.();
});

test("same-owner token refresh cannot unlock a pending upload or discard its confirmed response", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  const controller = h.render(), file = new File(["fixture"], "fixture.png", { type: "image/png" });
  const first = controller.upload(file);
  h.auth("TOKEN_REFRESHED", { user: { id: ownerId } }); await flush();
  assert.equal(h.render().pending, true); assert.equal(h.reads.length, 1);
  assert.equal(h.reloadTasks.size, 0); assert.equal(h.calls.reloads, 0);
  await h.render().upload(file); assert.equal(h.calls.uploads.length, 1);
  h.upload.resolve({ ok: true, profile: { ...profile(), source: "custom" } }); await first;
  assert.equal(h.render().pending, false); assert.equal(h.render().message, "saved"); assert.equal(h.render().profile?.source, "custom");
  h.cleanup?.();
});

test("account switching clears a pending photo immediately but cannot start a concurrent write", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  const file = new File(["fixture"], "fixture.png", { type: "image/png" });
  const first = h.render().upload(file);
  h.auth("SIGNED_IN", { user: { id: otherId } }); assert.equal(h.render().profile, null); await flush();
  assert.equal(h.reads.length, 1);
  await h.render().upload(file); assert.equal(h.calls.uploads.length, 1);
  h.upload.resolve({ ok: true, profile: profile() }); await first;
  assert.equal(h.render().profile, null); assert.equal(h.render().message, null); assert.equal(h.render().pending, false);
  await h.render().upload(file); assert.equal(h.calls.uploads.length, 1);
  h.runReloads(); assert.equal(h.calls.reloads, 1);
  h.cleanup?.();
});

test("an initial signed-out session stays neutral and never requests a profile", async () => {
  const h = hookHarness({ initialOwner: null }); await flush();
  assert.equal(h.reads.length, 0); assert.equal(h.render().profile, null); assert.equal(h.render().code, "unauthenticated");
  assert.equal(h.reloadTasks.size, 0); assert.equal(h.calls.reloads, 0); h.cleanup?.();
});

test("signing in from an initialized guest discards the guest document before reading the account photo", async () => {
  const h = hookHarness({ initialOwner: null }); await flush();
  h.auth("SIGNED_IN", { user: { id: ownerId } }); await flush();
  assert.equal(h.reads.length, 0); assert.equal(h.render().profile, null);
  h.runReloads(); assert.equal(h.calls.reloads, 1); h.cleanup?.();
});

test("same-owner SDK events never reload the document", async () => {
  const h = hookHarness(); await flush();
  for (const event of ["TOKEN_REFRESHED", "SIGNED_IN", "USER_UPDATED"]) { h.auth(event); await flush(); }
  assert.equal(h.reloadTasks.size, 0); assert.equal(h.calls.reloads, 0); h.cleanup?.();
});

test("explicit Settings signout navigation wins over the queued auth reload", async () => {
  const h = hookHarness(); await flush(); h.auth("SIGNED_OUT");
  // Settings awaits signOut, then sets the same-origin /signin location before
  // the queued macrotask executes. Do not reload that already navigating page.
  h.location.pathname = "/signin"; h.runReloads();
  assert.equal(h.calls.reloads, 0); assert.equal(h.render().profile, null); h.cleanup?.();
});

test("the explicit signout guard prevents a second navigation while the browser still reports the old pathname", async () => {
  let signOutPending = false;
  const h = hookHarness({ signOutPending: () => signOutPending }); await flush();
  h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  signOutPending = true; h.auth("SIGNED_OUT"); await flush();
  assert.equal(h.location.pathname, "/settings"); assert.equal(h.reloadTasks.size, 0);
  h.runReloads(); assert.equal(h.calls.reloads, 0); assert.equal(h.render().profile, null);
  assert.equal(h.render().code, "unauthenticated"); h.cleanup?.();
});

test("rapid account changes coalesce and same-owner events cannot render before document reload", async () => {
  const h = hookHarness(); await flush();
  h.auth("SIGNED_IN", { user: { id: otherId } });
  h.auth("SIGNED_IN", { user: { id: ownerId } });
  h.auth("TOKEN_REFRESHED"); await flush();
  assert.equal(h.reloadTasks.size, 1); assert.equal(h.reads.length, 1); assert.equal(h.render().profile, null);
  h.runReloads(); assert.equal(h.calls.reloads, 1); h.cleanup?.();
});

test("effect cleanup cancels queued owner reloads, including a stale callback after StrictMode remount", async () => {
  const h = hookHarness(); await flush(); h.auth("SIGNED_IN", { user: { id: otherId } });
  const staleTask = [...h.reloadTasks.values()][0]; assert.ok(staleTask);
  h.cleanup?.(); assert.equal(h.reloadTasks.size, 0);
  const remountCleanup = h.remountEffect(); await flush(); staleTask();
  assert.equal(h.calls.reloads, 0); assert.equal(h.reloadTasks.size, 0);
  assert.equal(h.reads.length, 2); remountCleanup?.();
});

test("mutation response for a mismatched owner stays neutral instead of rendering another user's image", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  const save = h.render().upload(new File(["fixture"], "fixture.png", { type: "image/png" }));
  h.upload.resolve({ ok: true, profile: profile(otherId) }); await save;
  assert.equal(h.render().profile, null); assert.equal(h.render().message, "account_changed"); assert.equal(h.render().status, "error");
  h.cleanup?.();
});

test("restore calls the server-bound owner and changes to Google only after persistence confirmation", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: { ...profile(), source: "custom", photoUrl: "https://project.supabase.co/owned.jpg" } }); await flush();
  const saved = h.render().restore(); assert.deepEqual(h.calls.restores, [ownerId]); assert.equal(h.render().profile?.source, "custom");
  h.restore.resolve({ ok: true, profile: profile() }); await saved;
  assert.equal(h.render().profile?.source, "google"); assert.equal(h.render().message, "restored"); h.cleanup?.();
});

test("Remove photo (an account without a Google photo) calls the server-bound owner and shows initials only after persistence confirmation", async () => {
  const custom = { ...profile(), googlePhotoUrl: null, source: "custom" as const, photoUrl: "https://project.supabase.co/owned.jpg" };
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: custom }); await flush();
  const removed = h.render().remove(); h.render().remove(); assert.deepEqual(h.calls.removes, [ownerId]); assert.equal(h.render().profile?.source, "custom");
  h.remove.resolve({ ok: true, profile: { ...custom, photoUrl: null, source: "initials" } }); await removed;
  assert.equal(h.render().profile?.source, "initials"); assert.equal(h.render().profile?.photoUrl, null); assert.equal(h.render().message, "removed"); h.cleanup?.();
});

test("unmount cancels stale reads and removes all auth/window listeners", async () => {
  const h = hookHarness(); await flush(); h.cleanup?.(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  assert.equal(h.render().profile, null); assert.equal(h.calls.unsubscribed, 1); assert.equal(h.listeners.size, 0);
});

for (const options of [{ preview: true }, { configured: false }]) {
  test(`preview/unconfigured mode never reads or stores an account photo ${JSON.stringify(options)}`, async () => {
    const h = hookHarness(options); await flush(); assert.equal(h.reads.length, 0); assert.equal(h.render().profile, null); h.cleanup?.();
  });
}

test("private URLs are refreshed on focus before their one-hour expiry", async () => {
  const h = hookHarness(); await flush(); h.reads[0].resolve({ ok: true, profile: profile() }); await flush();
  h.focus(); assert.equal(h.reads.length, 2); h.cleanup?.();
});

for (const locale of LOCALES) {
  test(`${locale}: actual photo editor shows upload, restoration and honest localized failure`, () => {
    const exports = {} as { default: React.ComponentType<Record<string, unknown>> };
    runInNewContext(compile("../components/AccountPhotoEditor.tsx"), {
      exports,
      require(dependency: string) {
        if (dependency === "react") return React;
        if (dependency === "react/jsx-runtime") return jsxRuntime;
        if (dependency === "@/components/I18nProvider") return { useT: () => ({ locale }) };
        if (dependency === "@/lib/i18n/account-photo") return { accountPhotoCopy };
        if (dependency === "./AccountAvatar") return { __esModule: true, default: () => React.createElement("span", { "data-photo": "fixture" }) };
        if (dependency.endsWith(".module.css")) return { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
        if (dependency === "@/lib/arisan-availability") return arisanAvailability(true);
        if (instantTapStub(dependency)) return instantTapStub(dependency);
        if (dependency === "@/components/HomeAccountButton") return { default: () => null };
        throw new Error(`Unexpected dependency ${dependency}`);
      },
    });
    const c = accountPhotoCopy(locale);
    const html = renderToStaticMarkup(React.createElement(exports.default, { photo: { profile: { ...profile(), source: "custom" }, status: "ready", pending: false,
      message: "storage_unavailable", code: null, upload: forbidden, restore: forbidden, reload: forbidden } }));
    assert.ok(html.includes(c.upload)); assert.ok(html.includes(c.restore)); assert.ok(!html.includes(c.remove)); assert.ok(html.includes(c.storage_unavailable)); assert.ok(!html.includes(c.saved));
    assert.ok(html.includes(c.description.replaceAll("'", "&#x27;"))); assert.match(html, /accept="image\/jpeg,image\/png,image\/webp,image\/heic,image\/heif"/); assert.match(html, /role="alert"/);
    const render = (source: photoHelpers.AccountPhoto["source"], googlePhotoUrl: string | null) => renderToStaticMarkup(React.createElement(exports.default, { photo: {
      profile: { ...profile(), source, googlePhotoUrl, photoUrl: source === "initials" ? null : "https://fixture.invalid/p.jpg" }, status: "ready", pending: false,
      message: null, code: null, upload: forbidden, restore: forbidden, remove: forbidden, reload: forbidden } }));
    // A photo is always shown (owner decision, 4 Dec 2026), so nothing hides one. A chosen photo is undone by "Use Google
    // photo" when there is one, otherwise by "Remove photo" (initials, as there is no other photo). Google in use or
    // initials: nothing to undo.
    assert.ok(render("custom", profile().googlePhotoUrl).includes(c.restore)); assert.ok(!render("custom", profile().googlePhotoUrl).includes(c.remove));
    assert.ok(!render("custom", null).includes(c.restore)); assert.ok(render("custom", null).includes(c.remove));
    for (const source of ["google", "initials"] as const) for (const google of [profile().googlePhotoUrl, null]) {
      assert.ok(!render(source, google).includes(c.restore), `${source} ${google}`); assert.ok(!render(source, google).includes(c.remove), `${source} ${google}`);
    }
  });
}

test("live Home derives guest state from the account-backed hook and Settings renders the verified photo", () => {
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(home, /useAccountPhoto\(/); assert.match(home, /photo\.code === "unauthenticated"/);
  const prototypeHome = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  assert.match(prototypeHome, /<Image src="\/salapi-mark-prototype\.svg"/);
  const settings = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(settings, /<AccountAvatar/); assert.match(settings, /useAccountPhoto\(/);
  assert.match(settings, /useAccountPhoto\(\(\) => signOutInFlight\.current\)/);
  const hook = readFileSync(new URL("../components/useAccountPhoto.ts", import.meta.url), "utf8");
  assert.doesNotMatch(hook, /(?:localStorage|sessionStorage)\.(?:getItem|setItem)/);
});

test("actual avatar renders provider photo without leaking a referrer, retries a failed load once, then falls back", () => {
  let failed: { url: string; tries: number } | null = null;
  const exports = {} as { default: (props: { name: string; photoUrl: string | null; size?: number; alt: string; loading?: boolean }) => React.ReactElement<{ children: React.ReactElement }> };
  runInNewContext(compile("../components/AccountAvatar.tsx"), {
    exports,
    require(dependency: string) {
      if (dependency === "react") return { useState: () => [failed, (value: { url: string; tries: number }) => { failed = value; }] };
      if (dependency === "react/jsx-runtime") return jsxRuntime;
      if (dependency === "next/image") return { __esModule: true, default: (props: { src: string; alt: string; width: number; height: number; referrerPolicy: string }) => React.createElement("img", { src: props.src, alt: props.alt, width: props.width, height: props.height, referrerPolicy: props.referrerPolicy }) };
      if (dependency === "@/components/ui/kit") return { Avatar: (props: { name: string }) => React.createElement("span", { "data-avatar-name": props.name }, props.name.charAt(0)) };
      if (dependency === "@/lib/arisan-availability") return arisanAvailability(true);
      if (instantTapStub(dependency)) return instantTapStub(dependency);
      if (dependency === "@/components/HomeAccountButton") return { default: () => null };
      throw new Error(`Unexpected dependency ${dependency}`);
    },
  });
  const props = { name: "fixture@example.invalid", photoUrl: profile().photoUrl, size: 44, alt: "Account photo" };
  const image = exports.default(props);
  const html = renderToStaticMarkup(image);
  assert.match(html, /src="https:\/\/lh3\.googleusercontent\.com\/a\/fixture"/); assert.match(html, /referrerPolicy="no-referrer"/);
  assert.match(html, /width="44"/); assert.match(html, /alt="Account photo"/);
  const onError = (element: React.ReactElement<{ children: React.ReactElement }>) => (element.props.children.props as { onError: () => void }).onError();
  // The first failure asks again: the same photo, on a remounted <img>.
  onError(image); const retry = exports.default(props);
  assert.match(renderToStaticMarkup(retry), /src="https:\/\/lh3\.googleusercontent\.com\/a\/fixture"/);
  assert.notEqual(retry.props.children.key, image.props.children.key);
  // The retry's failure falls back to initials.
  onError(retry); const fallback = renderToStaticMarkup(exports.default(props));
  assert.doesNotMatch(fallback, /<img/); assert.match(fallback, /data-avatar-name="fixture@example.invalid"/);
  const changedProps = { ...props, photoUrl: "https://project.supabase.co/new-owned.jpg" };
  const changed = exports.default(changedProps);
  assert.match(renderToStaticMarkup(changed), /<img[^>]*new-owned\.jpg/);
  // A new photo gets its own retry.
  onError(changed); assert.match(renderToStaticMarkup(exports.default(changedProps)), /<img[^>]*new-owned\.jpg/);
  const loading = renderToStaticMarkup(exports.default({ ...props, loading: true }));
  assert.doesNotMatch(loading, /<img|data-avatar-name/); assert.match(loading, /sl-skel/);
});

test("a page load draws the photo this device kept for the session cookie's account before its first paint (owner decision 6)", () => {
  // The hydrating render is neutral; the layout effect then draws the kept profile for the cookie's own account.
  const h = hookHarness({ cookieOwner: ownerId, kept: profile() });
  assert.equal(h.render().status, "loading");
  h.drawKept();
  assert.equal(h.render().status, "ready");
  assert.equal(h.render().profile?.ownerId, ownerId);
  h.cleanup?.();
  // No session cookie, another account's cookie, or a copy kept for another account: nothing is drawn early.
  for (const options of [{ cookieOwner: null, kept: profile() }, { cookieOwner: otherId, kept: profile() }, { cookieOwner: otherId, kept: profile(ownerId) }]) {
    const other = hookHarness(options);
    other.drawKept();
    assert.equal(other.render().status, "loading");
    assert.equal(other.render().profile, null);
    other.cleanup?.();
  }
  // Kept on the device now, not in this tab's memory only.
  assert.doesNotMatch(readFileSync(new URL("../components/useAccountPhoto.ts", import.meta.url), "utf8"), /persist: false/);
});
