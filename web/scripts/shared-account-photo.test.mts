import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { appRequire } from "./app-require.ts";
import type * as Shared from "../lib/server/sharedAccountPhoto.ts";

// Next's own unstable_cache and revalidateTag over its own in-memory store, not the stand-in of next-cache.ts: when an answer
// written after a drop survives it is Next's rule, not ours.
const next = createRequire(import.meta.url);
next("next/dist/server/node-environment-baseline");
const nextCache = next("next/cache") as Record<string, unknown>;
const { IncrementalCache } = next("next/dist/server/lib/incremental-cache") as { IncrementalCache: new (options: object) => object };
const { workAsyncStorage } = next("next/dist/server/app-render/work-async-storage.external") as { workAsyncStorage: { run(store: object, call: () => void): void } };
const { executeRevalidates } = next("next/dist/server/revalidation-utils") as { executeRevalidates(store: object): Promise<unknown> };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
/** An account whose photo is Google's, at an address of its own. */
const account = (n: number, photo: string) => ({ id: id(n), is_anonymous: false, user_metadata: {},
  identities: [{ provider: "google", identity_data: { avatar_url: `https://lh3.googleusercontent.com/a/${photo}=s96-c` } }] });
const load = (stubs: Record<string, unknown> = {}, globals: Record<string, unknown> = {}) =>
  appRequire({ stubs: { "next/cache": nextCache, ...stubs }, globals })<typeof Shared>("@/lib/server/sharedAccountPhoto");

test("a read that began before a photo changed and ended after the drop is answered but never kept", async () => {
  const cache = new IncrementalCache({ dev: false, requestHeaders: {}, maxMemoryCacheSize: 1_000_000, flushToDisk: false, minimalMode: false,
    fs: {}, serverDistDir: "/nowhere", previewProps: { previewModeId: "none" }, prerenderManifest: {} });
  (globalThis as Record<string, unknown>).__incrementalCache = cache;
  const { sharedAccountPhotoVersion, dropSharedAccountPhoto } = load();
  // One read ends 1.5 s after it began, past the second the drop still covers; the other within it.
  await Promise.all([[1, 1_500], [2, 600]].map(async ([n, ms]) => {
    let shown = "old", reads = 0;
    const read = async () => { reads++; const answer = account(n, shown); await wait(reads === 1 ? ms : 0); return answer; };
    const first = sharedAccountPhotoVersion(id(n), read);
    await wait(100);
    shown = "new";
    const store = { route: "/you/photo", incrementalCache: cache };
    workAsyncStorage.run(store, () => dropSharedAccountPhoto(id(n)));
    await executeRevalidates(store);
    const old = await first;
    assert.ok(old, "whoever asked has an answer");
    await wait(1_100);
    const now = await sharedAccountPhotoVersion(id(n), read);
    assert.notEqual(now, old, `a read of ${ms} ms put the old photo back`);
    assert.equal(await sharedAccountPhotoVersion(id(n), read), now);
    assert.equal(reads, 2, "and the quick read after it is kept");
  }));
});

test("a read that hangs ends by itself, so a refresh nobody waits for ends too", async () => {
  const { sharedAccountPhotoVersion } = load({}, { setTimeout: (call: () => void) => setTimeout(call, 0) });
  await assert.rejects(Promise.race([sharedAccountPhotoVersion(id(3), () => new Promise(() => {})), wait(200)]).then(answer => answer ?? "still waiting"), /too long/);
});

test("only Auth's own user_not_found means there is no account; any other 404 is an outage", async () => {
  const reading = (error: object) => load({ "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ auth: { admin: {
    getUserById: async () => ({ data: { user: null }, error }) } } }) } }).readAuthAccount(id(4));
  assert.equal(await reading({ status: 404, code: "user_not_found" }), null);
  await assert.rejects(reading({ status: 404, code: undefined, message: "no Route matched" }), /unavailable/);
});
