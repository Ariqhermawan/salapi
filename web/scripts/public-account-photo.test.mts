import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { Keypair } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import { nextCache } from "./next-cache.ts";
import * as photo from "../lib/account-photo.ts";
import * as version from "../lib/server/accountPhotoVersion.ts";
import * as shared from "../lib/public-account-photo.ts";
import type * as Server from "../lib/server/publicAccountPhoto.ts";

// The real server module and routes run with every read replaced (public.wallets, Auth, Storage, Google, registry):
// these prove the projection rules, not a live Supabase. No consent or hide setting exists (owner decision,
// 4 Dec 2026): an account's photo always shows wherever that person appears. A photo URL is served only for the
// account's current `v`, so a wallet alone never yields a face.

const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const walletN = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();
const googleUrl = "https://lh3.googleusercontent.com/a/organizer=s96-c";
const customPath = (n: number) => `${uid(n)}/${uid(100 + n)}.jpg`;
const vGoogle = version.accountPhotoVersion({ kind: "google", url: googleUrl });
const vCustom = (path: string) => version.accountPhotoVersion({ kind: "custom", path, google: googleUrl });
type User = { id: string; is_anonymous?: boolean; email: string; identities: unknown[]; user_metadata: Record<string, unknown> };
const user = (n: number, metadata: Record<string, unknown> = {}, google = true): User => ({
  id: uid(n), is_anonymous: false, email: `owner${n}@private.invalid`,
  identities: google ? [{ provider: "google", identity_data: { avatar_url: googleUrl } }] : [], user_metadata: metadata,
});

async function jpeg(width = 640, height = 480, background = "#2563eb") {
  return sharp({ create: { width, height, channels: 3, background } }).jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: "private-exif-marker" } } }).toBuffer();
}

type Fixture = {
  rows?: unknown[]; ownersFail?: boolean; users?: Record<string, User | null | Error>;
  stored?: Record<string, Uint8Array | Error>; google?: Uint8Array | Error; registry?: Record<string, string | null>;
  walletOf?: (handle: string) => Promise<string | null>; named?: string[] | Error;
  preview?: boolean; adminConfigured?: boolean; instantTimers?: boolean;
  /** What every server shares (Next's data cache); without it each read is the server's own. */
  kept?: Map<string, unknown>;
};
function harness(fixture: Fixture = {}) {
  const calls = { owners: [] as string[][], users: [] as string[], stored: [] as string[], google: [] as string[], registry: [] as string[], named: [] as string[][] };
  const clock = { now: 1_800_000_000_000 };
  const load = appRequire({
    globals: {
      setTimeout: fixture.instantTimers ? (callback: () => void) => setTimeout(callback, 0) : setTimeout,
      Date: class extends Date { static now() { return clock.now; } },
    },
    stubs: {
      "next/cache": nextCache(fixture.kept),
      "@/lib/local-preview": { isLocalPreview: fixture.preview ?? false },
      "@/lib/server/walletActivityIdentity": { readRegistryHandles: () => { throw new Error("Use the injected reads"); } },
      "@/lib/server/stellar": { CONTRACTS: { usernameRegistry: "registry" }, sc: {}, readContract: () => { throw new Error("Use the injected reads"); } },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => { throw new Error("Use the injected reads"); } },
      "@/lib/supabase/env": { supabaseAdminConfigured: () => fixture.adminConfigured ?? true },
    },
  });
  const api = load<typeof Server>("@/lib/server/publicAccountPhoto");
  const { dropSharedAccountPhoto: drop } = load<typeof import("../lib/server/sharedAccountPhoto.ts")>("@/lib/server/sharedAccountPhoto");
  const reads: Server.PublicAccountPhotoReads = {
    async owners(wallets) {
      calls.owners.push([...wallets]);
      if (fixture.ownersFail) throw new Error("wallets table down");
      return fixture.rows ?? wallets.map(wallet => ({ public_key: wallet, user_id: uid([...Array(40).keys()].find(n => walletN(n) === wallet) ?? 99) }));
    },
    async user(id) {
      calls.users.push(id);
      const value = fixture.users?.[id];
      if (value instanceof Error) throw value;
      return value === undefined ? null : structuredClone(value);
    },
    async stored(path) {
      calls.stored.push(path);
      const value = fixture.stored?.[path];
      if (!value || value instanceof Error) throw value ?? new Error("missing object");
      return value;
    },
    async google(url) {
      calls.google.push(url);
      if (!fixture.google || fixture.google instanceof Error) throw fixture.google ?? new Error("no google");
      return fixture.google;
    },
    async walletOf(handle) { calls.registry.push(handle); return fixture.walletOf ? fixture.walletOf(handle) : fixture.registry?.[handle] ?? null; },
    async named(wallets) {
      calls.named.push([...wallets]);
      if (fixture.named instanceof Error) throw fixture.named;
      return new Set(fixture.named ?? wallets);
    },
  };
  return { api, reads, calls, clock, fixture, drop };
}

