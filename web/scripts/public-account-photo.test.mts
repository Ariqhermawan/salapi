import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import * as photo from "../lib/account-photo.ts";
import * as image from "../lib/server/accountPhotoImage.ts";
import * as shared from "../lib/public-account-photo.ts";
import type * as Server from "../lib/server/publicAccountPhoto.ts";

// The real server module and routes run with every read replaced (public.wallets, Auth, Storage, Google, registry):
// these prove the projection rules, not a live Supabase. No consent setting exists any more (owner decision,
// 4 Dec 2026): an account's photo shows wherever that person appears; "Remove photo" means initials.

const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const serverCode = compile("../lib/server/publicAccountPhoto.ts");
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const walletN = (n: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();
const googleUrl = "https://lh3.googleusercontent.com/a/organizer=s96-c";
const customPath = (n: number) => `${uid(n)}/${uid(100 + n)}.jpg`;
type User = { id: string; is_anonymous?: boolean; email: string; identities: unknown[]; user_metadata: Record<string, unknown> };
const user = (n: number, metadata: Record<string, unknown> = {}, google = true): User => ({
  id: uid(n), is_anonymous: false, email: `owner${n}@private.invalid`,
  identities: google ? [{ provider: "google", identity_data: { avatar_url: googleUrl } }] : [], user_metadata: metadata,
});

async function jpeg(width = 640, height = 480) {
  return sharp({ create: { width, height, channels: 3, background: "#2563eb" } }).jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: "private-exif-marker" } } }).toBuffer();
}

type Fixture = {
  rows?: unknown[]; ownersFail?: boolean; users?: Record<string, User | null | Error>;
  stored?: Record<string, Uint8Array | Error>; google?: Uint8Array | Error; registry?: Record<string, string | null>;
  preview?: boolean; adminConfigured?: boolean;
};
function harness(fixture: Fixture = {}) {
  const calls = { owners: [] as string[][], users: [] as string[], stored: [] as string[], google: [] as string[], registry: [] as string[] };
  const api = {} as typeof Server;
  runInNewContext(serverCode, {
    exports: api, Buffer, URL, AbortSignal, setTimeout, clearTimeout, Date,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "node:crypto") return { createHash };
      if (name === "@stellar/stellar-sdk") return { StrKey };
      if (name === "@/lib/account-photo") return photo;
      if (name === "@/lib/local-preview") return { isLocalPreview: fixture.preview ?? false };
      if (name === "@/lib/public-account-photo") return shared;
      if (name === "@/lib/server/accountPhotoImage") return image;
      if (name === "@/lib/server/stellar") return { CONTRACTS: { usernameRegistry: "registry" }, sc: {}, readContract: () => { throw new Error("Use the injected reads"); } };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => { throw new Error("Use the injected reads"); } };
      if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => fixture.adminConfigured ?? true };
      throw new Error(`Unexpected public photo dependency ${name}`);
    },
  });
  const reads: Server.PublicAccountPhotoReads = {
    async owners(wallets) {
      calls.owners.push([...wallets]);
      if (fixture.ownersFail) throw new Error("wallets table down");
      return fixture.rows ?? wallets.map((wallet, index) => ({ public_key: wallet, user_id: uid(index + 1) }));
    },
    async user(id) {
      calls.users.push(id);
      const value = fixture.users?.[id];
      if (value instanceof Error) throw value;
      return value === undefined ? null : value;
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
    async walletOf(handle) { calls.registry.push(handle); return fixture.registry?.[handle] ?? null; },
  };
  return { api, reads, calls };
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
  assert.deepEqual(shared.parsePublicAccountPhotoWallets(`${walletN(1)},${walletN(2)}`), [walletN(1), walletN(2)]);
  for (const value of [null, "", `${walletN(1)},${walletN(1)}`, "rina_p", Array.from({ length: 25 }, (_, n) => walletN(n + 1)).join(",")])
    assert.equal(shared.parsePublicAccountPhotoWallets(value), null, String(value));
  const parsed = shared.parsePublicAccountPhotos({ ok: true, photos: { [walletN(1)]: shared.publicAccountPhotoPath(walletN(1), "BBBBBBBBBBBBBBBB"),
    [walletN(2)]: "https://evil.example/x.jpg", [walletN(3)]: shared.publicAccountPhotoPath(walletN(3), "CCCCCCCCCCCCCCCC") } }, [walletN(1), walletN(2)]);
  assert.deepEqual([...parsed.keys()], [walletN(1)], "unasked wallets and foreign URLs are dropped");
});

