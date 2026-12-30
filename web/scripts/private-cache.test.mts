// Instant taps: the private stale-while-revalidate cache (lib/ui/private-cache.ts), the account reads that use it
// (lib/ui/useOwnedAccountRead.ts) and the server's few-second copy of public chain reads (lib/server/shortReadCache.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { legalPage } from "../lib/i18n/legal.ts";
import { monthRange } from "../lib/web-activity.ts";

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
  writeCached(owner: string | null, key: string, value: unknown, options?: { persist?: boolean; now?: number; since?: number }): void;
  revalidateCached<T>(owner: string, key: string, read: (fresh: boolean) => Promise<T>, keep: (value: T) => boolean): Promise<T>;
  invalidateMoneyReads(): void;
  refreshMoneyReads(): void;
  clearPrivateCache(): void;
};

/** The device's clock: every reading is a millisecond later, so "before" and "after" are strict, as cause and effect are. */
let ticks = Date.now();
class DeviceDate extends Date { static now() { ticks += 1; return ticks; } }

const PREFIX = "salapi:private-read:v2:";
const HOUR = 60 * 60_000, WEEK = 7 * 24 * HOUR;
/** The kept entries: no other key (preferences, the cross-tab signal, which names no account) is one. */
const kept = (store: Map<string, string>) => [...store.keys()].filter(key => key.startsWith(PREFIX));

type Win = { localStorage: Storage; sessionStorage: Storage; addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void; dispatchEvent(event: { type: string }): boolean };
/** A Storage over `store`; `changed` hears each change (a browser tells the other tabs). */
function storageOver(store: Map<string, string>, changed: (key: string, value: string | null) => void = () => {}) {
  return {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); changed(key, String(value)); },
    removeItem: (key: string) => { if (store.delete(key)) changed(key, null); },
  } as unknown as Storage;
}

/** One device: a localStorage every tab and app window shares (each hears the others' changes as `storage` events).
 *  `queued`: as in a browser, the events wait in each page's task queue until `deliver()`, so a read's answer can
 *  land first. */
function device(options: { queued?: boolean } = {}) {
  const store = new Map<string, string>([["salapi.signed-out", "1"]]);
  const open = new Set<Win>();
  const queue: (() => void)[] = [];
  const deliver = () => { while (queue.length) queue.shift()!(); };
  /** A tab or app window: its own sessionStorage and window events. A new `load` on the same tab is a page reload. */
  const tab = () => {
    const session = new Map<string, string>();
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const window: Win = {
      localStorage: storageOver(store, (key, newValue) => {
        for (const other of open) if (other !== window) {
          const send = () => { if (open.has(other)) other.dispatchEvent({ type: "storage", key, newValue, storageArea: other.localStorage } as { type: string }); };
          if (options.queued) queue.push(send); else send();
        }
      }),
      sessionStorage: storageOver(session),
      addEventListener(type, listener) { (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(listener); },
      removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
      dispatchEvent(event) { for (const listener of listeners.get(event.type) ?? []) listener(event); return true; },
    };
    open.add(window);
    class CustomEvent { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } }
    const load = () => appRequire({ globals: { window, CustomEvent, Date: DeviceDate } })<Cache>("@/lib/ui/private-cache");
    /** Closing the app: the tab, its sessionStorage and its memory are gone; localStorage stays. */
    const close = () => { open.delete(window); listeners.clear(); };
    return { store, session, window, load, close };
  };
  return { store, tab, deliver };
}
const tab = () => device().tab();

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
  assert.deepEqual(kept(browser.store), []);
  assert.deepEqual(kept(browser.session), [], "never in sessionStorage");
});

test("the app closed and opened again shows the account's last answer from this device; memory-only keys never reach it", () => {
  const phone = device(), first = phone.tab(), cache = first.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "home-wallet", { ownerId: ownerA, handle: "ariq" });
  cache.writeCached(ownerA, "account-photo", { ownerId: ownerA, photoUrl: "https://example.test/p.jpg" }, { persist: false });
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerA}|home-wallet`], "the photo is never stored");
  assert.deepEqual(kept(first.session), []);
  first.close();
  const reopened = phone.tab().load();
  assert.equal(reopened.readCached(ownerA, "home-wallet"), null, "nothing is read before the session names the account");
  reopened.rememberOwner(ownerA);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.readCached(ownerA, "home-wallet")?.value)), { ownerId: ownerA, handle: "ariq" });
  assert.equal(reopened.readCached(ownerA, "account-photo"), null);
  // A screen may ask for younger; an hour (owner decision 9 Dec 2026) is the most any screen shows; Activity's own is below.
  const at = reopened.readCached(ownerA, "home-wallet")!.at;
  assert.equal(reopened.readCached(ownerA, "home-wallet", 60_000, at + 60_001), null);
  assert.notEqual(reopened.readCached(ownerA, "home-wallet", undefined, at + HOUR), null);
  assert.equal(reopened.readCached(ownerA, "home-wallet", undefined, at + HOUR + 1), null);
  assert.deepEqual(kept(phone.store), [], "what is too old to show is gone from the device");
});

// Owner decision 30 Dec 2026 ("Ya, simpan 7 hari"): Activity's list and its month total only; a balance keeps its hour.
test("Activity's list and its month show for seven days, every other answer for an hour", () => {
  const phone = device(), first = phone.tab(), cache = first.load(), at = Date.now() - 6 * 24 * HOUR;
  const activity = ["/api/account/activity", "/api/account/activity/month:1:2"];
  const others = ["home-wallet", "/api/account/spending", "/api/account/receive", "you-overview", "your-causes", "vault-pool:usdc-v4"];
  cache.rememberOwner(ownerA);
  for (const key of [...activity, ...others]) cache.writeCached(ownerA, key, { ok: true, ownerId: ownerA }, { now: at });
  first.close();
  const reopened = phone.tab().load();
  reopened.rememberOwner(ownerA);
  assert.deepEqual(kept(phone.store), activity.map(key => `${PREFIX}${ownerA}|${key}`), "only Activity outlasts the hour");
  for (const key of activity) {
    assert.equal(reopened.readCached(ownerA, key, HOUR), null, "a caller that wants a list from the last hour is told there is none");
    assert.notEqual(reopened.readCached(ownerA, key, undefined, at + WEEK), null, `${key} still shows`);
    assert.equal(reopened.readCached(ownerA, key, undefined, at + WEEK + 1), null);
  }
  assert.deepEqual(kept(phone.store), [], "gone from the device after the week");
  // A money write, a sign-out and another account drop it as ever, however long it may show.
  for (const drop of [() => reopened.invalidateMoneyReads(), () => reopened.clearPrivateCache(), () => reopened.rememberOwner(ownerB)]) {
    reopened.rememberOwner(ownerA);
    for (const key of activity) reopened.writeCached(ownerA, key, { ok: true, ownerId: ownerA });
    drop();
    assert.deepEqual(kept(phone.store), []);
  }
});

// Owner, 30 Dec 2026 ("Ya, tambahkan"): WEEK above is what the device really keeps, so another number has to change the page too.
test("Privacy says in every language that the device keeps the latest activity for those seven days", () => {
  for (const [locale, days] of [["en", "7 days"], ["tl", "7 araw"], ["id", "7 hari"], ["vi", "7 ngày"]] as const)
    assert.equal(legalPage(locale, "privacy").sections[0].paragraphs.filter(text => text.includes(days)).length, 1, locale);
});

test("the first account of a page load keeps only its own answers that may still show", () => {
  const phone = device(), first = phone.tab(), cache = first.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "home-wallet", { ownerId: ownerA });
  cache.writeCached(ownerA, "/api/account/activity", { ok: true, ownerId: ownerA }, { now: Date.now() - WEEK - 1_000 });
  cache.writeCached(ownerA, "you-overview", { ok: true, ownerId: ownerA }, { now: Date.now() - HOUR - 1_000 });
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA }, { now: Date.now() + 2 * 60_000 });
  phone.store.set(`${PREFIX}${ownerB}|home-wallet`, JSON.stringify({ value: { ownerId: ownerB }, at: Date.now() }));
  phone.store.set(`${PREFIX}${ownerA}|/api/account/receive`, "{not json");
  first.close();
  phone.tab().load().rememberOwner(ownerA);
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerA}|home-wallet`]);
  assert.equal(phone.store.get("salapi.signed-out"), "1", "other keys stay");
});

test("sign-out clears every kept read in memory and on the device, and nothing else", () => {
  const browser = tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA });
  cache.clearPrivateCache();
  assert.equal(cache.knownOwner(), null);
  assert.deepEqual(kept(browser.store), []);
  assert.equal(browser.store.get("salapi.signed-out"), "1", "other keys stay");
  assert.doesNotMatch(browser.store.get("salapi:private-read:signal") ?? "", new RegExp(ownerA), "the signal names no account");
  cache.rememberOwner(ownerA);
  assert.equal(cache.readCached(ownerA, "/api/account/spending"), null);
  // A guest session (no owner) clears too.
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA });
  cache.rememberOwner(null);
  assert.deepEqual(kept(browser.store), []);
});

test("a money write in one tab drops the balance in every other tab and app window, which never store their older read", async () => {
  const phone = device(), one = phone.tab().load(), other = phone.tab().load();
  for (const cache of [one, other]) cache.rememberOwner(ownerA);
  one.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA, balance: "10" });
  assert.equal((other.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "10");
  const before = deferred<{ ok: boolean; ownerId: string; balance: string }>();
  const pending = other.revalidateCached(ownerA, "/api/account/spending", () => before.promise, value => value.ok);
  one.invalidateMoneyReads();
  assert.equal(other.readCached(ownerA, "/api/account/spending"), null, "the other window's memory dropped it too");
  before.resolve({ ok: true, ownerId: ownerA, balance: "10" });
  await pending;
  assert.deepEqual(kept(phone.store), [], "its read from before the write is not written back");
  const fresh: boolean[] = [];
  await other.revalidateCached(ownerA, "/api/account/spending", async isFresh => { fresh.push(isFresh); return { ok: true, ownerId: ownerA, balance: "7" }; }, () => true);
  assert.deepEqual(fresh, [true], "and its next read skips the server's short cache");
  // A newer answer kept by one window replaces the other's copy.
  one.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA, balance: "6" });
  assert.equal((other.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "6");
});

test("a sign-out in one tab leaves nothing for another tab to show or write back", async () => {
  const phone = device(), one = phone.tab().load(), other = phone.tab().load();
  for (const cache of [one, other]) cache.rememberOwner(ownerA);
  other.writeCached(ownerA, "home-wallet", { ownerId: ownerA });
  const late = deferred<{ ownerId: string }>();
  const pending = other.revalidateCached(ownerA, "you-overview", () => late.promise, () => true);
  assert.notEqual(other.readCached(ownerA, "home-wallet"), null);
  one.clearPrivateCache();
  assert.equal(other.readCached(ownerA, "home-wallet"), null);
  late.resolve({ ownerId: ownerA });
  await pending;
  assert.deepEqual(kept(phone.store), []);
});

