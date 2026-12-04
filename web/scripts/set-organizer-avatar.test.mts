import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { Keypair } from "@stellar/stellar-sdk";
import { ACCOUNT_AVATAR_BUCKET, ACCOUNT_AVATAR_HIDDEN_KEY, ACCOUNT_AVATAR_METADATA_KEY } from "../lib/account-photo.ts";
import { USERNAME_REGISTRY, parseAvatarArgs, runSetOrganizerAvatar, type AvatarAdmin, type AvatarDeps } from "./set-organizer-avatar.mts";

// The admin script's rules with every network boundary replaced (registry, public.wallets, Auth, Storage).
const ownerId = "00000000-0000-4000-8000-0000000000aa";
const newUuid = "00000000-0000-4000-8000-0000000000bb";
const oldPath = `${ownerId}/00000000-0000-4000-8000-0000000000cc.jpg`;
const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
const SECRET_EMAIL = "organizer@private.invalid";
const SIGNED = "https://project.supabase.co/storage/v1/object/sign/account-avatars/x?token=secret-token";

type Fixture = {
  registry?: Record<string, unknown>; back?: unknown; rows?: unknown[]; user?: Record<string, unknown> | null;
  uploadFails?: boolean; signFails?: boolean; updateApplies?: boolean; updateError?: boolean; mutateOtherKey?: boolean;
};
function harness(fixture: Fixture = {}, withAdmin = true) {
  const calls: string[] = [];
  const logs: string[] = [];
  let metadata: Record<string, unknown> = { username: "primelendrow", salapi_receipt_photo_consent: false, theme: { mode: "light" },
    [ACCOUNT_AVATAR_METADATA_KEY]: oldPath, [ACCOUNT_AVATAR_HIDDEN_KEY]: true, ...(fixture.user ?? {}) };
  const userRecord = () => fixture.user === null ? null
    : { id: ownerId, email: SECRET_EMAIL, is_anonymous: false, ...(fixture.user ?? {}), user_metadata: structuredClone(metadata) };
  const updates: Record<string, unknown>[] = [];
  const uploads: { path: string; body: Buffer }[] = [];
  const admin: AvatarAdmin = {
    from(table) {
      calls.push(`from:${table}`);
      return { select: () => ({ eq: (_column, value) => ({ limit: async () => ({ data: fixture.rows ?? [{ user_id: ownerId, public_key: value }], error: null }) }) }) };
    },
    auth: { admin: {
      async getUserById(id) { calls.push(`getUser:${id}`); return { data: { user: userRecord() as never }, error: null }; },
      async updateUserById(id, attributes) {
        calls.push(`update:${id}`); updates.push(structuredClone(attributes.user_metadata));
        if (fixture.updateApplies !== false) {
          const next = { ...attributes.user_metadata };
          for (const [key, value] of Object.entries(next)) if (value === null) delete next[key];
          metadata = fixture.mutateOtherKey ? { ...next, theme: { mode: "dark" } } : next;
        }
        return fixture.updateError ? { data: { user: null }, error: { message: "Auth refused" } } : { data: { user: userRecord() as never }, error: null };
      },
    } },
    storage: { from(bucket) {
      assert.equal(bucket, ACCOUNT_AVATAR_BUCKET);
      return {
        async upload(path, body, options) {
          calls.push(`upload:${path}`); uploads.push({ path, body }); assert.deepEqual(options, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
          return fixture.uploadFails ? { data: null, error: { message: "Bucket not found" } } : { data: { path }, error: null };
        },
        async createSignedUrl(path) { calls.push(`sign:${path}`); return fixture.signFails ? { data: null, error: {} } : { data: { signedUrl: SIGNED }, error: null }; },
        async remove(paths) { calls.push(`remove:${paths.join(",")}`); return { data: [], error: null }; },
      };
    } },
  };
  const deps: AvatarDeps = {
    async resolveUsername(name) { calls.push(`resolve:${name}`); return fixture.registry ? fixture.registry[name] ?? null : wallet; },
    async usernameOf(address) { calls.push(`username_of:${address}`); return fixture.back === undefined ? "primelendrow" : fixture.back; },
    admin: withAdmin ? admin : null,
    readPhoto: () => photo,
    uuid: () => newUuid,
    log: line => logs.push(line),
  };
  return { deps, calls, logs, updates, uploads, metadata: () => metadata };
}

let photo: Buffer;
test.before(async () => {
  photo = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#f97316" } }).jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: "exif-marker" } } }).toBuffer();
});

const run = (h: ReturnType<typeof harness>, execute: boolean) => runSetOrganizerAvatar({ username: "primelendrow", photo: "./avatar.jpg", execute }, h.deps);

test("arguments: dry run unless --execute, @ and case are normalized, anything else is refused", () => {
  assert.deepEqual(parseAvatarArgs(["--username", "@PrimeLendrow", "--photo", "a.jpg"]), { username: "primelendrow", photo: "a.jpg", execute: false });
  assert.equal(parseAvatarArgs(["--execute", "--username", "carlovaldez", "--photo", "b.jpg"]).execute, true);
  for (const argv of [[], ["--username", "ab", "--photo", "a.jpg"], ["--username", "ok_name"], ["--username", "ok_name", "--photo"],
    ["--username", "ok_name", "--photo", "a.jpg", "--force"], ["--username", "bad-name", "--photo", "a.jpg"]])
    assert.throws(() => parseAvatarArgs(argv), undefined, argv.join(" "));
});

test("the registry contract is the app's own", () => {
  const stellar = readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8");
  assert.equal(/usernameRegistry: "(C[A-Z2-7]{55})"/.exec(stellar)?.[1], USERNAME_REGISTRY);
});

test("a dry run resolves registry → wallet → account and processes the photo, but writes nothing", async () => {
  const h = harness();
  assert.deepEqual(await run(h, false), { ok: true, executed: false });
  assert.deepEqual(h.calls, ["resolve:primelendrow", `username_of:${wallet}`, "from:wallets", `getUser:${ownerId}`]);
  assert.deepEqual(h.updates, []); assert.deepEqual(h.uploads, []);
  const out = h.logs.join("\n");
  assert.match(out, /DRY RUN/); assert.match(out, /JPEG 512×512/); assert.match(out, new RegExp(`would upload account-avatars/${ownerId}/${newUuid}\\.jpg`));
  assert.match(out, /nothing was written/i); assert.doesNotMatch(out, /private\.invalid|token|secret/i);

  const bare = harness({}, false);
  assert.deepEqual(await run(bare, false), { ok: true, executed: false });
  assert.deepEqual(bare.calls, ["resolve:primelendrow", `username_of:${wallet}`]);
  await assert.rejects(run(harness({}, false), true), /needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY/);
});

test("execute: the app's pipeline, a private owner path, a merge that keeps every other key, then the old file goes", async () => {
  const h = harness();
  const result = await run(h, true);
  const path = `${ownerId}/${newUuid}.jpg`;
  assert.deepEqual(result, { ok: true, executed: true, path });
  assert.deepEqual(h.calls, ["resolve:primelendrow", `username_of:${wallet}`, "from:wallets", `getUser:${ownerId}`,
    `upload:${path}`, `sign:${path}`, `getUser:${ownerId}`, `update:${ownerId}`, `getUser:${ownerId}`, `remove:${oldPath}`]);
  const stored = await sharp(h.uploads[0].body).metadata();
  assert.equal(stored.format, "jpeg"); assert.equal(stored.width, 512); assert.equal(stored.height, 512); assert.equal(stored.exif, undefined);
  assert.ok(h.uploads[0].body.length <= 512 * 1024); assert.equal(h.uploads[0].body.includes(Buffer.from("exif-marker")), false);
  assert.deepEqual(h.updates, [{ username: "primelendrow", salapi_receipt_photo_consent: false, theme: { mode: "light" },
    [ACCOUNT_AVATAR_METADATA_KEY]: path, [ACCOUNT_AVATAR_HIDDEN_KEY]: null }]);
  assert.deepEqual(h.metadata(), { username: "primelendrow", salapi_receipt_photo_consent: false, theme: { mode: "light" }, [ACCOUNT_AVATAR_METADATA_KEY]: path });
  const out = h.logs.join("\n");
  assert.doesNotMatch(out, /private\.invalid|token|secret-token|sign\/account-avatars/);
  assert.match(out, /deleted the previous photo/);
});

test("execute never deletes the previous photo unless a fresh read confirms the change", async () => {
  const notApplied = harness({ updateApplies: false, updateError: true });
  await assert.rejects(run(notApplied, true), /was not updated \(Auth refused the change\)/);
  assert.equal(notApplied.calls.at(-1), `remove:${ownerId}/${newUuid}.jpg`, "only the unused new file is removed");
  assert.equal(notApplied.calls.includes(`remove:${oldPath}`), false);

  const drifted = harness({ mutateOtherKey: true });
  await assert.rejects(run(drifted, true), /changed: theme.*Nothing was deleted/);
  assert.equal(drifted.calls.some(call => call.startsWith("remove:")), false);

  const ambiguous = harness({ updateError: true });
  assert.equal((await run(ambiguous, true)).executed, true, "an error reply after a confirmed change still completes");
});

test("upload or read-back failure changes nothing on the account", async () => {
  const upload = harness({ uploadFails: true });
  await assert.rejects(run(upload, true), /upload failed/);
  assert.equal(upload.calls.some(call => call.startsWith("update:")), false);
  const sign = harness({ signFails: true });
  await assert.rejects(run(sign, true), /could not be read back/);
  assert.equal(sign.calls.some(call => call.startsWith("update:")), false);
  assert.equal(sign.calls.at(-1), `remove:${ownerId}/${newUuid}.jpg`);
});

test("the account must be the registry's: two-way username, one wallet row, a non-anonymous user", async () => {
  await assert.rejects(run(harness({ registry: {} }), true), /does not resolve to a wallet/);
  const moved = harness({ back: "someone_else" });
  await assert.rejects(run(moved, true), /registered username is someone_else/);
  assert.equal(moved.calls.includes("from:wallets"), false);
  await assert.rejects(run(harness({ rows: [{ user_id: ownerId }, { user_id: "00000000-0000-4000-8000-0000000000dd" }] }), true), /No single public\.wallets row/);
  await assert.rejects(run(harness({ rows: [] }), true), /No single public\.wallets row/);
  await assert.rejects(run(harness({ user: { is_anonymous: true } }), true), /not a signed-up/);
  await assert.rejects(run(harness({ user: null }), true), /not a signed-up/);
});

test("an image the app would refuse is refused before any read", async () => {
  const h = harness();
  h.deps.readPhoto = () => Buffer.from("<svg onload=alert(1)></svg>");
  await assert.rejects(run(h, true), /refused this image/);
  assert.deepEqual(h.calls, []);
});