test("the shared rules accept only wallets, registered usernames and the exact public URL shape", () => {
  const wallet = walletN(1);
  assert.equal(shared.publicAccountPhotoKey(wallet), true); assert.equal(shared.publicAccountPhotoKey("rina_p"), true);
  for (const key of ["", "Rina", "ab", "a".repeat(33), "../x", wallet.toLowerCase(), `${wallet}x`, "rina-p"]) assert.equal(shared.publicAccountPhotoKey(key), false, key);
  const url = shared.publicAccountPhotoPath(wallet, "AAAAAAAAAAAAAAAA");
  assert.equal(url, `/api/public/account-photo/${wallet}?v=AAAAAAAAAAAAAAAA`);
  assert.equal(shared.publicAccountPhotoUrl(url, wallet), url);
  for (const value of [url.replace(wallet, walletN(2)), `${url}&x=1`, `https://evil.example${url}`, "/api/public/account-photo/rina_p?v=short", 7, null])
    assert.equal(shared.publicAccountPhotoUrl(value, wallet), null, String(value));
  assert.throws(() => shared.publicAccountPhotoPath("../etc", "AAAAAAAAAAAAAAAA"));
  assert.equal(shared.publicAccountPhotoVersion("Ab-_0123456789xY"), true);
  for (const value of ["", "short", "A".repeat(17), "AAAAAAAAAAAAAAA=", "AAAAAAAAAAAAAAA/", 16, null]) assert.equal(shared.publicAccountPhotoVersion(value), false, String(value));
  assert.deepEqual(shared.parsePublicAccountPhotoWallets(`${walletN(1)},${walletN(2)}`), [walletN(1), walletN(2)]);
  for (const value of [null, "", `${walletN(1)},${walletN(1)}`, "rina_p", Array.from({ length: 25 }, (_, n) => walletN(n + 1)).join(",")])
    assert.equal(shared.parsePublicAccountPhotoWallets(value), null, String(value));
  const parsed = shared.parsePublicAccountPhotos({ ok: true, photos: { [walletN(1)]: shared.publicAccountPhotoPath(walletN(1), "BBBBBBBBBBBBBBBB"),
    [walletN(2)]: "https://evil.example/x.jpg", [walletN(3)]: shared.publicAccountPhotoPath(walletN(3), "CCCCCCCCCCCCCCCC") } }, [walletN(1), walletN(2)]);
  assert.deepEqual([...parsed.keys()], [walletN(1)], "unasked wallets and foreign URLs are dropped");
});

test("custom photo, else Google photo; no account, anonymous or mismatched user means no photo; nothing hides a photo", async () => {
  const wallets = [1, 2, 3, 4, 5, 6, 7].map(walletN);
  const { api, reads } = harness({ users: {
    [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }),
    [uid(2)]: user(2),
    // A leftover "hidden" flag from an earlier build is ignored: the photo always shows.
    [uid(3)]: user(3, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(3), salapi_avatar_hidden: true }),
    [uid(4)]: { ...user(4), is_anonymous: true },
    [uid(5)]: { ...user(5), id: uid(9) },
    [uid(6)]: user(6, {}, false),
    // Old photo-sharing opt-outs are not read any more.
    [uid(7)]: user(7, { salapi_receipt_photo_consent: false, salapi_transfer_preview_photo_consent: false }),
  } });
  const { complete, photos } = await api.readPublicAccountPhotos(wallets, reads);
  assert.equal(complete, true);
  assert.deepEqual([...photos.keys()].sort(), [walletN(1), walletN(2), walletN(3), walletN(7)].sort());
  assert.equal(photos.get(walletN(1)), shared.publicAccountPhotoPath(walletN(1), vCustom(customPath(1))));
  assert.equal(photos.get(walletN(2)), shared.publicAccountPhotoPath(walletN(2), vGoogle));
  for (const [wallet, url] of photos) assert.equal(shared.publicAccountPhotoUrl(url, wallet), url);
  const json = JSON.stringify([...photos]);
  for (const secret of [uid(1), customPath(1), "owner1@private.invalid", googleUrl, "lh3.googleusercontent", "sign"]) assert.equal(json.includes(secret), false, secret);
  assert.notEqual(photos.get(walletN(1))!.split("v=")[1], photos.get(walletN(2))!.split("v=")[1], "the version follows the photo");
});