test("an answer read before a money write or a sign-out is never kept or shown in any window; answers read after it stay", async () => {
  const phone = device({ queued: true }), one = phone.tab().load(), other = phone.tab().load();
  for (const cache of [one, other]) cache.rememberOwner(ownerA);
  other.writeCached(ownerA, "/api/account/activity", { ok: true, ownerId: ownerA, items: ["before"] });
  const before = deferred<{ ok: boolean; ownerId: string; balance: string }>();
  const pending = other.revalidateCached(ownerA, "/api/account/spending", () => before.promise, value => value.ok);
  const youReadAt = DeviceDate.now();
  one.invalidateMoneyReads();
  // The other window has not heard yet. What it holds from before is never shown, and what it read before is never kept.
  assert.equal(other.readCached(ownerA, "/api/account/activity"), null, "never shown, though that window has not heard");
  before.resolve({ ok: true, ownerId: ownerA, balance: "10" });
  await pending;
  other.writeCached(ownerA, "/api/account/receive", { ownerId: ownerA, balance: "10" }, { since: youReadAt });
  assert.deepEqual(kept(phone.store), [], "never kept");
  // The writing window reads again at once and keeps the answer from after the write.
  await one.revalidateCached(ownerA, "/api/account/spending", async () => ({ ok: true, ownerId: ownerA, balance: "7" }), () => true);
  // A window whose view of the storage lagged (another renderer process) kept one from before anyway.
  phone.store.set(`${PREFIX}${ownerA}|home-wallet`, JSON.stringify({ value: { balance: "10" }, at: youReadAt, from: youReadAt }));
  phone.store.set(`${PREFIX}${ownerA}|inbox-cause-notices`, JSON.stringify({ value: [], at: youReadAt, from: youReadAt }));
  assert.equal(other.readCached(ownerA, "inbox-cause-notices"), null, "a lagging copy is never shown, even before that window hears");
  phone.deliver();
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerA}|/api/account/spending`], "the lagging copy goes; the answer read after the write stays");
  assert.equal((other.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "7");
  const fresh: boolean[] = [];
  await other.revalidateCached(ownerA, "/api/account/activity", async isFresh => { fresh.push(isFresh); return { ok: true, ownerId: ownerA }; }, () => true);
  assert.deepEqual(fresh, [true], "and its next read skips the server's short cache");

  // Sign-out: the other window still names the account when its read lands.
  const late = deferred<{ ownerId: string }>();
  const lateRead = other.revalidateCached(ownerA, "you-overview", () => late.promise, () => true);
  const receiveReadAt = DeviceDate.now();
  one.clearPrivateCache();
  late.resolve({ ownerId: ownerA });
  await lateRead;
  other.writeCached(ownerA, "account-photo", { ownerId: ownerA }, { since: receiveReadAt });
  assert.deepEqual(kept(phone.store), [], "nothing of the account is kept");
  // Another account signs in there before this window hears; a lagging copy of the first account's is on the device.
  one.rememberOwner(ownerB);
  one.writeCached(ownerB, "home-wallet", { ownerId: ownerB });
  phone.store.set(`${PREFIX}${ownerA}|/api/account/receive`, JSON.stringify({ value: {}, at: receiveReadAt, from: receiveReadAt }));
  phone.deliver();
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerB}|home-wallet`], "hearing late removes only what was read before the sign-out");
  assert.equal(other.knownOwner(), null);
});

