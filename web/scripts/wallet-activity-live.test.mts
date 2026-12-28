import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
const address = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
function watcher(noStream = false, cursor?: string | null) {
  const doc = { visibilityState: "visible", addEventListener: add, removeEventListener: remove };
  const nav = { onLine: true };
  const listeners = new Map<string, Set<() => void>>();
  const timers = new Map<number, { callback(): void; ms: number; interval: boolean }>();
  const streams: Stream[] = []; let id = 0, reads = 0, activeReads = 0, maxActive = 0, finish: (() => void) | null = null;
  function add(event: string, fn: () => void) { const set = listeners.get(event) ?? new Set(); set.add(fn); listeners.set(event, set); }
  function remove(event: string, fn: () => void) { listeners.get(event)?.delete(fn); }
  class Stream { onmessage: (() => void) | null = null; onopen: ((event?: { data?: string }) => void) | null = null; onerror: (() => void) | null = null; closed = false; url: string;
    named = new Map<string, () => void>();
    constructor(url: string) { this.url = url; streams.push(this); } close() { this.closed = true; }
    addEventListener(type: string, listener: () => void) { this.named.set(type, listener); } }
  const clock = { now: 1_000_000 };
  const { watchWalletActivity } = appRequire({ globals: { document: doc, navigator: nav, Date: { now: () => clock.now },
    window: { addEventListener: add, removeEventListener: remove }, EventSource: noStream ? undefined : Stream,
    setTimeout(callback: () => void, ms: number) { timers.set(++id, { callback, ms, interval: false }); return id; },
    setInterval(callback: () => void, ms: number) { timers.set(++id, { callback, ms, interval: true }); return id; },
    clearTimeout(key: number) { timers.delete(key); }, clearInterval(key: number) { timers.delete(key); },
  } })<typeof import("../lib/ui/watchWalletActivity.ts")>("@/lib/ui/watchWalletActivity");
  async function flush(ms = 200) {
    for (const [key, timer] of [...timers]) if (timer.ms === ms) { if (!timer.interval) timers.delete(key); timer.callback(); }
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  const stop = watchWalletActivity(address, () => { reads++; activeReads++; maxActive = Math.max(maxActive, activeReads);
    return new Promise<void>(resolve => { finish = () => { activeReads--; resolve(); }; }); },
    cursor === undefined ? undefined : { cursor: () => cursor });
  return { doc, nav, streams, timers, listeners, flush, stop, clock, get reads() { return reads; }, get maxActive() { return maxActive; },
    emit(event: string) { for (const fn of listeners.get(event) ?? []) fn(); },
    async finish() { finish?.(); for (let i = 0; i < 8; i++) await Promise.resolve(); },
  };
}
test("ledger events coalesce, use one fixed public stream, and queue one read behind an active refresh", async () => {
  const h = watcher(); assert.equal(h.streams.length, 1);
  assert.equal(h.streams[0].url, `https://horizon-testnet.stellar.org/accounts/${address}/payments?cursor=now&order=asc&include_failed=false`);
  h.streams[0].onopen?.(); h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 1);
  h.streams[0].onmessage?.(); h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 1);
  await h.finish(); await h.flush(); assert.equal(h.reads, 2); assert.equal(h.maxActive, 1); h.stop();
});
test("fallback checks every fifteen seconds even without EventSource support", async () => {
  const h = watcher(true); await h.flush(); assert.equal(h.reads, 0, "the caller's own read is fresh"); assert.equal(h.streams.length, 0);
  await h.flush(15_000); await h.flush(); assert.equal(h.reads, 1); await h.finish();
  await h.flush(15_000); await h.flush(); assert.equal(h.reads, 2); h.stop(); assert.equal(h.timers.size, 0);
});
test("hidden/offline pages stop network work, foreground and reconnect immediately resynchronize", async () => {
  const h = watcher(); await h.flush(); assert.equal(h.reads, 0);
  h.doc.visibilityState = "hidden"; h.emit("visibilitychange"); assert.equal(h.streams[0].closed, true); assert.equal(h.timers.size, 0);
  h.emit("focus"); await h.flush(15_000); assert.equal(h.reads, 0);
  // Back: one read, when the new stream opens (it closes the gap since the last read too). The focus that comes with
  // the return, and a check meanwhile, read nothing more.
  h.doc.visibilityState = "visible"; h.emit("visibilitychange"); h.emit("focus"); await h.flush(); assert.equal(h.reads, 0);
  await h.flush(15_000); await h.flush(); assert.equal(h.reads, 0);
  h.streams[1].onopen?.(); await h.flush(); assert.equal(h.reads, 1); await h.finish();
  h.emit("focus"); await h.flush(); assert.equal(h.reads, 1, "the stream is alive");
  h.nav.onLine = false; h.emit("offline"); assert.equal(h.streams[1].closed, true); assert.equal(h.timers.size, 0);
  h.nav.onLine = true; h.emit("online"); await h.flush(); assert.equal(h.reads, 1);
  h.streams[2].onopen?.(); await h.flush(); assert.equal(h.reads, 2); h.stop();
});
test("back on a page whose stream will not open: one read when it fails, a stream left opening reads after 5 s", async () => {
  const h = watcher(); await h.flush();
  h.doc.visibilityState = "hidden"; h.emit("visibilitychange");
  h.doc.visibilityState = "visible"; h.emit("visibilitychange"); await h.flush(); assert.equal(h.reads, 0);
  h.streams[1].onerror?.(); await h.flush(); assert.equal(h.reads, 1); await h.finish();
  h.streams[1].onerror?.(); await h.flush(); assert.equal(h.reads, 1, "one read per stream, then the bounded checks");
  h.clock.now += 6_000; h.emit("focus"); await h.flush(); assert.equal(h.reads, 2, "down, past the opening window");
  await h.finish();
  // A stream that neither opens nor fails: the window ends and focus reads again.
  h.doc.visibilityState = "hidden"; h.emit("visibilitychange");
  h.doc.visibilityState = "visible"; h.emit("visibilitychange"); h.emit("focus"); await h.flush(); assert.equal(h.reads, 2);
  h.clock.now += 6_000; h.emit("focus"); await h.flush(); assert.equal(h.reads, 3); h.stop();
});
test("without EventSource, a return to the page reads at once", async () => {
  const h = watcher(true); await h.flush();
  h.doc.visibilityState = "hidden"; h.emit("visibilitychange");
  h.doc.visibilityState = "visible"; h.emit("visibilitychange"); await h.flush(); assert.equal(h.reads, 1); h.stop();
});
test("disposal removes every listener and late completion/event cannot restart old-owner work", async () => {
  const h = watcher(); h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 1);
  h.streams[0].onmessage?.(); h.stop(); await h.finish(); await h.flush();
  assert.equal(h.reads, 1); assert.equal(h.timers.size, 0); assert.equal([...h.listeners.values()].reduce((n, set) => n + set.size, 0), 0);
  h.streams[0].onmessage?.(); h.emit("focus"); await h.flush(); assert.equal(h.reads, 1);
});
test("started right after a read, the watch reads nothing until the ledger moves (no refetch loop on a cold load)", async () => {
  const h = watcher(false, "123456789012"); await h.flush();
  assert.equal(h.streams[0].url, `https://horizon-testnet.stellar.org/accounts/${address}/payments?cursor=123456789012&order=asc&include_failed=false`);
  // The stream starts at the read's newest movement, so opening it closes no gap and needs no read.
  h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 0);
  // While the stream is open the periodic check stays quiet: a cold load is one read, not one every fifteen seconds.
  await h.flush(15_000); await h.flush(); await h.flush(15_000); await h.flush(); assert.equal(h.reads, 0);
  // A movement reads once.
  h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 1); await h.finish();
  // A dropped stream falls back to the periodic check, and its reconnect resynchronizes.
  h.streams[0].onerror?.(); await h.flush(15_000); await h.flush(); assert.equal(h.reads, 2); await h.finish();
  h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 3); await h.finish();
  await h.flush(15_000); await h.flush(); assert.equal(h.reads, 3); h.stop();
});
test("a wallet with no movement yet streams from now and reads once when the stream opens, to close the gap", async () => {
  for (const cursor of [null, "not-a-cursor"]) {
    const h = watcher(false, cursor); await h.flush(); assert.equal(h.reads, 0);
    assert.match(h.streams[0].url, /cursor=now&/);
    h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 1); await h.finish();
    await h.flush(15_000); await h.flush(); assert.equal(h.reads, 1); h.stop();
  }
});
test("private history GET omits wallet hints, cookies stay same-origin and reads are cancellable/no-store", async () => {
  const requests: { url: string; options: RequestInit }[] = [];
  const { readWalletActivity } = appRequire({ globals: {
    fetch: async (url: string, options: RequestInit) => { requests.push({ url, options }); return { ok: true, json: async () => ({ ok: true, ownerId: "verified-owner", items: [] }) }; },
  } })<typeof import("../lib/ui/wallet-activity-read.ts")>("@/lib/ui/wallet-activity-read");
  const controller = new AbortController(); await readWalletActivity(null, controller.signal); await readWalletActivity("123", controller.signal);
  assert.deepEqual(requests.map(r => r.url), ["/api/account/activity", "/api/account/activity?cursor=123"]);
  for (const { options } of requests) { assert.equal(options.cache, "no-store"); assert.equal(options.credentials, "same-origin"); assert.equal(options.redirect, "error"); assert.equal(options.signal, controller.signal); assert.equal(options.method, undefined); }
});
// Owner report, 28 Dec 2026: a limit of 30 rows here showed "could not be loaded" to someone who tips often.
test("a page is 30 transactions, never 30 rows: a longer answer is shown, and one of the wrong shape is reported", async () => {
  const reported: string[] = [];
  let answer: unknown;
  const { readWalletActivity } = appRequire({ globals: {
    fetch: async () => ({ ok: true, json: async () => answer }), reportError: (error: Error) => reported.push(error.message),
  } })<typeof import("../lib/ui/wallet-activity-read.ts")>("@/lib/ui/wallet-activity-read");
  answer = { ok: true, ownerId: "verified-owner", items: Array.from({ length: 48 }, (_, id) => ({ id })) };
  const page = await readWalletActivity(null, new AbortController().signal);
  assert.equal(page.ok && page.items.length, 48); assert.deepEqual(reported, []);
  answer = { ok: true, items: [] };
  await assert.rejects(readWalletActivity(null, new AbortController().signal), /Invalid activity response/);
  assert.deepEqual(reported, ["Invalid activity response"], "it reaches the error log, not only Try again");
});
test("history API accepts only one bounded cursor and delegates ownership to verified server auth", async () => {
  const calls: unknown[] = [];
  const { dynamic, GET } = appRequire({ stubs: {
    "@/lib/server/walletActivity": { currentWalletActivity: async (cursor: unknown) => { calls.push(cursor); return { ok: true, ownerId: "verified-owner", items: [] }; } },
  } })<{ dynamic: string; GET(request: Request): Promise<Response> }>("@/app/api/account/activity/route");
  assert.equal(dynamic, "force-dynamic");
  for (const suffix of ["?wallet=other", "?ownerId=other", "?cursor=1&cursor=2", "?cursor=now", "?cursor=", "?cursor=18446744073709551616"]) {
    const r = await GET(new Request(`https://salapi.app/api/account/activity${suffix}`)); assert.equal(r.status, 400); assert.equal(calls.length, 0);
  }
  for (const suffix of ["", "?cursor=123"]) {
    const r = await GET(new Request(`https://salapi.app/api/account/activity${suffix}`)); assert.equal(r.status, 200);
    assert.equal(r.headers.get("Cache-Control"), "private, no-store"); assert.equal(r.headers.get("Vary"), "Cookie");
  }
  assert.deepEqual(calls, [null, "123"]);
});