test("a wallet saved by two accounts belongs to neither, and an unknown wallet never reaches Auth", async () => {
  const { api, reads, calls } = harness({
    rows: [{ public_key: walletN(1), user_id: uid(1) }, { public_key: walletN(1), user_id: uid(2) }, { public_key: walletN(9), user_id: uid(3) }],
    users: { [uid(1)]: user(1), [uid(2)]: user(2), [uid(3)]: user(3) },
  });
  const { photos } = await api.readPublicAccountPhotos([walletN(1), walletN(2)], reads);
  assert.equal(photos.size, 0); assert.deepEqual(calls.users, []);
});

test("a failed wallet table read is incomplete (503, never cached as none); a failed Auth read is asked again", async () => {
  const down = harness({ ownersFail: true });
  assert.deepEqual((await down.api.readPublicAccountPhotos([walletN(1)], down.reads)).complete, false);

  const flaky = harness({ users: { [uid(1)]: new Error("Auth down") } });
  const first = await flaky.api.readPublicAccountPhotos([walletN(1)], flaky.reads);
  assert.equal(first.complete, true); assert.equal(first.photos.size, 0);
  await flaky.api.readPublicAccountPhotos([walletN(1)], flaky.reads);
  assert.equal(flaky.calls.users.length, 2, "an unknown answer is not remembered");

  const steady = harness({ users: { [uid(1)]: user(1) } });
  await steady.api.readPublicAccountPhotos([walletN(1)], steady.reads);
  await steady.api.readPublicAccountPhotos([walletN(1)], steady.reads);
  assert.equal(steady.calls.owners.length, 1); assert.equal(steady.calls.users.length, 1, "a known answer is kept briefly");

  const preview = harness({ preview: true });
  assert.deepEqual((await preview.api.readPublicAccountPhotos([walletN(1)], preview.reads)).photos.size, 0);
  assert.deepEqual(preview.calls.owners, []);
});

test("servers share one Auth read per account, and keep only the photo's v: no id, path, Google URL, email or name", async () => {
  const kept = new Map<string, unknown>();
  const users = { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1), full_name: "Rina Private" }), [uid(2)]: user(2), [uid(3)]: user(3, {}, false) };
  const wallets = [1, 2, 3].map(walletN);
  const first = harness({ kept, users }), second = harness({ kept, users });
  const shown = await first.api.readPublicAccountPhotos(wallets, first.reads);
  assert.deepEqual(first.calls.users.sort(), [uid(1), uid(2), uid(3)]);
  assert.deepEqual([...kept.values()].sort(), [vCustom(customPath(1)), vGoogle, null].sort());
  assert.match(JSON.stringify([...kept]), /^[\w\-[\]",:\\]+$/, "digests only");
  for (const secret of [uid(1), uid(101), "private.invalid", "google", "Rina", walletN(1)]) assert.equal(JSON.stringify([...kept]).includes(secret), false, secret);
  assert.deepEqual([...(await second.api.readPublicAccountPhotos(wallets, second.reads)).photos], [...shown.photos]);
  assert.deepEqual(second.calls.users, [], "another server asks Auth nothing");
  // And past its own 10 s, the first one neither.
  first.clock.now += 11_000;
  await first.api.readPublicAccountPhotos(wallets, first.reads);
  assert.equal(first.calls.users.length, 3);
});