test("a window that has not heard a drop yet reads the newer answer another window kept, and never removes it", async () => {
  const phone = device({ queued: true }), one = phone.tab().load(), other = phone.tab().load();
  for (const cache of [one, other]) cache.rememberOwner(ownerA);
  other.writeCached(ownerA, "home-wallet", { balance: "10" });
  one.invalidateMoneyReads();
  await one.revalidateCached(ownerA, "home-wallet", async () => ({ balance: "7" }), () => true);
  assert.equal((other.readCached(ownerA, "home-wallet")?.value as { balance: string }).balance, "7");
  phone.deliver();
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerA}|home-wallet`]);
});

test("a drop timed ahead by a clock since corrected does not stop the device keeping answers", () => {
  const phone = device(), cache = phone.tab().load();
  const ahead = DeviceDate.now() + 2 * HOUR;
  phone.store.set("salapi:private-read:signal", JSON.stringify({ kind: "all", money: ahead, all: ahead }));
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "home-wallet", { balance: "7" });
  cache.writeCached(ownerA, "account-photo", { ownerId: ownerA });
  assert.equal((cache.readCached(ownerA, "home-wallet")?.value as { balance: string }).balance, "7");
  assert.equal(kept(phone.store).length, 2);
});

test("an answer is kept only when its read started after the device last dropped that key", () => {
  const phone = device(), one = phone.tab().load(), other = phone.tab().load();
  for (const cache of [one, other]) cache.rememberOwner(ownerA);
  const readAt = DeviceDate.now();
  one.invalidateMoneyReads();
  // A server-started read (Send's early answer) from before the drop: not kept, in any window.
  other.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA }, { since: readAt });
  assert.deepEqual(kept(phone.store), []);
  // A money write drops balances only: an answer that holds none (the photo, stored here for the test) is still kept.
  other.writeCached(ownerA, "account-photo", { ownerId: ownerA }, { since: readAt });
  assert.deepEqual(kept(phone.store), [`${PREFIX}${ownerA}|account-photo`]);
  // Read after the drop: kept.
  other.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA }, { since: DeviceDate.now() });
  assert.equal(kept(phone.store).length, 2);
  // A write with no start time is read now: kept.
  other.writeCached(ownerA, "/api/account/activity", { ok: true, ownerId: ownerA });
  assert.equal(kept(phone.store).length, 3);
  // A sign-out drops every key; an account named again keeps only answers read after it.
  one.clearPrivateCache();
  other.rememberOwner(ownerA);
  other.writeCached(ownerA, "account-photo", { ownerId: ownerA }, { since: readAt });
  assert.deepEqual(kept(phone.store), []);
});

test("the read a money write starts at once is kept: the drop is told before screens hear it", async () => {
  const browser = tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  let started: Promise<unknown> | null = null;
  browser.window.addEventListener("salapi:private-read-invalidated", () => {
    started = cache.revalidateCached(ownerA, "/api/account/spending", async () => ({ ok: true, ownerId: ownerA, balance: "7" }), () => true);
  });
  cache.invalidateMoneyReads();
  await started;
  assert.equal((cache.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "7");
});

test("a page load with no account drops what an ended session left on the device", () => {
  const phone = device(), first = phone.tab(), cache = first.load();
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "you-overview", { ownerId: ownerA, email: "a@example.test" });
  first.close();
  // Signed out elsewhere: the next page load's session names no account.
  phone.tab().load().rememberOwner(null);
  assert.deepEqual(kept(phone.store), []);
  assert.equal(phone.store.get("salapi.signed-out"), "1", "other keys stay");
  // Only the first: a page that already named nobody and names nobody again changes nothing.
  const later = phone.tab().load();
  later.rememberOwner(null);
  phone.store.set(`${PREFIX}${ownerA}|home-wallet`, JSON.stringify({ value: {}, at: Date.now() }));
  later.rememberOwner(null);
  assert.equal(kept(phone.store).length, 1);
});

test("answers the 8 Dec build kept in the tab's sessionStorage go on the first naming and on a sign-out", () => {
  const phone = device(), first = phone.tab();
  first.session.set("salapi:private-read:v1:" + ownerA + "|you-overview", "{}");
  first.session.set("salapi.cause-v2-just-donated.v1", "x");
  first.load().rememberOwner(ownerA);
  assert.deepEqual([...first.session.keys()], ["salapi.cause-v2-just-donated.v1"]);
  const second = phone.tab(), cache = second.load();
  second.session.set("salapi:private-read:v1:" + ownerA + "|home-wallet", "{}");
  cache.clearPrivateCache();
  assert.deepEqual([...second.session.keys()], []);
});

test("Home's wallet answer says when Auth could not name the account, and Home never takes that for a sign-out", async () => {
  const load = (owner: () => Promise<string | null>) => appRequire({ stubs: {
    "@/app/actions": { walletState: async () => ({ ok: true }), myHandle: async () => "ariq" },
    "@/lib/server/userWallet": { verifiedOwnerOrNull: owner },
    "@/lib/server/causeV5Launch": { homeListsOwnCauses: async () => false },
  } })<{ homeWalletOverview(fresh?: boolean): Promise<Record<string, unknown>> }>("@/app/home-read-actions").homeWalletOverview();
  assert.equal((await load(async () => ownerA)).ownerId, ownerA);
  assert.equal((await load(async () => null)).ownerId, null, "no session: a definite answer");
  assert.equal("ownerId" in (await load(async () => { throw new Error("Authentication is unavailable."); })), false);
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(home, /if \(owner && answer\.ownerId !== owner\) \{\s*if \(answer\.ownerId === undefined\) throw new Error\("Authentication is unavailable\."\);\s*clearPrivateCache\(\);/);
  const userWallet = readFileSync(new URL("../lib/server/userWallet.ts", import.meta.url), "utf8");
  // The answers a screen keeps itself carry when their read started, so one read before a drop (any tab) is not kept;
  // Send's early answer, read on the server, starts from shortly before the window loaded.
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(source("../components/screens/SettingsScreen.tsx"), /const since = Date\.now\(\);[\s\S]*writeCached\(owner, PRIVATE_KEYS\.you, \{ \.\.\.fresh, profile: fresh\.profile\?\.ownerId === owner \? fresh\.profile : undefined, ownerId: owner \}, \{ since \}\);/);
  assert.match(source("../components/screens/NotificationsScreen.tsx"), /const since = Date\.now\(\);\s*void readInboxCauseNotices\(\)[\s\S]*writeCached\(result\.ownerId, PRIVATE_KEYS\.causeNotices, notices, \{ since \}\);/);
  assert.match(source("../lib/ui/useOwnedAccountRead.ts"), /writeCached\(expectedOwner, path, value, \{ since: \(globalThis\.performance\?\.timeOrigin \?\? 0\) - SERVER_COPY_MS \}\);/);
  assert.match(userWallet, /export function verifiedOwnerOrNull\(\): Promise<string \| null> \{ return walletOwner\(false\); \}/);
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
  for (const key of ["home-wallet", "your-causes", "/api/account/spending", "/api/account/activity", "/api/account/receive", "vault-pool:legacy-v4", "account-photo", "you-overview", "home-handle"])
    cache.writeCached(ownerA, key, { ok: true, ownerId: ownerA });
  const before = deferred<{ ok: boolean; ownerId: string; balance: string }>();
  const pending = cache.revalidateCached(ownerA, "/api/account/spending", () => before.promise, value => value.ok);
  cache.invalidateMoneyReads();
  for (const key of ["home-wallet", "your-causes", "/api/account/spending", "/api/account/activity", "/api/account/receive", "vault-pool:legacy-v4"])
    assert.equal(cache.readCached(ownerA, key), null, `${key} is dropped`);
  // Nothing in these changes with a payment: the photo, You (name, wallet, email, counts) and Home's @username.
  for (const key of ["account-photo", "you-overview", "home-handle"])
    assert.notEqual(cache.readCached(ownerA, key), null, `${key} did not change`);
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

test("the Vault keeps the pool it read after its own Contribute, never one read before it (owner decision 7)", async () => {
  const browser = tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  const key = "vault-pool:usdc-v4";
  cache.writeCached(ownerA, key, { ok: true, vaultKey: "usdc-v4", balance: "125200000" });
  // A read the screen started before the Contribute, then the Contribute's confirmed write drops the key.
  const before = DeviceDate.now();
  cache.invalidateMoneyReads();
  cache.writeCached(ownerA, key, { ok: true, vaultKey: "usdc-v4", balance: "125200000" }, { since: before });
  assert.equal(cache.readCached(ownerA, key), null, "a balance read before the write is never kept");
  // The read after the write is kept, so Done opens /vault on it.
  cache.writeCached(ownerA, key, { ok: true, vaultKey: "usdc-v4", balance: "225200000" }, { since: DeviceDate.now() });
  assert.equal((cache.readCached(ownerA, key)?.value as { balance: string }).balance, "225200000");
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /const refresh = useCallback\(async \(\) => \{/);
  assert.match(screen, /const owner = privateCacheOwner\(\)\.catch\(\(\) => null\);\s*const since = Date\.now\(\);/);
  assert.match(screen, /if \(next\.ok\) void owner\.then\(account => writeCached\(account, vaultPoolKey\(vaultKey\), next, \{ since \}\)\);/);
  assert.doesNotMatch(screen, /keep === true/);
});

/** useOwnedAccountRead with React, Supabase Auth and fetch replaced, sharing one tab's cache module. */
function ownedRead(cache: Cache, browser: ReturnType<typeof tab>, path = "/api/account/spending") {
  const fetches: { path: string; headers: Record<string, string>; reply: (value: unknown) => void; fail: () => void }[] = [];
  let auth: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
  let state: unknown; let effect: (() => () => void) | undefined; const refs: { current: unknown }[] = []; let refAt = 0;
  const { useOwnedAccountRead: readOwned } = appRequire({ globals: {
    window: browser.window,
    fetch: (path: string, options: { headers: Record<string, string> }) => new Promise(resolve => {
      fetches.push({ path, headers: options.headers, reply: value => resolve({ ok: true, json: async () => value }),
        fail: () => resolve({ ok: false, json: async () => null }) });
    }),
  }, stubs: {
    react: {
      useState(initial: unknown) {
        if (state === undefined) state = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [state, (next: unknown) => { state = typeof next === "function" ? (next as (v: unknown) => unknown)(state) : next; }];
      },
      useCallback: (callback: unknown) => callback,
      useRef(initial: unknown) { const i = refAt++; return refs[i] ?? (refs[i] = { current: initial }); },
      useEffect(callback: () => () => void) { effect = callback; },
    },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: typeof auth) {
      auth = callback; return { data: { subscription: { unsubscribe() {} } } };
    } } }) },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/ui/private-cache": cache,
  } })<{ useOwnedAccountRead(path: string, validate: (value: unknown) => boolean): { status: string; value: unknown; checking: unknown } }>("@/lib/ui/useOwnedAccountRead");
  const valid = (value: unknown): value is { ok: true; ownerId: string } => !!value && typeof value === "object" && (value as { ok?: unknown }).ok === true;
  const render = () => { refAt = 0; return readOwned(path, valid); };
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

// Owner decision, 16 Dec 2026 ("Ya, bergulir juga"): after a write from this device the figure stays and then rolls to
// the new balance, as a payment in does, but only as `checking`: never the confirmed balance, and never acted on.
test("after a money write the mounted balance is read again fresh: its figure stays only as checking, never as confirmed", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  assert.equal(screen.render().status, "ready");
  cache.invalidateMoneyReads(); await flush();
  const checking = screen.render();
  assert.equal(checking.status, "loading", "the pre-write balance is not shown as confirmed");
  assert.equal(checking.value, null, "no screen can take it for the balance it spends from");
  assert.equal((checking.checking as { balance: string }).balance, "10", "the figure from before the write stays, to roll");
  assert.equal(screen.fetches.length, 2);
  assert.equal(screen.fetches[1].headers["x-salapi-fresh"], "1", "the server's few-second copy is skipped");
  screen.fetches[1].reply({ ok: true, ownerId: ownerA, balance: "7" }); await flush();
  const confirmed = screen.render();
  assert.equal(confirmed.status, "ready");
  assert.equal((confirmed.value as { balance: string }).balance, "7");
  assert.equal(confirmed.checking, null);
  screen.cleanup();
});

test("while a balance is checked every money screen draws it dimmed and keeps each money action off", () => {
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
  // The figure: the same number-flow element, marked as being checked (dimmed and busy), so it rolls once confirmed.
  const flow = source("components/ui/MoneyFlow.tsx");
  assert.match(flow, /const mark = checking \? \{ "data-checking": "", "aria-busy": true \} : \{\};/);
  assert.match(flow, /animated=\{animated\} \{\.\.\.mark\} \/>/);
  assert.match(source("components/ui/MoneyFlow.module.css"), /\.money\[data-checking\] \{ opacity: \.5;/);
  // A headless balance hands the old figure on only to a screen that hears that it is being checked.
  const balance = source("components/AvailableWalletBalance.tsx");
  assert.match(balance, /const reported = state\.value \?\? \(onChecking \? state\.checking : null\);/);
  assert.match(balance, /useEffect\(\(\) => \(\) => onChecking\?\.\(false\), \[onChecking\]\);/);
  // Donate and Quick donate (one screen since K2): Donate and its handler wait for a confirmed balance.
  const donate = source("components/screens/CauseV2DonationScreen.tsx");
  assert.match(donate, /const checking = !spending\.value && !!spending\.checking;/);
  assert.match(donate, /auth !== "signedIn" \|\| spending\.status !== "ready" \|\| \(usdcCause && !usdcLine\) \|\| handlePending \|\| checking;/);
  assert.match(donate, /handlePending \|\| checking \|\| claiming \|\| tipOpen\) return;/);
  assert.equal(count(donate, /checking=\{checking\}/g), 4, "the balance line under the quick amounts (4, its dollars beside local money included)");
  // Contribute: one gate for Review contribution and Contribute.
  const contribute = source("components/screens/TransparencyScreen.tsx");
  assert.match(contribute, /const canContribute = contributeOffered && !checking && \(usdc/);
  assert.equal(count(contribute, /disabled=\{!canContribute\}/g), 2);
  assert.match(contribute, /function contribute\(\) \{\s*if \(!canContribute\) return;/);
  // Send: Review transfer and Send, buttons and handlers.
  const send = source("components/screens/SendScreen.tsx");
  assert.equal(count(send, /onChecking=\{setBalanceChecking\}/g), 2, "USDC and XLM");
  assert.match(send, /const canReview = !pending && valid && !balanceChecking;/);
  assert.match(send, /disabled=\{!canReview\}/);
  assert.match(send, /<Btn kind="primary" disabled=\{pending \|\| balanceChecking\}/);
  assert.match(send, /if \(!valid \|\| units === null \|\| pending \|\| balanceChecking \|\|/);
  assert.match(send, /if \(!recipient \|\| submitting\.current \|\| unresolvedRef\.current \|\| balanceChecking\) return;/);
  // Tip: Review tip and Confirm tip, buttons and handlers.
  const tip = source("components/screens/TipScreen.tsx");
  assert.equal(count(tip, /onChecking=\{setBalanceChecking\}/g), 2, "USDC and XLM");
  assert.match(tip, /const canReview = !pending && valid && mineChecked && ownerChecked && !balanceChecking;/);
  assert.match(tip, /disabled=\{!canReview\}/);
  assert.match(tip, /disabled=\{pending \|\| !mineChecked \|\| balanceChecking\} onClick=\{confirmTip\}/);
  assert.match(tip, /tipsUnavailable \|\| balanceChecking\) return;/);
  assert.match(tip, /if \(!reviewed \|\| busy\.current \|\| balanceChecking\) return;/);
  // Withdraw: Continue and Withdraw, buttons and handlers.
  const withdraw = source("components/screens/UsdcWithdrawScreen.tsx");
  assert.match(withdraw, /const canContinue = recipientOk && amountOk && memoOk && ready && !checking;/);
  assert.match(withdraw, /disabled=\{!canContinue\}/);
  assert.match(withdraw, /disabled=\{busy === "cancel" \|\| checking\} onClick=\{confirm\}/);
  assert.match(withdraw, /if \(!amountOk \|\| !recipientOk \|\| !memoOk \|\| checking\) return;/);
  assert.match(withdraw, /if \(!prepared \|\| checking\) return;/);
});

test("a balance being checked that cannot be read again is not left on screen: it says the balance is unavailable", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  cache.invalidateMoneyReads(); await flush();
  assert.equal((screen.render().checking as { balance: string }).balance, "10");
  screen.fetches[1].fail(); await flush();
  const failed = screen.render();
  assert.equal(failed.status, "unavailable", "the screen's own error state, never the old figure as if it were right");
  assert.equal(failed.value, null);
  assert.equal(failed.checking, null);
  screen.cleanup();
});

test("a write in another tab checks this tab's balance the same way, and a check never carries to another account", async () => {
  const phone = device(), other = phone.tab(), here = phone.tab();
  const otherCache = other.load(), cache = here.load();
  const screen = ownedRead(cache, here);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "10" }); await flush();
  otherCache.invalidateMoneyReads(); await flush();
  assert.equal(screen.render().status, "loading");
  assert.equal((screen.render().checking as { balance: string }).balance, "10");
  screen.emit("SIGNED_IN", ownerB); await flush();
  assert.equal(screen.render().checking, null, "another account never sees the first one's figure");
  screen.fetches.at(-1)!.reply({ ok: true, ownerId: ownerB, balance: "3" }); await flush();
  assert.equal((screen.render().value as { balance: string }).balance, "3");
  screen.cleanup();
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
    "../components/screens/CauseV2DonationScreen.tsx": [/causeV2ConfirmDonation\(prepared\.intentId, tipShowName\.current\)\.finally\(invalidateMoneyReads\)/,
      /confirmOrganizerTip\(prepared\.intentId, "USDC", organizerWallet, prepared\.showUsername\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/CauseV1DonationScreen.tsx": [/causeV1ConfirmDonation\(preview\.intentId\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/UsdcWithdrawScreen.tsx": [/confirmWalletUsdcWithdrawal\(prepared\.intentId\)\.finally\(invalidateMoneyReads\)/, /await enableWalletUsdc\(\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/TipScreen.tsx": [/confirmOrganizerTip\([^)]*\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/UsdcFaucetScreen.tsx": [/claimUsdcGrant\(\)\.finally\(invalidateMoneyReads\)/, /enableWalletUsdc\(\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/ReceiveScreen.tsx": [/await enableWalletUsdc\(\)\.finally\(invalidateMoneyReads\)/],
    "../components/screens/PrototypeReferralsScreen.tsx": [/\(action === "trustline" \? setupReferralTrustlineAction\(\) : claimReferralRewardAction\(\)\)\.finally\(invalidateMoneyReads\)/],
    "../components/cause-v5/DonateScreen.tsx": [/actions\.confirmGift\(review\.intentId, as\)\.finally\(invalidateMoneyReads\)/],
    "../components/cause-v5/RefundCard.tsx": [/actions\.confirmRefund\(refund\.intentId\)\.finally\(invalidateMoneyReads\)/, /actions\.takeReturn\(routeId\)\.catch\([^\n]*\)\.finally\(invalidateMoneyReads\);/],
    // Every write on an organizer's Cause v5 page (the next test); and once a payment nobody knew the end of (a withdrawal, or
    // fee and tips on their way to the exchange) is settled, or the page is left before it is.
    "../components/cause-v5/ManageScreen.tsx": [/actions: given, withdraw \}/, /const actions = useMemo\(\(\) => droppingMoneyReads\(given, /,
      /return \(\) => \{ active = false; window\.clearInterval\(timer\); invalidateMoneyReads\(\); \};\n {2}\}, \[reading, view\.routeId\]\);/, /const reading = unanswered \|\| unknownYet\(view\);/],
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
const serverCache = () => appRequire()<ServerCache>("@/lib/server/shortReadCache");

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
  const strip = home.slice(home.indexOf("useEffect(() => {\n    if (!tickerIds) return;"), home.indexOf("return <PrototypeHomeScreen liveData"));
  assert.doesNotMatch(strip.slice(0, strip.indexOf("// Once Home has settled")), /whenScreenSettled/);
  // The four wallet screens too (25 Dec 2026: a tap showed nothing for 0.65 to 1.1 s on a slow line), on a phone whose
  // connection allows it. Only the two whose server part carries no balance are kept whole.
  assert.match(strip, /return whenScreenSettled\(\(\) => \{\n\s*void warmPrivateReads\(\)\.catch\(\(\) => \{\}\);\n\s*if \(webView \|\| !connectionAllowsExtras\(\)\) return;/);
  assert.deepEqual([...strip.matchAll(/router\.prefetch\("([^"]+)"(, whole)?\)/g)].map(([, to, whole]) => `${to}${whole ? " whole" : ""}`),
    ["/topup whole", "/receive whole", "/send"]);
  const warm = readFileSync(new URL("../lib/ui/private-read.ts", import.meta.url), "utf8");
  for (const key of ["activity", "spending", "receive"]) assert.match(warm, new RegExp(`revalidateCached\\(owner, PRIVATE_KEYS\\.${key},`));
  assert.doesNotMatch(warm, /from "@\/app\//, "the warm-up never queues a Server Action");
});

test("a focus before the session names the account neither reads as a guest nor drops what the device kept", async () => {
  const browser = tab(), cache = browser.load();
  // Home already named the account from the session cookie (app/page.tsx) and the device kept its balance.
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "/api/account/spending", { ok: true, ownerId: ownerA, balance: "10" });
  const screen = ownedRead(cache, browser);
  assert.equal(screen.first.status, "ready");
  browser.window.dispatchEvent({ type: "focus" }); await flush();
  assert.equal(screen.fetches.length, 0);
  assert.equal(screen.render().status, "ready");
  assert.equal(kept(browser.store).length, 1);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  assert.equal(screen.fetches.length, 1, "the session's own event reads it again");
});

test("a cold start names the account from the session cookie alone, never an anonymous, foreign or unreadable one", () => {
  const ssr = createRequire(import.meta.url)("@supabase/ssr") as {
    createChunks(key: string, value: string, size?: number): { name: string; value: string }[]; stringToBase64URL(value: string): string };
  const { sessionCookieOwner: owner } = appRequire({ stubs: {
    "@supabase/ssr": ssr,
    "@/lib/supabase/client": { createSupabaseBrowser() { throw Error("the cookie path never starts the SDK"); } },
    "@/lib/supabase/env": { SUPABASE_URL: "https://abcdefghijklmnop.supabase.co", supabaseConfigured: () => true },
  } })<{ sessionCookieOwner(cookies: string): string | null }>("@/lib/ui/session-owner");
  const name = "sb-abcdefghijklmnop-auth-token";
  // As @supabase/ssr writes it in a browser: "base64-" + base64url JSON, split into chunks when long, each URI-encoded.
  const cookie = (user: object, size?: number) => ssr.createChunks(name, `base64-${ssr.stringToBase64URL(JSON.stringify({ access_token: "jwt", expires_at: 1, user }))}`, size)
    .map(part => `${part.name}=${encodeURIComponent(part.value)}`).join("; ");
  assert.equal(owner(`theme=dark; ${cookie({ id: ownerA, email: "ä@example.test" })}`), ownerA);
  const long = cookie({ id: ownerA, user_metadata: { bio: "x".repeat(5_000) } }, 1_000);
  assert.match(long, new RegExp(`${name}\.3=`), "the session is split");
  assert.equal(owner(long), ownerA, "chunks are joined");
  assert.equal(owner(`${name}=${encodeURIComponent(JSON.stringify({ user: { id: ownerB } }))}`), ownerB, "the older plain JSON value");
  assert.equal(owner(cookie({ id: ownerA, is_anonymous: true })), null);
  assert.equal(owner(cookie({ id: "not-an-account" })), null);
  assert.equal(owner(cookie({ id: ownerA }).replace(name, "sb-otherproject-auth-token")), null, "another project's session");
  assert.equal(owner(`${name}=base64-%%%`), null);
  assert.equal(owner(`${name}=base64-${ssr.stringToBase64URL("{\"user\":")}`), null);
  assert.equal(owner(""), null);
});

test("a cold start draws Home's kept card before the first paint, for the session cookie's account only, never unmasked", () => {
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const cold = home.slice(home.indexOf("useLayoutEffect(() => {"), home.indexOf("}, [initialWallet]);"));
  assert.match(cold, /const owner = sessionCookieOwner\(\);\s*if \(!owner\) return;\s*rememberOwner\(owner\);\s*const kept = keptWallet\(owner\);/);
  // The server answered for no account or another one: what the device kept for the cookie's account goes, from the
  // device and from the screen, and that answer is not shown as the account's either.
  assert.match(home, /if \(owner && answer\.ownerId !== owner\) \{[^}]*clearPrivateCache\(\);\s*setOrganizer\(null\); setOwnCauses\(null\);\s*setHandle\(null\); setWallet\(null\); setWalletError\("Your wallet balance is unavailable\."\);\s*return;\s*\}/);
  const screen = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  // Home reads Hide balance through Security's one choice (lib/ui/hide-balance.ts, K11), in a layout effect.
  assert.match(screen, /const \[hidden, setHidden\] = useHideBalance\(\);/);
  const hideBalance = readFileSync(new URL("../lib/ui/hide-balance.ts", import.meta.url), "utf8");
  assert.match(hideBalance, /useLayoutEffect\(\(\) => \{\s*const sync = \(\) => setHidden\(readHideBalance\(\)\);\s*sync\(\);/,
    "Hide balance applies in the same pre-paint pass as the kept card");
});

/** useActivityMonth over one tab's real cache: each render runs the effect as React does when its inputs changed. */
function monthRead(cache: Cache, owner = ownerA) {
  const reads: { fresh: unknown; signal: AbortSignal; reply(value: unknown): void; fail(): void }[] = [];
  let state: unknown, seen = "";
  const refs: { current: unknown }[] = [];
  let refAt = 0, effect = () => {}, inputs = "";
  const { useActivityMonth: readMonth, warmActivityMonth: warm } = appRequire({ stubs: {
    react: {
      useState: () => [state ?? null, (next: unknown) => { state = typeof next === "function" ? (next as (v: unknown) => unknown)(state ?? null) : next; }],
      useRef: (current: unknown) => refs[refAt] ? refs[refAt++] : refs[refAt++] = { current },
      useEffect(run: () => void, deps: unknown[]) { effect = run; inputs = JSON.stringify(deps); },
    },
    "@/lib/ui/private-cache": cache,
    "@/lib/ui/wallet-activity-read": { readWalletActivityMonth: (_from: number, _to: number, signal: AbortSignal, fresh: unknown) =>
      new Promise((resolve, reject) => { reads.push({ fresh, signal, reply: resolve, fail: () => reject(Error("offline")) }); }) },
  }, globals: { Date: DeviceDate } })<{ useActivityMonth(key: string, head: string | null): { totals: { inUnits: bigint }; complete: boolean } | "failed" | null;
    warmActivityMonth(owner: string, items: { id: string; createdAt: string }[], morePages: boolean): Promise<void> }>("@/lib/ui/useActivityMonth");
  const draw = (head: string | null = "a", key = `${owner}:1:2`) => {
    refAt = 0;
    const read = readMonth(key, head);
    if (inputs !== seen) { seen = inputs; effect(); }
    return read && read !== "failed" ? [Number(read.totals.inUnits), read.complete] : read;
  };
  return { reads, draw, warm };
}
const month = (inUnits: number, more: object = {}) => ({ ok: true, ownerId: ownerA, complete: true, inUnits: String(inUnits), xlm: 0, transfers: 1, causes: 0, xlmGifts: 0,
  out: { donated: "0", vault: "0", sent: "0", tip: "0", withdraw: "0", other: "0" }, ...more });

test("Activity's month shows the last answer kept for it at once, then the read replaces it", async () => {
  const phone = device(), cache = phone.tab().load();
  cache.rememberOwner(ownerA);
  const first = monthRead(cache);
  assert.equal(first.draw(), null, "nothing kept: the figures wait");
  first.reads[0].reply(month(5)); await flush();
  assert.deepEqual(first.draw(), [5, true]);

  // Opened again, in this tab or after the app was closed: drawn on the first render, and always read again.
  const later = phone.tab().load();
  later.rememberOwner(ownerA);
  for (const kept of [cache, later]) {
    const again = monthRead(kept);
    assert.deepEqual(again.draw(null), [5, true], "before the list's own read names its newest movement");
    assert.equal(again.reads.length, 0);
    assert.deepEqual(again.draw(), [5, true]);
    assert.deepEqual([again.reads.length, again.reads[0].fresh], [1, false]);
    assert.equal(again.draw("a", `${ownerA}:2:3`), null, "another month has none of it");
    again.reads[0].reply(month(9)); again.reads[1].fail(); await flush();
    assert.equal(again.draw("a", `${ownerA}:2:3`), "failed");
  }
  // A read that fails leaves the kept month while no movement is newer than it.
  const offline = monthRead(cache);
  offline.draw(); offline.reads[0].fail(); await flush();
  assert.deepEqual(offline.draw(), [5, true]);
  // A newer movement reads past the server's copy, and the read before it is dropped. The kept month shows meanwhile; once
  // that read fails it would leave the movement out, so it is no longer the month, here or on the next visit.
  const missed = monthRead(cache);
  missed.draw();
  assert.deepEqual(missed.draw("b"), [5, true]);
  assert.deepEqual(missed.reads.map(read => [read.fresh, read.signal.aborted]), [[false, true], [true, false]]);
  missed.reads[1].fail(); missed.reads[0].reply(month(1)); await flush();
  assert.equal(missed.draw("b"), "failed");
  const next = monthRead(cache);
  assert.deepEqual(next.draw("b"), [5, true]);
  assert.equal(next.reads[0].fresh, true, "the server's copy can be from before that movement too");
  next.reads[0].reply({ ok: false, code: "unavailable" }); await flush();
  assert.equal(next.draw("b"), "failed");
  assert.equal(next.draw("c"), "failed", "nor while the next movement is read");
  next.reads[1].reply(month(6)); await flush();
  assert.deepEqual(next.draw("c"), [6, true]);
  assert.deepEqual(monthRead(cache).draw("c"), [6, true]);
  // A month cut short stays one that says so.
  const busy = monthRead(cache);
  busy.draw(); busy.reads[0].reply(month(7, { complete: false })); await flush();
  assert.deepEqual(monthRead(cache).draw(), [7, false]);
});

test("a month read is kept even when Activity was left before it answered", async () => {
  const cache = tab().load();
  cache.rememberOwner(ownerA);
  const left = monthRead(cache);
  left.draw();
  assert.equal(left.reads[0].signal.aborted, false);
  left.reads[0].reply(month(5)); await flush();
  assert.deepEqual(monthRead(cache).draw(), [5, true]);
});

test("a kept month is the account's own, goes with a sign-out or a money write, and never comes from before that write", async () => {
  const phone = device(), cache = phone.tab().load();
  const keep = async (value: unknown = month(5)) => { const read = monthRead(cache); read.draw(); read.reads[0].reply(value); await flush(); return read; };
  cache.rememberOwner(ownerA);
  // The server answered for another account (signed in there from another tab): neither shown nor kept.
  assert.equal((await keep(month(5, { ownerId: ownerB }))).draw(), "failed");
  assert.equal((await keep({ ok: true, complete: true })).draw(), "failed", "nor an answer without its account or totals");
  assert.deepEqual(kept(phone.store), []);

  await keep();
  assert.equal(kept(phone.store).length, 1);
  assert.equal(monthRead(cache, ownerB).draw(), null, "another account never reads it");
  cache.invalidateMoneyReads();
  const after = monthRead(cache);
  assert.equal(after.draw(), null);
  assert.equal(after.reads[0].fresh, true, "past the server's copy, which can be from before the write");
  cache.invalidateMoneyReads();
  after.reads[0].reply(month(5)); await flush();
  assert.equal(monthRead(cache).draw(), null, "read before the second write: not kept");

  await keep();
  cache.clearPrivateCache();
  assert.deepEqual(kept(phone.store), []);
  cache.rememberOwner(ownerA);
  assert.equal(monthRead(cache).draw(), null);
});

// Review of PR 717, 24 Dec 2026: Home kept "To withdraw $47.50" and drew it again right after all of it was withdrawn.
test("on an organizer's Cause v5 page every action that can move money drops what Home kept, whatever its outcome", async () => {
  const cache = tab().load();
  cache.rememberOwner(ownerA);
  const lost = () => Promise.reject(Error("lost")), refused = async () => ({ ok: false, code: "checking" });
  const given = { checkDestination: refused, prepareWithdraw: refused, confirmWithdraw: lost, prepareSendAgain: refused, confirmSendAgain: refused, reconcile: refused, markSeen: refused,
    prepareProof: refused, confirmProof: refused, prepareShare: lost, confirmShare: refused, somethingNew: refused };
  // The page itself, with the sheets it hands its actions to standing in: what they get is what a tap runs.
  const sheets: (typeof given)[] = [];
  const Sheet = ({ actions }: { actions: typeof given }) => { sheets.push(actions); return null; };
  const load = appRequire({ stubs: { "@/lib/ui/private-cache": cache, "@/components/I18nProvider": { useT: () => ({ locale: "en" }) }, "@/lib/ui/useGoBack": { useGoBack: () => () => {} }, "next/navigation": { useRouter: () => ({}) },
    "@/components/cause-v5/WithdrawSheet": { default: Sheet }, "@/components/cause-v5/ProofSheet": { default: Sheet } } });
  const { previewView } = load<{ previewView(state: string, network: string): unknown }>("@/lib/cause-v5-preview");
  const { default: ManageScreen } = load<{ default: ComponentType<{ view: unknown; actions: unknown }> }>("@/components/cause-v5/ManageScreen");
  renderToStaticMarkup(createElement(ManageScreen, { view: previewView("first", "testnet"), actions: given }));
  assert.equal(sheets.length, 2);
  const key = cache.PRIVATE_KEYS.ownCauses, dropped: string[] = [];
  for (const actions of sheets) for (const name of Object.keys(given) as (keyof typeof given)[]) {
    cache.writeCached(ownerA, key, { ok: true });
    const answer = await actions[name]().catch(() => "lost");
    assert.deepEqual(answer, given[name] === lost ? "lost" : { ok: false, code: "checking" }, `${name} answers as it did`);
    if (!cache.readCached(ownerA, key)) dropped.push(name);
  }
  const writes = ["confirmWithdraw", "confirmSendAgain", "confirmProof", "confirmShare", "somethingNew"];
  assert.deepEqual(dropped, [...writes, ...writes], "an address check, a review or another look at Stellar keeps it; an action nobody named does not");
});

test("an organizer's causes on Home come from a GET beside the wallet card, and the last ones kept are drawn meanwhile", async () => {
  const phone = device(), browser = phone.tab(), cache = browser.load();
  cache.rememberOwner(ownerA);
  const replies: ((value: unknown) => void)[] = [];
  const api = appRequire({ globals: { window: browser.window, Date: DeviceDate, fetch: (path: string) => {
    assert.equal(path, "/api/account/causes");
    return new Promise(resolve => replies.push(value => resolve({ ok: true, json: async () => value })));
  } }, stubs: { "@/lib/ui/private-cache": cache } })<{ keptOwnCauses(owner: string | null): unknown; readOwnCauses(owner: string): Promise<unknown> }>("@/lib/ui/private-read");
  const rows = [{ routeId: "v5-7", withdrawableUnits: "50000000" }];
  const read = async (value: unknown) => { const answer = api.readOwnCauses(ownerA).catch(() => "failed"); replies.shift()!(value); return answer; };
  assert.deepEqual([api.keptOwnCauses(ownerA), api.keptOwnCauses(null)], [null, null]);
  for (const wrong of [{ ok: true, ownerId: ownerB, rows }, { ok: false, code: "unavailable" }, { ok: true, ownerId: ownerA }, null]) {
    assert.equal(await read(wrong), "failed");
    assert.equal(api.keptOwnCauses(ownerA), null);
  }
  assert.deepEqual(await read({ ok: true, ownerId: ownerA, rows }), rows);
  assert.deepEqual(api.keptOwnCauses(ownerA), rows);
  assert.equal(api.keptOwnCauses(ownerB), null);
  // What a cause still holds is money: a write drops it, and a read from before that write is not kept.
  const running = api.readOwnCauses(ownerA);
  cache.invalidateMoneyReads();
  replies.shift()!({ ok: true, ownerId: ownerA, rows }); await running;
  assert.equal(api.keptOwnCauses(ownerA), null);
  await read({ ok: true, ownerId: ownerA, rows });
  cache.clearPrivateCache();
  assert.deepEqual([api.keptOwnCauses(ownerA), kept(phone.store)], [null, []]);

  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(home, /causeV5OwnedCauses|cause-v5-actions/, "not a Server Action: those run one at a time");
  assert.match(home, /void readOwnCauses\(organizer\)/);
  // Without a place of its own while its code loads, React holds back all of Home: the balance and this read with it.
  assert.match(home, /const OrganizerCauses = dynamic\([^;]*\{ loading: \(\) => <div className="sl-skel"/);
  assert.match(home, /ownCauses\.owner === organizer \? ownCauses\.rows : keptOwnCauses\(organizer\);/);
  // The number beside them is the account's whole count from the same answer, never the length of the v5 rows.
  assert.match(home, /const ownTotal = readCached<[^;]+>\(organizer, PRIVATE_KEYS\.ownCauses\)\?\.value\.total \?\? null;/);
  assert.match(home, /<OrganizerCauses rows=\{ownRows\} total=\{ownTotal\} \/>/);
  // After a money write only the name is kept: with it, that the account runs a cause, so both reads still start together.
  assert.match(home, /initialWallet \? initialWallet\.organizer : keptOrganizer\(knownOwner\(\)\)/);
  assert.match(home, /setHandle\(keptHandle\(owner\)\);\s*setOrganizer\(keptOrganizer\(owner\)\);/);
});

test("the organizer's causes GET names the account the server verified, and stays private", async () => {
  let launched: number | null | Error = null;
  const get = async (owner: string | null, own: unknown, url = "https://salapi.app/api/account/causes") => {
    const { GET } = appRequire({ stubs: {
      "@/app/cause-v5-actions": { causeV5OwnedCauses: async () => { if (own instanceof Error) throw own; return own; } },
      "@/lib/server/userWallet": { verifiedOwnerOrNull: async () => owner, storedWalletPublicKey: async (id: string) => `wallet of ${id}` },
      "@/lib/server/ownedCauseCount": { readOwnedCauseCount: async (id: string, wallet: string) => {
        assert.deepEqual([id, wallet], [ownerA, `wallet of ${ownerA}`]);
        if (launched instanceof Error) throw launched;
        return launched;
      } },
    } })<{ GET(request: Request): Promise<Response> }>("@/app/api/account/causes/route");
    const response = await GET(new Request(url));
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(response.headers.get("Vary"), "Cookie");
    return [response.status, await response.json()];
  };
  assert.deepEqual(await get(ownerA, { ok: true, rows: [] }), [200, { ok: true, ownerId: ownerA, rows: [], total: null }]);
  // Every cause they launched, the earlier kinds too. A count that fails, or that is short of the rows, is no number at all.
  const rows = [{ routeId: "v5-2" }, { routeId: "v5-1" }];
  for (const [count, total] of [[5, 5], [2, 2], [1, null], [null, null], [new Error("down"), null]] as const) {
    launched = count;
    assert.deepEqual(await get(ownerA, { ok: true, rows }), [200, { ok: true, ownerId: ownerA, rows, total }], String(count));
  }
  assert.deepEqual(await get(ownerA, { ok: false, code: "unavailable" }), [200, { ok: false, code: "unavailable" }]);
  assert.deepEqual(await get(null, { ok: true, rows: [] }), [200, { ok: false, code: "signed_out" }]);
  assert.deepEqual(await get(ownerA, new Error("down")), [503, { ok: false, code: "unavailable" }]);
  assert.deepEqual(await get(ownerA, { ok: true, rows: [] }, "https://salapi.app/api/account/causes?owner=1"), [400, { ok: false, code: "invalid_input" }]);
});

/** What the account's other GETs answer (Home's card, an organizer's own causes, the spendable balance, Receive, For you). */
const ANSWERS = { "/api/account/home": { ownerId: ownerA, handle: "ariq", organizer: true, wallet: { usdcUnits: "963400000" } },
  "/api/account/causes": { ok: true, ownerId: ownerA, rows: [{ routeId: "v5-1" }] }, "/api/account/spending": { ok: true, ownerId: ownerA },
  "/api/account/receive": { ok: true, ownerId: ownerA }, "/api/account/you": { ok: true, ownerId: ownerA, handle: "ariq" }, "/api/account/for-you": { ok: true, ownerId: ownerA, donated: [{ id: "v3-1", at: 1 }], followedWallets: ["G"] } };
/** lib/ui/private-read.ts over one tab's real cache, with `reads` answering Activity in turn and `answers` the other GETs. */
function afterWriteRead(reads: (() => Promise<unknown>)[], owner: string | null = ownerA, answers: Record<string, unknown> = {}) {
  const browser = tab();
  const cache = browser.load() as Cache & Record<string, unknown>;
  const calls: { cursor: unknown; fresh: unknown }[] = [], months: { from: number; to: number; fresh: unknown }[] = [];
  const waits: number[] = [], asked: string[] = [];
  /** The read after a write that named no transaction, held until the test runs it. */
  let later: (() => void) | null = null;
  const page = { visibilityState: "visible" };
  const api = appRequire({ globals: {
    window: browser.window, Date: DeviceDate, document: page, clearTimeout: () => { later = null; },
    setTimeout: (callback: () => void, ms: number) => { if (ms === 5_000) { later = callback; return 1; } waits.push(ms); callback(); },
    fetch: async (path: string) => { asked.push(path); return answers[path] ? { ok: true, json: async () => answers[path] } : { ok: false }; },
  }, stubs: {
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }) },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/ui/session-owner": { sessionOwnerId: async () => owner },
    "@/lib/ui/private-cache": cache,
    "@/lib/ui/wallet-activity-read": { readWalletActivity: (cursor: unknown, _signal: unknown, fresh: unknown) => {
      calls.push({ cursor, fresh });
      const next = reads.shift();
      return next ? next() : Promise.reject(Error("No more reads in this test"));
    }, readWalletActivityMonth: async (from: number, to: number, _signal: unknown, fresh: unknown) => { months.push({ from, to, fresh }); return month(5); } },
  } })<{ keepActivityAfterWrite(hash: unknown): Promise<void>; warmPrivateReads(): Promise<void>; warmActivity(): Promise<void>; privateCacheOwner(): Promise<string | null>;
    keptForYou(owner: string | null): unknown }>("@/lib/ui/private-read");
  return { cache, calls, months, waits, asked, page, api, keep: api.keepActivityAfterWrite, kept: () => cache.readCached(ownerA, "/api/account/activity")?.value,
    /** The balance the next Home would open with. */
    balance: () => (cache.readCached(ownerA, "home-wallet")?.value as { wallet: { usdcUnits: string } } | undefined)?.wallet.usdcUnits,
    waiting: () => later !== null, async run() { later?.(); later = null; for (let i = 0; i < 5; i++) await flush(); } };
}
const written = "a".repeat(64);
const page = (...hashes: string[]) => ({ ok: true, ownerId: ownerA, address: "G", items: hashes.map(hash => ({ hash })), nextCursor: null });

test("after a confirmed write Activity is read again in the background and kept once it lists that write", async () => {
  const late = afterWriteRead([async () => page("b".repeat(64)), async () => page(written, "b".repeat(64))]);
  await late.keep(written);
  assert.deepEqual(late.calls, [{ cursor: null, fresh: true }, { cursor: null, fresh: true }], "both reads skip the server's short copy");
  assert.deepEqual(late.waits, [2_500]);
  assert.deepEqual(late.kept(), page(written, "b".repeat(64)));

  // No answer lists it yet: nothing is kept, so the screen reads as before.
  const missing = afterWriteRead([async () => page("b".repeat(64)), async () => page("b".repeat(64)), async () => page("b".repeat(64))]);
  await missing.keep(written);
  assert.equal(missing.calls.length, 3);
  assert.deepEqual(missing.waits, [2_500, 7_500], "the last look is after the read 5 s after the write");
  assert.equal(missing.kept(), undefined);
});

test("a read overtaken by another write, another account, a failure or an unconfirmed hash keeps nothing", async () => {
  const held = deferred<unknown>();
  const overtaken = afterWriteRead([() => held.promise]);
  const running = overtaken.keep(written);
  await flush();
  overtaken.cache.invalidateMoneyReads();
  held.resolve(page(written));
  await running;
  assert.equal(overtaken.kept(), undefined, "read before the second write's drop");

  const other = afterWriteRead([async () => ({ ...page(written), ownerId: ownerB })]);
  await other.keep(written);
  assert.equal(other.calls.length, 1, "no retry for another account's answer");
  assert.equal(other.kept(), undefined);

  const failed = afterWriteRead([]);
  await failed.keep(written);
  assert.equal(failed.calls.length, 3, "a read that failed says nothing of the write: asked again, then left");
  assert.equal(failed.kept(), undefined);

  for (const hash of [undefined, "", "A".repeat(64), "a".repeat(63)]) {
    const none = afterWriteRead([]);
    await none.keep(hash);
    assert.equal(none.calls.length, 0, String(hash));
  }
  const guest = afterWriteRead([], null);
  await guest.keep(written);
  assert.equal(guest.calls.length, 0);
});

test("once Home has settled, the first tap on every tab has its answer: Home's card, own causes, the balance, Receive, Profile and For you", async () => {
  const home = afterWriteRead([async () => page()], ownerA, ANSWERS);
  await home.api.warmPrivateReads();
  assert.deepEqual(home.asked.toSorted(), Object.keys(ANSWERS).toSorted(), "plain GETs, one each");
  assert.equal(home.balance(), "963400000");
  assert.equal((home.cache.readCached(ownerA, "you-overview")?.value as { handle: string }).handle, "ariq");
  assert.deepEqual((home.api.keptForYou(ownerA) as { followedWallets: string[] }).followedWallets, ["G"]);
  assert.equal(home.api.keptForYou(ownerB), null, "never another account's");
  // What is kept is not asked again; what a sign-out took is gone.
  await home.api.warmPrivateReads();
  assert.equal(home.asked.length, 6);
  home.cache.clearPrivateCache();
  assert.equal(home.api.keptForYou(ownerA), null);
  assert.equal(home.balance(), undefined);

  // An answer for someone else, a refused balance or a broken For you is never kept, and own causes are asked for an organizer only.
  const wrong = afterWriteRead([async () => page()], ownerA, { ...ANSWERS, "/api/account/home": { ownerId: ownerB, wallet: {} }, "/api/account/for-you": { ...ANSWERS["/api/account/for-you"], donated: [{ id: 1 }] } });
  await wrong.api.warmPrivateReads();
  assert.equal(wrong.cache.readCached(ownerA, "home-wallet"), null);
  assert.equal(wrong.api.keptForYou(ownerA), null);
  const donor = afterWriteRead([async () => page()], ownerA, { ...ANSWERS, "/api/account/home": { ownerId: ownerA, wallet: { usdcUnits: "1" } } });
  await donor.api.warmPrivateReads();
  assert.equal(donor.balance(), "1");
  assert.ok(!donor.asked.includes("/api/account/causes"));
  const refused = afterWriteRead([async () => page()], ownerA, { ...ANSWERS, "/api/account/home": { ownerId: ownerA, wallet: { ok: false } } });
  await refused.api.warmPrivateReads();
  assert.equal(refused.cache.readCached(ownerA, "home-wallet"), null);
});

test("a tap while the month is read ahead waits for that read; a newer movement asks for its own", async () => {
  const cache = tab().load();
  cache.rememberOwner(ownerA);
  const screen = monthRead(cache), createdAt = "2026-12-30T03:00:00Z", { from, to } = monthRange(createdAt), key = `${ownerA}:${from}:${to}`;
  void screen.warm(ownerA, [{ id: "90:payment", createdAt }], true);
  assert.equal(screen.draw("90", key), null);
  assert.equal(screen.reads.length, 1, "one read for both");
  screen.draw("91", key);
  assert.equal(screen.reads.length, 2);
  screen.reads[1].reply(month(7)); await flush();
  screen.reads[0].reply(month(5)); await flush();
  assert.deepEqual(screen.draw("91", key), [7, true], "the older read answers late and changes nothing");
  assert.equal((cache.readCached(ownerA, `/api/account/activity/month:${from}:${to}`)?.value as { head: string }).head, "91");
});

test("a tap that asks for the month before it is read ahead is the only read of it", async () => {
  const cache = tab().load();
  cache.rememberOwner(ownerA);
  const screen = monthRead(cache), createdAt = "2026-12-30T03:00:00Z", { from, to } = monthRange(createdAt), key = `${ownerA}:${from}:${to}`;
  screen.draw("90", key);
  const ahead = screen.warm(ownerA, [{ id: "90:payment", createdAt }], true);
  assert.equal(screen.reads.length, 1, "one read for both");
  screen.reads[0].reply(month(5)); await ahead; await flush();
  assert.deepEqual(screen.draw("90", key), [5, true]);
  // A list read ahead that answers after a newer one never stops the month the screen waits for.
  screen.draw("91", key);
  await screen.warm(ownerA, [{ id: "90:payment", createdAt }], true);
  assert.deepEqual(screen.reads.map(read => read.signal.aborted), [false, false]);
  screen.reads[1].reply(month(6)); await flush();
  assert.deepEqual(screen.draw("91", key), [6, true]);
  // Read again on the next visit, and dropped for another month chosen meanwhile.
  screen.draw("91", `${ownerA}:1:2`); screen.draw("91", key);
  assert.deepEqual(screen.reads.map(read => read.signal.aborted), [false, false, true, false]);
});

test("Activity is read ahead with the month it opens with, once, and a tap meanwhile waits for that same month", async () => {
  const rows = (...days: string[]) => days.map((day, index) => ({ id: `${90 - index}:payment`, createdAt: `2026-12-${day}T03:00:00Z`, hash: written }));
  const list = (items: unknown[], nextCursor: string | null) => async () => ({ ok: true, ownerId: ownerA, address: "G", items, nextCursor });
  // Every row in one month and more of it on earlier pages: only the server can total that month.
  const home = afterWriteRead([list(rows("30", "12"), "9")]);
  await Promise.all([home.api.warmActivity(), home.api.warmActivity()]);
  assert.equal(home.calls.length, 1);
  assert.equal(home.months.length, 1);
  assert.equal(home.months[0].fresh, true);
  const { from, to } = home.months[0];
  assert.equal((home.cache.readCached(ownerA, `/api/account/activity/month:${from}:${to}`)?.value as { head: string }).head, "90", "kept with the newest movement, as the screen keeps it");
  await home.api.warmActivity();
  assert.deepEqual([home.calls.length, home.months.length], [1, 1], "nothing to ask while it is kept");
  // A list from days ago shows, and is read ahead again; a read that fails leaves it.
  const old = page("b".repeat(64)), days = afterWriteRead([async () => { throw Error("offline"); }, list(rows("30", "12"), "9")]);
  await days.api.privateCacheOwner();
  days.cache.writeCached(ownerA, "/api/account/activity", old, { now: Date.now() - 3 * 24 * HOUR });
  await assert.rejects(days.api.warmActivity());
  assert.deepEqual(days.kept(), old);
  await days.api.warmActivity();
  assert.deepEqual([(days.kept() as { items: { id: string }[] }).items[0].id, days.calls.length, days.months.length], ["90:payment", 2, 1]);
  // The rows hold the whole month, or there is none: the screen adds it up itself.
  for (const [items, more] of [[rows("30"), null], [[], null], [[...rows("30"), { ...rows("30")[0], createdAt: "2026-11-02T03:00:00Z" }], "9"]] as const) {
    const whole = afterWriteRead([list([...items], more)]);
    await whole.api.warmActivity();
    assert.equal(whole.months.length, 0);
  }
  const home2 = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(home2, /void warmActivity\(\)\.catch\(\(\) => \{\}\);\s*return whenScreenSettled\(/, "asked for before the screen settles");
});

test("after a gift the way back to Home has the new balance: read once the write is listed, or a ledger after the last write", async () => {
  // The gift is listed on the second look only: until then the balance could still be the one from before it.
  const answers = { ...ANSWERS }, seen: number[] = [];
  const gift = afterWriteRead([async () => { seen.push(gift.asked.length); return page(); }, async () => { seen.push(gift.asked.length); return page(written); }], ownerA, answers);
  await gift.api.privateCacheOwner();
  gift.cache.writeCached(ownerA, "home-wallet", { ownerId: ownerA, wallet: { usdcUnits: "993400000" } });
  gift.cache.invalidateMoneyReads();
  assert.equal(gift.balance(), undefined, "the balance from before the gift is gone at once");
  await gift.keep(written);
  assert.deepEqual(seen, [0, 0], "no balance is read before the write is listed");
  assert.equal(gift.balance(), "963400000");

  // The tip that follows names no transaction here: dropped again, then read a ledger later, once for however many writes.
  answers["/api/account/home"] = { ...ANSWERS["/api/account/home"], wallet: { usdcUnits: "953400000" } };
  gift.cache.invalidateMoneyReads(); gift.cache.invalidateMoneyReads();
  assert.equal(gift.balance(), undefined);
  assert.equal(gift.waiting(), true);
  await gift.run();
  assert.equal(gift.balance(), "953400000");
  // A window nobody looks at reads nothing.
  gift.page.visibilityState = "hidden";
  const before = gift.asked.length;
  gift.cache.invalidateMoneyReads();
  await gift.run();
  assert.equal(gift.asked.length, before);
});

test("a balance read before the write was listed never outlives it", async () => {
  // The history service trails: the read 5 s after the write still answers the balance from before the gift.
  const answers: Record<string, unknown> = { ...ANSWERS, "/api/account/home": { ...ANSWERS["/api/account/home"], wallet: { usdcUnits: "993400000" } }, "/api/account/you": { ...ANSWERS["/api/account/you"], gifts: 1 } };
  const listed = deferred<unknown>();
  const gift = afterWriteRead([() => listed.promise], ownerA, answers);
  await gift.api.privateCacheOwner();
  gift.cache.invalidateMoneyReads();
  const keeping = gift.keep(written);
  await gift.run();
  assert.equal(gift.balance(), "993400000");
  assert.deepEqual([gift.calls.length, gift.kept()], [1, undefined], "a list without the gift is never read ahead, nor kept");
  // Now it is listed: every figure kept meanwhile is read again, and stays on screen until the new one is here.
  Object.assign(answers, { "/api/account/home": { ...ANSWERS["/api/account/home"], wallet: { usdcUnits: "953400000" } }, "/api/account/you": { ...ANSWERS["/api/account/you"], gifts: 2 } });
  gift.asked.length = 0;
  listed.resolve(page(written));
  await keeping;
  assert.equal(gift.balance(), "953400000");
  assert.equal((gift.cache.readCached(ownerA, "you-overview")?.value as { gifts: number }).gifts, 2, "Profile's totals have the gift");
  assert.deepEqual(gift.asked.toSorted(), Object.keys(ANSWERS).toSorted(), "one read each");
  assert.deepEqual(gift.kept(), page(written));
  // The read that follows finds all of it kept: it ends there.
  await gift.run();
  assert.equal(gift.asked.length, 6);
  assert.equal(gift.waiting(), false);
});

test("Profile's totals never come from a read that began before the gift", async () => {
  const early = deferred<unknown>(), answers: Record<string, unknown> = { ...ANSWERS };
  let asked = 0;
  // Profile's card is still being read, from before the gift, when the gift is listed.
  Object.defineProperty(answers, "/api/account/you", { enumerable: true, get: () => ({ ...ANSWERS["/api/account/you"], gifts: 2 }) });
  const gift = afterWriteRead([async () => page(written)], ownerA, answers);
  await gift.api.privateCacheOwner();
  const reading = gift.cache.revalidateCached(ownerA, "you-overview", () => { asked += 1; return early.promise; }, () => true);
  await gift.keep(written);
  early.resolve({ ...ANSWERS["/api/account/you"], gifts: 1 });
  await reading;
  assert.equal(asked, 1);
  assert.equal((gift.cache.readCached(ownerA, "you-overview")?.value as { gifts: number }).gifts, 2);
});

test("Home's card and For you as GETs name the account the server verified, and stay private", async () => {
  const asked: unknown[] = [];
  let card: () => unknown = () => ({ ownerId: ownerA });
  const routes = { home: { "@/lib/server/homeFirstReads": { homeCard: async (fresh: unknown) => { asked.push(fresh); return card(); } } },
    "for-you": { "@/lib/server/forYou": { readForYouSignals: async () => ({ ok: true, ownerId: ownerA }) } } };
  for (const [name, stubs] of Object.entries(routes)) {
    const { GET } = appRequire({ stubs })<{ GET(request: Request): Promise<Response> }>(`@/app/api/account/${name}/route`);
    const ok = await GET(new Request(`https://salapi.app/api/account/${name}`, { headers: { "x-salapi-fresh": "1" } }));
    assert.equal(ok.headers.get("Cache-Control"), "private, no-store");
    assert.equal(ok.headers.get("Vary"), "Cookie");
    assert.equal((await ok.json()).ownerId, ownerA);
    assert.equal((await GET(new Request(`https://salapi.app/api/account/${name}?owner=1`))).status, 400);
  }
  assert.deepEqual(asked, [true], "a read after a write skips the server's short copy");
  // No active wallet yet, or a part that could not be read: no answer, so nothing is kept.
  for (const none of [() => null, () => { throw Error("Horizon is down"); }]) {
    card = none;
    const { GET } = appRequire({ stubs: routes.home })<{ GET(request: Request): Promise<Response> }>("@/app/api/account/home/route");
    assert.equal((await GET(new Request("https://salapi.app/api/account/home"))).status, 503);
  }
});