test("custom photo, else Google photo; no account, removed photo, anonymous or mismatched user means no photo", async () => {
  const wallets = [1, 2, 3, 4, 5, 6, 7].map(walletN);
  const { api, reads } = harness({ users: {
    [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }),
    [uid(2)]: user(2),
    [uid(3)]: user(3, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(3), [photo.ACCOUNT_AVATAR_HIDDEN_KEY]: true }),
    [uid(4)]: { ...user(4), is_anonymous: true },
    [uid(5)]: { ...user(5), id: uid(9) },
    [uid(6)]: user(6, {}, false),
    // Old photo-sharing opt-outs are not read any more.
    [uid(7)]: user(7, { salapi_receipt_photo_consent: false, salapi_transfer_preview_photo_consent: false }),
  } });
  const { complete, photos } = await api.readPublicAccountPhotos(wallets, reads);
  assert.equal(complete, true);
  assert.deepEqual([...photos.keys()].sort(), [walletN(1), walletN(2), walletN(7)].sort());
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

test("by @username: only the named donors' wallets are read, and the URL names the @username, not the wallet", async () => {
  const { api, reads } = harness({ users: { [uid(1)]: user(1), [uid(2)]: user(2, {}, false) } });
  const photos = await api.readPublicAccountPhotosByHandle(new Map([["jamal_r", walletN(1)], ["rina_p", walletN(2)]]), reads);
  assert.deepEqual([...photos.keys()], ["jamal_r"]);
  assert.match(photos.get("jamal_r")!, /^\/api\/public\/account-photo\/jamal_r\?v=[A-Za-z0-9_-]{16}$/);
  assert.equal(JSON.stringify([...photos]).includes(walletN(1)), false);
});

test("the served image is a re-encoded 256 px JPEG without metadata; Storage failure falls back to Google; none is none", async () => {
  const stored = await jpeg();
  const custom = harness({ users: { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }) }, stored: { [customPath(1)]: stored } });
  const served = await custom.api.readPublicAccountPhotoImage(walletN(1), custom.reads);
  assert.equal(served.status, "ok"); if (served.status !== "ok") return;
  const meta = await sharp(served.bytes).metadata();
  assert.equal(meta.format, "jpeg"); assert.equal(meta.width, 256); assert.equal(meta.height, 256); assert.equal(meta.exif, undefined);
  assert.equal(served.bytes.includes(Buffer.from("private-exif-marker")), false);
  assert.deepEqual(custom.calls.google, []);

  const fallback = harness({ users: { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_METADATA_KEY]: customPath(1) }) },
    stored: { [customPath(1)]: new Error("object gone") }, google: await jpeg(96, 96) });
  const google = await fallback.api.readPublicAccountPhotoImage(walletN(1), fallback.reads);
  assert.equal(google.status, "ok"); assert.deepEqual(fallback.calls.google, [googleUrl]);

  const removed = harness({ users: { [uid(1)]: user(1, { [photo.ACCOUNT_AVATAR_HIDDEN_KEY]: true }) }, google: await jpeg(96, 96) });
  assert.deepEqual(plain(await removed.api.readPublicAccountPhotoImage(walletN(1), removed.reads)), { status: "none" });
  assert.deepEqual(removed.calls.google, []);

  const svg = harness({ users: { [uid(1)]: user(1, {}, true) }, google: new TextEncoder().encode("<svg onload=alert(1)>") });
  assert.deepEqual(plain(await svg.api.readPublicAccountPhotoImage(walletN(1), svg.reads)), { status: "unavailable" });

  const down = harness({ ownersFail: true });
  assert.deepEqual(plain(await down.api.readPublicAccountPhotoImage(walletN(1), down.reads)), { status: "unavailable" });
});