test("an anonymous account never gets a face, from the shared answer either", async () => {
  const kept = new Map<string, unknown>();
  const users = { [uid(1)]: { ...user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }), is_anonymous: true }, [uid(2)]: { ...user(2), is_anonymous: undefined } };
  for (const server of [harness({ kept, users, google: await jpeg() }), harness({ kept, users, google: await jpeg() })]) {
    assert.equal((await server.api.readPublicAccountPhotos([walletN(1), walletN(2)], server.reads)).photos.size, 0);
    // Nor to someone who works out the address of the photo it would have.
    for (const [wallet, v] of [[walletN(1), vCustom(customPath(1))], [walletN(2), vGoogle]])
      assert.deepEqual(plain(await server.api.readPublicAccountPhotoImage(wallet, v, server.reads)), { status: "none" });
    assert.deepEqual([...server.calls.stored, ...server.calls.google], []);
  }
  assert.deepEqual([...kept.values()], [null, null], "kept as having no photo, without saying why");
});

test("an account Auth could not answer for is never kept as having no photo", async () => {
  const kept = new Map<string, unknown>();
  for (const answer of [new Error("Auth down"), { ...user(1), id: uid(9) }]) {
    const down = harness({ kept, users: { [uid(1)]: answer } });
    assert.equal((await down.api.readPublicAccountPhotos([walletN(1)], down.reads)).photos.size, 0);
    assert.equal(kept.size, 0);
  }
  const up = harness({ kept, users: { [uid(1)]: user(1) } });
  assert.equal((await up.api.readPublicAccountPhotos([walletN(1)], up.reads)).photos.size, 1, "the next server asks again");
});

test("a changed photo is named by every server once its shared answer is dropped, and its new v is served even if it is not", async () => {
  const kept = new Map<string, unknown>();
  const account = user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }), other = user(2);
  const next = `${uid(1)}/${uid(102)}.jpg`, named = (v: string) => shared.publicAccountPhotoPath(walletN(1), v);
  const fixture = { kept, users: { [uid(1)]: account, [uid(2)]: other }, stored: { [customPath(1)]: await jpeg(), [next]: await jpeg(300, 300, "#16a34a") } };
  const a = harness(fixture), b = harness(fixture);
  for (const server of [a, b]) assert.equal((await server.api.readPublicAccountPhotos([walletN(1), walletN(2)], server.reads)).photos.get(walletN(1)), named(vCustom(customPath(1))));
  const keyOne = [...kept].find(([, value]) => value === vCustom(customPath(1)))![0];
  account.user_metadata[photo.ACCOUNT_AVATAR_METADATA_KEY] = next;
  a.drop(uid(1));
  assert.equal(kept.size, 1, "only this account's answer");
  // Another server read it a moment too early, or the drop was lost: the shared answer still says the old photo. The check of
  // a new v asks Auth, at once, and never that answer, which it puts right for everyone.
  kept.set(keyOne, vCustom(customPath(1)));
  assert.equal((await b.api.readPublicAccountPhotoImage(walletN(1), vCustom(next), b.reads)).status, "ok");
  assert.deepEqual(b.calls.users, [uid(1)]);
  assert.deepEqual(plain(await b.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), b.reads)), { status: "none" }, "the old one is gone");

  assert.equal(kept.has(keyOne), false);
  for (const server of [a, b]) {
    server.clock.now += 11_000;
    assert.equal((await server.api.readPublicAccountPhotos([walletN(1), walletN(2)], server.reads)).photos.get(walletN(1)), named(vCustom(next)));
  }
  assert.deepEqual(b.calls.users, [uid(1)], "one of them asked Auth for both");
});

test("a photo taken away is not served from the copy made before, and the shared answer that still named it is put right", async () => {
  const kept = new Map<string, unknown>(), v = vCustom(customPath(1));
  const account = user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }, false);
  const h = harness({ kept, users: { [uid(1)]: account }, stored: { [customPath(1)]: await jpeg() } });
  assert.equal((await h.api.readPublicAccountPhotos([walletN(1)], h.reads)).photos.size, 1);
  for (let hour = 0; hour < 2; hour++) { assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), v, h.reads)).status, "ok"); h.clock.now += 11_000; }
  assert.equal(h.calls.stored.length, 1, "one download, one encode");
  // An address someone made up says nothing about the shared answer.
  assert.deepEqual(plain(await h.api.readPublicAccountPhotoImage(walletN(1), "A".repeat(16), h.reads)), { status: "none" });
  assert.deepEqual([...kept.values()], [v]);

  // Taken away where nothing drops the answer (scripts/set-organizer-avatar.mts).
  delete account.user_metadata[photo.ACCOUNT_AVATAR_METADATA_KEY];
  h.clock.now += 11_000;
  assert.deepEqual(plain(await h.api.readPublicAccountPhotoImage(walletN(1), v, h.reads)), { status: "none" });
  assert.equal(kept.size, 0, "every server asks again");
  h.clock.now += 11_000;
  assert.equal((await h.api.readPublicAccountPhotos([walletN(1)], h.reads)).photos.size, 0);
});