// Next hands an action the open page does not carry to the first route that does. A GET route that imports a "use server" file
// carries all its actions and answers every one with nothing (27 Dec 2026: /api/account/home did, for 69 of them).
test("a GET route reads through lib/server, never through a file of Server Actions", () => {
  const root = new URL("../", import.meta.url), source = (path: string) => readFileSync(new URL(path, root), "utf8");
  // From before the rule; their actions are called on pages that carry them.
  const known = ["app/api/account/causes/route.ts", "app/api/account/receive/route.ts", "app/api/public/campaigns/route.ts", "app/api/vault/partner-assignment/route.ts"];
  const carrying = readdirSync(new URL("app", root), { recursive: true, encoding: "utf8" }).map(path => `app/${path.replaceAll("\\", "/")}`).filter(path => /\/route\.tsx?$/.test(path))
    .filter(path => [...source(path).matchAll(/^import (?!type )[^;]*? from "@\/(app\/[^"]+)"/gm)].some(([, file]) => /^["']use server["']/.test(source(`${file}.ts`))));
  assert.deepEqual(carrying.toSorted(), known);
});

test("Profile's card as a GET is the copy Profile keeps, whole and of one account, or nothing", async () => {
  const user = { id: ownerA, email: " ariq@example.test ", created_at: "2026-06-01T00:00:00Z" }, counts = { ownerId: ownerA, causes: 2, saved: 1 }, profile = { ownerId: ownerA, gifts: [] };
  const get = async (parts: Record<string, unknown> = {}, who: object | null = user, url = "https://salapi.app/api/account/you") => {
    const read: Record<string, unknown> = { handle: "ariq", address: "GA", causes: 2, saved: { ok: true, causeIds: ["v3-1"] }, profile, ...parts };
    const answer = (part: string) => async (...asked: unknown[]) => { if (part !== "profile") assert.ok([ownerA, "GA"].includes(asked[0] as string)); if (read[part] instanceof Error) throw read[part]; return read[part]; };
    const { GET } = appRequire({ stubs: {
      "@/lib/server/youProfile": { signedInUser: async () => who, readYouProfile: answer("profile") },
      "@/lib/server/userWallet": { storedWalletPublicKey: answer("address") }, "@/lib/server/walletUsername": { walletHandle: answer("handle") },
      "@/lib/server/ownedCauseCount": { readOwnedCauseCount: answer("causes") }, "@/lib/server/savedCauses": { readSavedCauses: answer("saved") },
    } })<{ GET(request: Request): Promise<Response> }>("@/app/api/account/you/route");
    const response = await GET(new Request(url));
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    return [response.status, await response.json()];
  };
  assert.deepEqual(await get(), [200, { ok: true, ownerId: ownerA, handle: "ariq", address: "GA", email: "ariq@example.test", joinedAt: user.created_at, counts, profile }]);
  for (const part of [{ handle: Error("RPC") }, { address: null }, { address: Error("down") }, { profile: { ...profile, ownerId: ownerB } }, { profile: null }])
    assert.deepEqual(await get(part), [503, { ok: false, code: "unavailable" }], JSON.stringify(part));
  // A count that could not be read is not known, never a wrong number.
  assert.deepEqual((await get({ causes: null, saved: { ok: false, error: "x" } }))[1].counts, { ownerId: ownerA, causes: null, saved: null });
  assert.deepEqual(await get({}, null), [200, { ok: false, code: "signed_out" }]);
  assert.equal((await get({}, user, "https://salapi.app/api/account/you?owner=1"))[0], 400);
  // The parts Profile looks for before it draws a kept copy.
  assert.match(readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8"),
    /type YouKept = \{ ownerId: string; handle: string \| null; address: string; email: string; counts: YouCounts; joinedAt\?: string; profile\?: YouProfile \| null;/);
});

test("Send, Donate and the shared submission guard read Activity again after a confirmed write", () => {
  const files: Record<string, RegExp> = {
    "../components/screens/SendScreen.tsx": /if \(r\.ok\) \{[\s\S]{0,300}void keepActivityAfterWrite\(r\.hash\);/,
    "../components/screens/CauseV2DonationScreen.tsx": /if \(result\.ok\) \{[^}]*void keepActivityAfterWrite\(result\.hash\);/,
    "../lib/ui/useUnresolvedSubmission.ts": /if \(result\.ok && !result\.pending\) confirmed = result\.hash;[\s\S]*invalidateMoneyReads\(\);[\s\S]{0,120}if \(confirmed\) void keepActivityAfterWrite\(confirmed\);/,
  };
  for (const [path, pattern] of Object.entries(files)) assert.match(readFileSync(new URL(path, import.meta.url), "utf8"), pattern, path);
});

test("a money write in another window or frame reaches this window's mounted screens, and Home reads its card again", async () => {
  // The web version's Quick donate frames /donate/<id>: a page of its own, so Home beside it only hears the storage event.
  const phone = device(), home = phone.tab(), frame = phone.tab();
  const homeCache = home.load(), frameCache = frame.load();
  for (const cache of [homeCache, frameCache]) cache.rememberOwner(ownerA);
  homeCache.writeCached(ownerA, "home-wallet", { ownerId: ownerA, wallet: { balance: "25" } });
  const heard: unknown[] = [];
  let reread: Promise<unknown> | null = null;
  home.window.addEventListener("salapi:private-read-invalidated", event => {
    heard.push((event as { detail: unknown }).detail);
    reread = homeCache.revalidateCached(ownerA, "home-wallet", async () => ({ ownerId: ownerA, wallet: { balance: "23" } }), () => true);
  });
  frameCache.invalidateMoneyReads();
  assert.equal(heard.length, 1, "the other page's drop is heard here once");
  assert.ok((heard[0] as string[]).includes("home-wallet"));
  await reread;
  assert.equal((homeCache.readCached(ownerA, "home-wallet")?.value as { wallet: { balance: string } }).wallet.balance, "23",
    "the read it starts at once is kept");
  // A sign-out elsewhere is not a money drop: it clears this page without telling screens to read the account again.
  heard.length = 0; frameCache.clearPrivateCache();
  assert.equal(heard.length, 0);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /if \(Array\.isArray\(keys\) && keys\.includes\(PRIVATE_KEYS\.homeWallet\)\) void loadWallet\(\);/);
  assert.match(page, /window\.addEventListener\(PRIVATE_CACHE_INVALIDATED, invalidated\);\s*return \(\) => window\.removeEventListener\(PRIVATE_CACHE_INVALIDATED, invalidated\);\s*\}, \[loadWallet\]\);/);
});