test("an @username key resolves through the registry's two-way check; an unknown name is none", async () => {
  const { api, reads, calls } = harness({ users: { [uid(1)]: user(1) }, google: await jpeg(96, 96), registry: { jamal_r: walletN(1) } });
  assert.equal((await api.readPublicAccountPhotoImage("jamal_r", reads)).status, "ok");
  assert.deepEqual(plain(await api.readPublicAccountPhotoImage("nobody_here", reads)), { status: "none" });
  assert.deepEqual(plain(await api.readPublicAccountPhotoImage("../../etc", reads)), { status: "none" });
  assert.deepEqual(calls.registry, ["jamal_r", "nobody_here"]);
  const source = readFileSync(new URL("../lib/server/publicAccountPhoto.ts", import.meta.url), "utf8");
  assert.match(source, /"resolve", \[sc\.str\(handle\)\]/); assert.match(source, /"username_of", \[sc\.addr\(wallet\)\]\) === handle/);
  assert.doesNotMatch(source, /createSignedUrl|listUsers|updateUser|consent/i);
});

function route(path: string, server: Partial<typeof Server>) {
  const exports = {} as { GET: (request: Request, context?: { params: Promise<{ key: string }> }) => Promise<Response> };
  runInNewContext(compile(path), { exports, Response, URL, Uint8Array, String, Object, require(name: string) {
    if (name === "@/lib/public-account-photo") return shared;
    if (name === "@/lib/server/publicAccountPhoto") return server;
    throw new Error(`Unexpected route dependency ${name}`);
  } });
  return exports.GET;
}

test("the batch route answers 1–24 wallets with public URLs only, edge-cached 10 s, and 503 when incomplete", async () => {
  const url = shared.publicAccountPhotoPath(walletN(1), "AAAAAAAAAAAAAAAA");
  let complete = true;
  const GET = route("../app/api/public/account-photos/route.ts", {
    readPublicAccountPhotos: (async (wallets: readonly string[]) => ({ complete, photos: new Map(wallets.includes(walletN(1)) ? [[walletN(1), url]] : []) })) as typeof Server.readPublicAccountPhotos,
  });
  const ok = await GET(new Request(`https://salapi.test/api/public/account-photos?wallets=${walletN(1)},${walletN(2)}`));
  assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { ok: true, photos: { [walletN(1)]: url } });
  assert.equal(ok.headers.get("Cache-Control"), "no-store"); assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  for (const query of ["", "?wallets=", `?wallets=${walletN(1)}&x=1`, "?wallets=rina_p", `?wallets=${walletN(1)}&wallets=${walletN(2)}`])
    assert.equal((await GET(new Request(`https://salapi.test/api/public/account-photos${query}`))).status, 400, query);
  complete = false;
  const down = await GET(new Request(`https://salapi.test/api/public/account-photos?wallets=${walletN(1)}`));
  assert.equal(down.status, 503); assert.equal(down.headers.get("Vercel-CDN-Cache-Control"), null);
});

test("the image route serves JPEG bytes same-origin with brief caches, 404 for none or a bad key, 503 when unknown", async () => {
  let answer: Server.PublicAccountPhotoImage = { status: "ok", bytes: await jpeg(32, 32) };
  const keys: string[] = [];
  const GET = route("../app/api/public/account-photo/[key]/route.ts", {
    readPublicAccountPhotoImage: (async (key: string) => { keys.push(key); return answer; }) as typeof Server.readPublicAccountPhotoImage,
  });
  const call = (key: string, query = "?v=AAAAAAAAAAAAAAAA") => GET(new Request(`https://salapi.test/api/public/account-photo/${key}${query}`), { params: Promise.resolve({ key }) });
  const ok = await call(walletN(1));
  assert.equal(ok.status, 200); assert.equal(ok.headers.get("Content-Type"), "image/jpeg");
  assert.equal(ok.headers.get("Cache-Control"), "public, max-age=60"); assert.equal(ok.headers.get("Vercel-CDN-Cache-Control"), "max-age=10, stale-while-revalidate=20");
  assert.equal(ok.headers.get("Cross-Origin-Resource-Policy"), "same-origin"); assert.equal(ok.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).format, "jpeg");
  answer = { status: "none" };
  assert.equal((await call("rina_p")).status, 404);
  answer = { status: "unavailable" };
  const unknown = await call(walletN(1)); assert.equal(unknown.status, 503); assert.equal(unknown.headers.get("Vercel-CDN-Cache-Control"), null);
  for (const [key, query] of [["../etc", ""], ["Rina", ""], [walletN(1), "?x=1"], [walletN(1), "?v=a&v=b"]] as const) assert.equal((await call(key, query)).status, 404);
  assert.deepEqual(keys, [walletN(1), "rina_p", walletN(1)], "bad keys never reach the lookup");
});