test("an image's own look at the account is shared with the lists: they ask Auth nothing after it", async () => {
  const kept = new Map<string, unknown>(), fixture = { kept, users: { [uid(1)]: user(1) }, google: await jpeg(96, 96) };
  const h = harness(fixture), list = harness(fixture);
  assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), vGoogle, h.reads)).status, "ok");
  assert.equal(h.calls.users.length, 1);
  assert.equal((await list.api.readPublicAccountPhotos([walletN(1)], list.reads)).photos.size, 1);
  assert.deepEqual(list.calls.users, []);
});

test("by @username: only the named donors' wallets are read, and the URL names the @username, not the wallet", async () => {
  const { api, reads } = harness({ users: { [uid(1)]: user(1), [uid(2)]: user(2, {}, false) } });
  const photos = await api.readPublicAccountPhotosByHandle(new Map([["jamal_r", walletN(1)], ["rina_p", walletN(2)]]), reads);
  assert.deepEqual([...photos.keys()], ["jamal_r"]);
  assert.match(photos.get("jamal_r")!, /^\/api\/public\/account-photo\/jamal_r\?v=[A-Za-z0-9_-]{16}$/);
  assert.equal(JSON.stringify([...photos]).includes(walletN(1)), false);
});

test("the served image is a re-encoded 256 px JPEG without metadata, and only for the account's current v", async () => {
  const stored = await jpeg();
  const custom = harness({ users: { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }) }, stored: { [customPath(1)]: stored } });
  const served = await custom.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), custom.reads);
  assert.equal(served.status, "ok"); if (served.status !== "ok") return;
  assert.equal(served.fallback, false);
  const meta = await sharp(served.bytes).metadata();
  assert.equal(meta.format, "jpeg"); assert.equal(meta.width, 256); assert.equal(meta.height, 256); assert.equal(meta.exif, undefined);
  assert.equal(served.bytes.includes(Buffer.from("private-exif-marker")), false);
  assert.deepEqual(custom.calls.google, []);

  // Any other v (an old photo, the Google photo's, a made-up one) is none, and never downloads anything.
  for (const v of [vGoogle, "AAAAAAAAAAAAAAAA", vCustom(customPath(2))])
    assert.deepEqual(plain(await custom.api.readPublicAccountPhotoImage(walletN(1), v, custom.reads)), { status: "none" }, v);
  assert.deepEqual(custom.calls.stored, [customPath(1)], "the encoded copy is kept: the photo was downloaded once");
  // A v of the wrong shape never reaches a read.
  const reads = custom.calls.owners.length + custom.calls.users.length;
  for (const v of ["", "short", "A".repeat(17), "../../../etc/pas"])
    assert.deepEqual(plain(await custom.api.readPublicAccountPhotoImage(walletN(1), v, custom.reads)), { status: "none" }, v);
  assert.equal(custom.calls.owners.length + custom.calls.users.length, reads);

  const removed = harness({ users: { [uid(1)]: user(1, {}, false) }, google: await jpeg(96, 96) });
  assert.deepEqual(plain(await removed.api.readPublicAccountPhotoImage(walletN(1), vGoogle, removed.reads)), { status: "none" });
  assert.deepEqual(removed.calls.google, []);

  const svg = harness({ users: { [uid(1)]: user(1, {}, true) }, google: new TextEncoder().encode("<svg onload=alert(1)>") });
  assert.deepEqual(plain(await svg.api.readPublicAccountPhotoImage(walletN(1), vGoogle, svg.reads)), { status: "unavailable" });

  const down = harness({ ownersFail: true });
  assert.deepEqual(plain(await down.api.readPublicAccountPhotoImage(walletN(1), vGoogle, down.reads)), { status: "unavailable" });
});