// A payment from elsewhere (owner, 16 Dec 2026: @kingponzi69's Donate page stayed at $0.00 after a $39 Send until a
// reload). lib/ui/LiveBalance.tsx follows the wallet on the public ledger and calls refreshMoneyReads.
test("money moved elsewhere reads every balance here again fresh, keeping what is shown until the new answer lands", async () => {
  const phone = device(), browser = phone.tab(), other = phone.tab();
  const cache = browser.load(), otherCache = other.load();
  const heard: string[][] = [], heardElsewhere: unknown[] = [];
  browser.window.addEventListener("salapi:private-read-invalidated", event => heard.push((event as { detail: string[] }).detail));
  other.window.addEventListener("salapi:private-read-invalidated", event => heardElsewhere.push(event));
  for (const page of [cache, otherCache]) page.rememberOwner(ownerA);
  const keys = ["home-wallet", "/api/account/spending", "/api/account/activity", "vault-pool:usdc-v4", "you-overview", "home-handle", "account-photo", "wallet-address"];
  for (const key of keys) cache.writeCached(ownerA, key, { ok: true, ownerId: ownerA, balance: "0" });
  const before = deferred<{ ok: boolean; ownerId: string; balance: string }>();
  const pending = cache.revalidateCached(ownerA, "/api/account/spending", () => before.promise, value => value.ok);
  cache.refreshMoneyReads();
  for (const key of keys) assert.notEqual(cache.readCached(ownerA, key), null, `${key} stays on screen`);
  for (const key of ["home-wallet", "/api/account/spending", "/api/account/activity", "/api/account/receive", "vault-pool:usdc-v4"])
    assert.ok(heard[0].includes(key), `${key} reads again`);
  for (const key of ["you-overview", "home-handle", "account-photo", "wallet-address"]) assert.ok(!heard[0].includes(key), `${key} does not`);
  assert.equal(heardElsewhere.length, 0, "each tab and frame follows the wallet itself");
  // A read that started before the payment answers late (whatever it says): never kept.
  before.resolve({ ok: true, ownerId: ownerA, balance: "read-before" });
  await pending;
  assert.equal((cache.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "0");
  const fresh: boolean[] = [];
  const read = (balance: string) => cache.revalidateCached(ownerA, "/api/account/spending",
    async isFresh => { fresh.push(isFresh); return { ok: true, ownerId: ownerA, balance }; }, value => value.ok);
  await read("390000000");
  await read("390000000");
  assert.deepEqual(fresh, [true, false], "the read after it skips the server's few-second copy, once");
  assert.equal((cache.readCached(ownerA, "/api/account/spending")?.value as { balance: string }).balance, "390000000");
});

// 30 Dec 2026: Home read Activity ahead for 2 s, the live balance's first look overtook it, and the answer was thrown away.
test("Activity's list on its way when the live balance first looks is still shared and kept; a balance, or a list from before a write, is not", async () => {
  const cache = tab().load(), activity = "/api/account/activity";
  cache.rememberOwner(ownerA);
  const start = (key: string) => {
    const reply = deferred<{ ok: boolean; items: string[] }>(), asked: boolean[] = [];
    const ask = () => cache.revalidateCached(ownerA, key, fresh => { asked.push(fresh); return reply.promise; }, value => value.ok);
    return { ask, asked, first: ask(), reply: async (...items: string[]) => { reply.resolve({ ok: true, items }); await flush(); } };
  };
  const items = (key: string) => (cache.readCached(ownerA, key)?.value as { items: string[] } | undefined)?.items;
  const ahead = start(activity), balance = start("/api/account/spending");
  cache.refreshMoneyReads();
  const tap = ahead.ask();
  assert.equal(ahead.asked.length, 1, "the tap waits for the list already on its way");
  await ahead.reply("a"); await balance.reply("old");
  assert.deepEqual([(await tap).items, items(activity)], [["a"], ["a"]]);
  assert.equal(items("/api/account/spending"), undefined, "a balance can be from before the payment");
  // The next look still goes past the server's copy, and once a list is kept an overtaken one never replaces it.
  const next = start(activity);
  assert.deepEqual(next.asked, [true]);
  cache.refreshMoneyReads();
  assert.deepEqual(start(activity).asked, [true]);
  await next.reply("late");
  assert.deepEqual(items(activity), ["a"]);
  // A write drops the list: one that started before it is neither shared nor kept.
  cache.invalidateMoneyReads();
  const before = start(activity);
  cache.invalidateMoneyReads();
  void before.ask();
  assert.equal(before.asked.length, 2);
  cache.invalidateMoneyReads();
  await before.reply("before the write");
  assert.equal(items(activity), undefined);
});

test("a list from days ago stays on screen and gives way to one the live balance overtook, as no list does", async () => {
  const cache = tab().load(), activity = "/api/account/activity", reply = deferred<{ ok: boolean; items: string[] }>();
  const items = () => (cache.readCached(ownerA, activity)?.value as { items: string[] } | undefined)?.items;
  let asked = 0;
  const ask = () => cache.revalidateCached(ownerA, activity, () => { asked += 1; return reply.promise; }, value => value.ok);
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, activity, { ok: true, items: ["days ago"] }, { now: Date.now() - 3 * 24 * HOUR });
  void ask();
  cache.refreshMoneyReads();
  const tap = ask();
  assert.equal(asked, 1, "the tap waits for the list already on its way");
  assert.deepEqual(items(), ["days ago"]);
  reply.resolve({ ok: true, items: ["today"] });
  assert.deepEqual([(await tap).items, items()], [["today"], ["today"]]);
});