// Measured 16 Dec 2026 on horizon-testnet: every stream sends `event: open` / "hello" first, then after about 55 s
// `retry: 10` and `event: close` / "byebye", and the browser reconnects. Each reopen read every balance on screen:
// a read a minute for every open tab (lib/ui/LiveBalance.tsx follows the wallet on every page).
test("Horizon's hello and its routine close each minute read nothing; a real drop still reads", async () => {
  const h = watcher(false, null); await h.flush();
  h.streams[0].onopen?.(); h.streams[0].onopen?.({ data: '"hello"' }); await h.flush();
  assert.equal(h.reads, 1, "the first open closes the gap once; the hello is not a reconnect"); await h.finish();
  for (let minute = 0; minute < 3; minute++) {
    h.clock.now += 55_000;
    h.streams[0].named.get("close")?.(); h.streams[0].onerror?.();
    h.clock.now += 10;
    h.streams[0].onopen?.(); h.streams[0].onopen?.({ data: '"hello"' }); await h.flush();
  }
  assert.equal(h.reads, 1, "three routine reconnects, no read");
  // A movement still reads at once.
  h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 2); await h.finish();
  // A reopen long after the close (the network dropped too) reads, as does one with no close before it.
  h.streams[0].named.get("close")?.(); h.streams[0].onerror?.(); h.clock.now += 6_000;
  h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 3); await h.finish();
  h.streams[0].onerror?.(); h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 4); await h.finish();
  h.stop();
});