test("a cold burst for one photo costs one download and one encode; a cache-busting v costs no download", async () => {
  const h = harness({ users: { [uid(1)]: user(1) }, google: await jpeg(96, 96) });
  const burst = await Promise.all(Array.from({ length: 10 }, () => h.api.readPublicAccountPhotoImage(walletN(1), vGoogle, h.reads)));
  assert.ok(burst.every(result => result.status === "ok"));
  assert.equal(h.calls.google.length, 1); assert.equal(h.calls.owners.length, 1); assert.equal(h.calls.users.length, 1);
  for (let n = 0; n < 50; n++) await h.api.readPublicAccountPhotoImage(walletN(1), `v${String(n).padStart(15, "0")}`, h.reads);
  assert.equal(h.calls.google.length, 1, "made-up versions never download or encode");
  assert.ok(h.calls.users.length <= 2, "a wrong v looks past the cache at most once per 2 s");
});

test("a photo changed moments ago on another instance shows under its new v; the recheck is bounded", async () => {
  const account = user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) });
  const h = harness({ users: { [uid(1)]: account }, stored: { [customPath(1)]: await jpeg(), [customPath(2)]: await jpeg(300, 300, "#16a34a") } });
  assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), h.reads)).status, "ok");
  // The owner uploads a new photo; another instance hands out its v.
  account.user_metadata[photo.ACCOUNT_AVATAR_METADATA_KEY] = `${uid(1)}/${uid(102)}.jpg`;
  h.fixture.stored![`${uid(1)}/${uid(102)}.jpg`] = await jpeg(300, 300, "#16a34a");
  const next = vCustom(`${uid(1)}/${uid(102)}.jpg`);
  h.clock.now += 1_000;
  assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), next, h.reads)).status, "none", "within 2 s the cached answer stands");
  h.clock.now += 1_500;
  assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), next, h.reads)).status, "ok", "after 2 s a new v is checked once more");
  assert.equal(h.calls.users.length, 2);
  assert.equal((await h.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), h.reads)).status, "none", "the old v is gone");
});

test("a deleted custom file is never answered with the Google photo from a cached source; a Storage outage falls back", async () => {
  // Replaced photo: this instance still caches the old source, and the old file is deleted.
  const account = user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) });
  const replaced = harness({ users: { [uid(1)]: account }, google: await jpeg(96, 96) });
  assert.equal((await replaced.api.readPublicAccountPhotos([walletN(1)], replaced.reads)).photos.size, 1);
  account.user_metadata[photo.ACCOUNT_AVATAR_METADATA_KEY] = `${uid(1)}/${uid(102)}.jpg`;
  replaced.clock.now += 3_000;
  assert.deepEqual(plain(await replaced.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), replaced.reads)), { status: "none" });
  assert.deepEqual(replaced.calls.google, []);

  // Removed (no Google photo): initials, never an old file.
  const bare = user(2, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(2) }, false);
  const removed = harness({ users: { [uid(2)]: bare } });
  await removed.api.readPublicAccountPhotos([walletN(2)], removed.reads);
  delete bare.user_metadata[photo.ACCOUNT_AVATAR_METADATA_KEY];
  removed.clock.now += 3_000;
  assert.deepEqual(plain(await removed.api.readPublicAccountPhotoImage(walletN(2), vCustom(customPath(2)), removed.reads)), { status: "none" });

  // Same photo, Storage down: the Google photo stands in, marked so no shared cache keeps it.
  const outage = harness({ users: { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }) },
    stored: { [customPath(1)]: new Error("storage down") }, google: await jpeg(96, 96) });
  const fallback = await outage.api.readPublicAccountPhotoImage(walletN(1), vCustom(customPath(1)), outage.reads);
  assert.equal(fallback.status, "ok"); assert.equal(fallback.status === "ok" && fallback.fallback, true);
  assert.deepEqual(outage.calls.google, [googleUrl]);
});