// It marks what it shows as seen: on a list from days ago, a payment since then would lose its dot when the read fails.
test("Notifications never takes a list from days ago for an answer, though Activity shows it", async () => {
  const browser = tab(), cache = browser.load(), activity = "/api/account/activity";
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, activity, { ok: true, ownerId: ownerA, balance: "days ago" }, { now: Date.now() - 3 * 24 * HOUR });
  const screen = ownedRead(cache, browser, activity);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  assert.equal(screen.render().status, "loading");
  screen.fetches[0].fail(); await flush();
  assert.equal(screen.render().status, "unavailable");
  assert.notEqual(cache.readCached(ownerA, activity), null, "Activity still has it");
  screen.cleanup();
});

test("Notifications shows a list the live balance overtook at once, then reads the payment it can be missing", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser, "/api/account/activity");
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  cache.refreshMoneyReads(); await flush();
  assert.equal(screen.fetches.length, 1, "one list on its way, not two");
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "old" }); await flush();
  assert.deepEqual([screen.render().status, (screen.render().value as { balance: string }).balance], ["ready", "old"]);
  assert.deepEqual([screen.fetches.length, screen.fetches[1]?.headers["x-salapi-fresh"]], [2, "1"]);
  screen.fetches[1].reply({ ok: true, ownerId: ownerA, balance: "with the payment" }); await flush();
  assert.equal((screen.render().value as { balance: string }).balance, "with the payment");
  assert.equal(screen.fetches.length, 2, "and no more");
  screen.cleanup();
});