test("a focus while the stream is alive reads nothing; after the stream has gone quiet (a computer that slept) it reads", async () => {
  const h = watcher(false, "123456789012"); await h.flush();
  h.streams[0].onopen?.(); await h.flush(); assert.equal(h.reads, 0);
  h.clock.now += 30_000; h.emit("focus"); await h.flush(); assert.equal(h.reads, 0, "nothing to catch up on");
  h.clock.now += 40_001; h.emit("focus"); await h.flush(); assert.equal(h.reads, 1, "silent past Horizon's minute"); await h.finish();
  h.streams[0].onmessage?.(); await h.flush(); assert.equal(h.reads, 2); await h.finish();
  h.clock.now += 1_000; h.emit("focus"); await h.flush(); assert.equal(h.reads, 2);
  // With the stream down, a focus reads at once.
  h.streams[0].onerror?.(); h.emit("focus"); await h.flush(); assert.equal(h.reads, 3); h.stop();
});
test("a stream that stays down reads on the first two checks, then every two minutes, never every 15 s", async () => {
  const h = watcher(true); await h.flush();
  for (let check = 1; check <= 16; check++) { await h.flush(15_000); await h.flush(); await h.finish(); }
  assert.equal(h.reads, 4, "15 s, 30 s, 2 min and 4 min");
  h.stop();
});