test("an @username key resolves through the registry's two-way check, within the deadline; an unknown name is none", async () => {
  const { api, reads, calls, clock } = harness({ users: { [uid(1)]: user(1) }, google: await jpeg(96, 96), registry: { jamal_r: walletN(1) } });
  assert.equal((await api.readPublicAccountPhotoImage("jamal_r", vGoogle, reads)).status, "ok");
  clock.now += 30_000;
  assert.equal((await api.readPublicAccountPhotoImage("jamal_r", vGoogle, reads)).status, "ok", "@username → wallet is kept a minute");
  assert.deepEqual(plain(await api.readPublicAccountPhotoImage("nobody_here", vGoogle, reads)), { status: "none" });
  assert.deepEqual(plain(await api.readPublicAccountPhotoImage("../../etc", vGoogle, reads)), { status: "none" });
  assert.deepEqual(calls.registry, ["jamal_r", "nobody_here"]);
  // A hanging registry answers "unavailable" at the deadline instead of holding the request.
  const slow = harness({ instantTimers: true, walletOf: () => new Promise<string | null>(() => {}) });
  assert.deepEqual(plain(await slow.api.readPublicAccountPhotoImage("jamal_r", vGoogle, slow.reads)), { status: "unavailable" });
  const source = readFileSync(new URL("../lib/server/publicAccountPhoto.ts", import.meta.url), "utf8");
  assert.match(source, /"resolve", \[sc\.str\(handle\)\]/); assert.match(source, /"username_of", \[sc\.addr\(wallet\)\]\) === handle/);
  assert.match(source, /beforeDeadline\(reads\.walletOf\(key\)/);
  assert.doesNotMatch(source, /createSignedUrl|listUsers|updateUser|consent|salapi_avatar_hidden/i);
});

test("the batch lookup answers only wallets the username registry names: a wallet alone never yields a face", async () => {
  const named = harness({ users: { [uid(1)]: user(1), [uid(2)]: user(2) }, named: [walletN(1)] });
  const result = await named.api.readNamedAccountPhotos([walletN(1), walletN(2)], named.reads);
  assert.equal(result.complete, true);
  assert.deepEqual([...result.photos.keys()], [walletN(1)], "an Anonymous donor's username-less wallet gets nothing");
  assert.deepEqual(named.calls.users, [uid(1)], "an unnamed wallet's account is never even read");
  await named.api.readNamedAccountPhotos([walletN(1), walletN(2)], named.reads);
  assert.equal(named.calls.named.length, 1, "the registry answer is kept briefly");

  const down = harness({ users: { [uid(1)]: user(1) }, named: new Error("registry down") });
  assert.deepEqual(plain({ ...(await down.api.readNamedAccountPhotos([walletN(1)], down.reads)), photos: null }), { complete: false, photos: null });
  assert.deepEqual(down.calls.owners, []);
});

const route = (path: string, server: Partial<typeof Server>) => appRequire({ stubs: { "@/lib/server/publicAccountPhoto": server } })<{
  GET: (request: Request, context?: { params: Promise<{ key: string }> }) => Promise<Response> }>(path).GET;

test("the batch route answers 1–24 named wallets with public URLs only, edge-cached 10 s, and 503 when incomplete", async () => {
  const url = shared.publicAccountPhotoPath(walletN(1), "AAAAAAAAAAAAAAAA");
  let complete = true;
  const GET = route("../app/api/public/account-photos/route.ts", {
    readNamedAccountPhotos: (async (wallets: readonly string[]) => ({ complete, photos: new Map(wallets.includes(walletN(1)) ? [[walletN(1), url]] : []) })) as typeof Server.readNamedAccountPhotos,
  });
  const ok = await GET(new Request(`https://salapi.test/api/public/account-photos?wallets=${walletN(1)},${walletN(2)}`));
  assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { ok: true, photos: { [walletN(1)]: url } });
  assert.equal(ok.headers.get("Cache-Control"), "no-store"); assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=300");
  for (const query of ["", "?wallets=", `?wallets=${walletN(1)}&x=1`, "?wallets=rina_p", `?wallets=${walletN(1)}&wallets=${walletN(2)}`])
    assert.equal((await GET(new Request(`https://salapi.test/api/public/account-photos${query}`))).status, 400, query);
  complete = false;
  const down = await GET(new Request(`https://salapi.test/api/public/account-photos?wallets=${walletN(1)}`));
  assert.equal(down.status, 503); assert.equal(down.headers.get("Vercel-CDN-Cache-Control"), null);
});