test("a mounted balance keeps its figure while a payment from elsewhere is read, then shows the new one", async () => {
  const browser = tab(), cache = browser.load();
  const screen = ownedRead(cache, browser);
  screen.emit("INITIAL_SESSION", ownerA); await flush();
  screen.fetches[0].reply({ ok: true, ownerId: ownerA, balance: "0" }); await flush();
  cache.refreshMoneyReads(); await flush();
  assert.equal(screen.render().status, "ready", "Donate's form is never blanked by a payment arriving");
  assert.equal((screen.render().value as { balance: string }).balance, "0");
  assert.equal(screen.fetches.length, 2);
  assert.equal(screen.fetches[1].headers["x-salapi-fresh"], "1");
  screen.fetches[1].reply({ ok: true, ownerId: ownerA, balance: "390000000" }); await flush();
  assert.equal((screen.render().value as { balance: string }).balance, "390000000");
  screen.cleanup();
});

const wallet = (letter: string) => `G${letter.repeat(55)}`;
/** lib/ui/LiveBalance.tsx in a page of `browser`: the session's account is `session.owner`; the screen settles on `settle()`. */
function liveBalance(cache: Cache, browser: ReturnType<typeof tab>, session: { owner: string | null }, path = "/app") {
  const fetches: { path: string; reply: (value: unknown) => void }[] = [];
  const watches: { address: string; onChange: () => Promise<void>; stopped: boolean }[] = [];
  const timers: { run: () => void; ms: number; done: boolean }[] = [], warmed = { count: 0 };
  let settle = () => {}, auth: (() => void) | null = null, effect: (() => () => void) | undefined;
  const { default: LiveBalance } = appRequire({ globals: {
    window: browser.window,
    document: { visibilityState: "visible", addEventListener: (type: string, listener: () => void) => browser.window.addEventListener(type, listener),
      removeEventListener: (type: string, listener: () => void) => browser.window.removeEventListener(type, listener) },
    setTimeout: (run: () => void, ms: number) => timers.push({ run, ms, done: false }),
    clearTimeout: (id: number) => { if (timers[id - 1]) timers[id - 1].done = true; },
    fetch: (path: string) => new Promise(resolve => { fetches.push({ path, reply: value => resolve({ ok: true, json: async () => value }) }); }),
  }, stubs: {
    react: { useEffect(callback: () => () => void) { effect = callback; } },
    "next/navigation": { usePathname: () => path },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/env": { supabaseConfigured: () => true },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: { onAuthStateChange(callback: () => void) {
      auth = callback; return { data: { subscription: { unsubscribe() { auth = null; } } } };
    } } }) },
    "@/lib/ui/private-cache": cache,
    "@/lib/ui/private-read": { privateCacheOwner: async () => { cache.rememberOwner(session.owner); return session.owner; }, warmActivity: async () => { warmed.count += 1; } },
    "@/lib/ui/screen-settled": { whenScreenSettled: (run: () => void) => { settle = run; return () => { settle = () => {}; }; } },
    "@/lib/ui/watchWalletActivity": { watchWalletActivity(address: string, onChange: () => Promise<void>) {
      const watch = { address, onChange, stopped: false }; watches.push(watch); return () => { watch.stopped = true; };
    } },
  } })<{ default(): null }>("@/components/LiveBalance");
  assert.equal(LiveBalance(), null);
  const cleanup = effect!() ?? (() => {});
  const runTimers = async (ms: number) => { for (const timer of timers) if (!timer.done && timer.ms <= ms) { timer.done = true; timer.run(); } await flush(); };
  return { fetches, watches, warmed, cleanup, runTimers, settle: async () => { settle(); await flush(); },
    focus: async () => { browser.window.dispatchEvent({ type: "focus" }); await flush(); },
    authChanged: async () => { auth?.(); await runTimers(0); } };
}

test("Quick donate's frame follows no wallet while it waits for a cause: the page around it already does", async () => {
  const browser = tab();
  const page = liveBalance(browser.load(), browser, { owner: ownerA }, "/donate/ready");
  await page.settle(); await page.runTimers(60_000);
  assert.equal(page.fetches.length + page.watches.length, 0);
});

test("the live balance follows the signed-in wallet once the screen settles, and a movement reads every balance again", async () => {
  const browser = tab(), cache = browser.load();
  const session = { owner: ownerA as string | null };
  const page = liveBalance(cache, browser, session);
  await flush();
  assert.equal(page.fetches.length, 0, "nothing competes with the screen's own reads");
  await page.settle();
  assert.equal(page.fetches[0].path, "/api/account/wallet");
  page.fetches[0].reply({ ok: true, ownerId: ownerA, address: wallet("A") }); await flush();
  assert.deepEqual(page.watches.map(watch => watch.address), [wallet("A")]);
  const heard: string[][] = [];
  browser.window.addEventListener("salapi:private-read-invalidated", event => heard.push((event as { detail: string[] }).detail));
  await page.watches[0].onChange();
  assert.ok(heard[0].includes("/api/account/spending") && heard[0].includes("home-wallet"));
  assert.equal(page.warmed.count, 1, "an app come back to after an hour reads Activity ahead again");
  // The same session reported again (a token refresh): the stream already open stays.
  await page.authChanged();
  assert.equal(page.watches.length, 1);
  assert.equal(page.watches[0].stopped, false);
  // A sign-out stops following; another account follows its own wallet, never one answered for someone else.
  session.owner = null; await page.authChanged();
  assert.equal(page.watches[0].stopped, true);
  session.owner = ownerB; await page.authChanged();
  page.fetches.at(-1)!.reply({ ok: true, ownerId: ownerA, address: wallet("A") }); await flush();
  assert.equal(page.watches.length, 1, "an answer for another account is not followed");
  await page.authChanged();
  page.fetches.at(-1)!.reply({ ok: true, ownerId: ownerB, address: wallet("B") }); await flush();
  assert.deepEqual(page.watches.map(watch => watch.address), [wallet("A"), wallet("B")]);
  page.cleanup();
  assert.equal(page.watches[1].stopped, true, "leaving the page closes the stream");
});

test("the live balance reuses the address this device kept, and starts even on a screen that never settles", async () => {
  const browser = tab(), cache = browser.load();
  const session = { owner: ownerA as string | null };
  cache.rememberOwner(ownerA);
  cache.writeCached(ownerA, "wallet-address", { ok: true, ownerId: ownerA, address: wallet("A") });
  cache.invalidateMoneyReads();
  assert.notEqual(cache.readCached(ownerA, "wallet-address"), null, "a money write never drops the address");
  const page = liveBalance(cache, browser, session);
  await page.runTimers(9_999);
  assert.equal(page.watches.length, 0);
  await page.runTimers(10_000);
  assert.equal(page.fetches.length, 0, "the kept address needs no read");
  assert.deepEqual(page.watches.map(watch => watch.address), [wallet("A")]);
  page.cleanup();
  // A guest follows nothing and reads nothing.
  const guest = liveBalance(cache, browser, { owner: null });
  await guest.settle();
  assert.equal(guest.fetches.length + guest.watches.length, 0);
  guest.cleanup();
});

test("every page mounts the live balance, its address read is private and creates nothing, and Withdraw hears it", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /<InboxBell \/>\s*<LiveBalance \/>/);
  const route = readFileSync(new URL("../app/api/account/wallet/route.ts", import.meta.url), "utf8");
  assert.match(route, /"Cache-Control": "private, no-store", Vary: "Cookie"/);
  assert.match(route, /return Response\.json\(await readAccountWallet\(\), \{ headers \}\);/);
  const withdraw = readFileSync(new URL("../components/screens/UsdcWithdrawScreen.tsx", import.meta.url), "utf8");
  assert.match(withdraw, /keys\.includes\(PRIVATE_KEYS\.spending\)\) void refresh\(true\);/);
  // Owner, 16 Dec 2026: the figure stays as checking (dimmed, Continue and Withdraw off) and a failed read shows the error
  // card, never the old balance as if it were right.
  assert.match(withdraw, /if \(quiet\) setChecking\(true\); else setLoading\(true\);/);
  assert.doesNotMatch(withdraw, /if \(quiet && !result\.ok\) return;/);
  assert.match(withdraw, /setWallet\(result\);\s*setLoading\(false\);\s*setChecking\(false\);/);
});

test("a wallet the live balance could not read is looked up again when the window comes back, and only then", async () => {
  const browser = tab(), cache = browser.load();
  const page = liveBalance(cache, browser, { owner: ownerA });
  await page.settle();
  page.fetches[0].reply({ ok: false, code: "unavailable" }); await flush();
  assert.equal(page.watches.length, 0);
  await page.focus();
  assert.equal(page.fetches.length, 2, "a focus looks again while nothing is followed");
  page.fetches[1].reply({ ok: true, ownerId: ownerA, address: wallet("A") }); await flush();
  assert.deepEqual(page.watches.map(watch => watch.address), [wallet("A")]);
  await page.focus(); await page.focus();
  assert.equal(page.fetches.length, 2, "once followed, a focus is the stream's business");
  page.cleanup();
  await page.focus();
  assert.equal(page.fetches.length, 2, "a page left behind listens to nothing");
});