test("the image route serves a version's bytes as immutable, a stand-in briefly and privately, 404 for none or any other query", async () => {
  let answer: Server.PublicAccountPhotoImage = { status: "ok", bytes: await jpeg(32, 32), fallback: false };
  const asked: string[][] = [];
  const GET = route("../app/api/public/account-photo/[key]/route.ts", {
    readPublicAccountPhotoImage: (async (key: string, v: string) => { asked.push([key, v]); return answer; }) as typeof Server.readPublicAccountPhotoImage,
  });
  const call = (key: string, query = "?v=AAAAAAAAAAAAAAAA") => GET(new Request(`https://salapi.test/api/public/account-photo/${key}${query}`), { params: Promise.resolve({ key }) });
  const ok = await call(walletN(1));
  assert.equal(ok.status, 200); assert.equal(ok.headers.get("Content-Type"), "image/jpeg");
  assert.equal(ok.headers.get("Cache-Control"), "public, max-age=86400, immutable"); assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=3600");
  assert.equal(ok.headers.get("Cross-Origin-Resource-Policy"), "same-origin"); assert.equal(ok.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).format, "jpeg");
  // A circle of 48 px or less asks for the 128 px copy, under the same rules; a larger one and any other photo do not.
  answer = { status: "ok", bytes: await jpeg(256, 256), fallback: false };
  const small = shared.accountPhotoSrc(shared.publicAccountPhotoPath(walletN(1), "AAAAAAAAAAAAAAAA"), 40);
  const thumb = await call(walletN(1), small.slice(small.indexOf("?")));
  assert.equal(thumb.status, 200); assert.equal(thumb.headers.get("Cache-Control"), "public, max-age=86400, immutable");
  const thumbBytes = Buffer.from(await thumb.arrayBuffer());
  assert.equal((await sharp(thumbBytes).metadata()).width, 128); assert.equal(thumb.headers.get("Content-Length"), String(thumbBytes.length));
  for (const [url, size] of [[small, 40], ["/api/public/account-photo/rina_p?v=AAAAAAAAAAAAAAAA", 64], ["https://lh3.googleusercontent.com/a/x", 40], ["blob:https://salapi.app/1", 40]] as const)
    assert.equal(shared.accountPhotoSrc(url, size), url);
  answer = { status: "ok", bytes: await jpeg(32, 32), fallback: true };
  const standIn = await call(walletN(1));
  assert.equal(standIn.headers.get("Cache-Control"), "private, max-age=60"); assert.equal(standIn.headers.get("Vercel-CDN-Cache-Control"), null);
  answer = { status: "none" };
  const none = await call("rina_p");
  assert.equal(none.status, 404); assert.equal(none.headers.get("Cache-Control"), "no-store"); assert.equal(none.headers.get("Vercel-CDN-Cache-Control"), null);
  answer = { status: "unavailable" };
  const unknown = await call(walletN(1)); assert.equal(unknown.status, 503); assert.equal(unknown.headers.get("Vercel-CDN-Cache-Control"), null);
  // Exactly `?v=<16 characters>`, one spelling only: anything else is refused before any lookup.
  for (const [key, query] of [["../etc", "?v=AAAAAAAAAAAAAAAA"], ["Rina", "?v=AAAAAAAAAAAAAAAA"], [walletN(1), ""], [walletN(1), "?x=1"],
    [walletN(1), "?v=a&v=b"], [walletN(1), "?v=short"], [walletN(1), "?%76=AAAAAAAAAAAAAAAA"], [walletN(1), "?v=AAAAAAAAAAAAAAA%41"],
    [walletN(1), "?v=AAAAAAAAAAAAAAAA&x=1"], [walletN(1), "?v=AAAAAAAAAAAAAAAA&s=64"], [walletN(1), "?s=128&v=AAAAAAAAAAAAAAAA"], [walletN(1), "?v=AAAAAAAAAAAAAAAA&v=AAAAAAAAAAAAAAAA"]] as const)
    assert.equal((await call(key, query)).status, 404, `${key}${query}`);
  assert.deepEqual(asked, [[walletN(1), "AAAAAAAAAAAAAAAA"], [walletN(1), "AAAAAAAAAAAAAAAA"], [walletN(1), "AAAAAAAAAAAAAAAA"], ["rina_p", "AAAAAAAAAAAAAAAA"], [walletN(1), "AAAAAAAAAAAAAAAA"]],
    "bad keys and queries never reach the lookup");
});
