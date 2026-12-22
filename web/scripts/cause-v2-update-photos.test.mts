import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as media from "../lib/campaign-media.ts";
import * as updates from "../lib/cause-v2-updates.ts";
import { causeV2UpdateMedia } from "../lib/cause-v2-activity.ts";

// Photos on a Cause v2/v3 update (owner, 14 Dec 2026): only paths in the cause's own folder, only objects that are
// really stored as the JPEG their name says, and only URLs the server builds itself.
const {
  causeV2UpdatePhotoFolder, causeV2UpdatePhotoMedia, causeV2UpdatePhotoPathOf, causeV2UpdatePhotoSha,
  checkedCauseV2UpdatePhotoFiles, checkedCauseV2UpdatePhotoPaths,
} = updates;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const CONTRACT = `C${"A".repeat(55)}`;
const OTHER_CONTRACT = `C${"B".repeat(55)}`;
const ORIGIN = "https://fixture.supabase.co";
const WALLET = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const OWNER = "00000000-0000-4000-8000-000000000001";
const UPDATE_ID = "00000000-0000-4000-8000-0000000000aa";
const BATCH = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const jpeg = (n: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n, 1, 2, 3]);
const sha = (bytes: Uint8Array) => crypto.createHash("sha256").update(bytes).digest("hex");
const folder = causeV2UpdatePhotoFolder(CONTRACT, "5");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const pathOf = (bytes: Uint8Array, index = 0, batch = BATCH) => `${folder}${batch}/${index}-${sha(bytes)}.jpg`;

test("update photo paths: only this cause's own folder, the exact pattern, at most 4 distinct photos", () => {
  assert.equal(folder, `testnet/${CONTRACT}/5/updates/`);
  const good = [pathOf(jpeg(1), 0), pathOf(jpeg(2), 1)];
  assert.deepEqual(checkedCauseV2UpdatePhotoPaths(good, CONTRACT, "5"), good);
  assert.deepEqual(checkedCauseV2UpdatePhotoPaths([], CONTRACT, "5"), []);
  const bad: unknown[] = [
    "not a list",
    [pathOf(jpeg(1)).replace("/5/", "/6/")],
    [pathOf(jpeg(1)).replace(CONTRACT, OTHER_CONTRACT)],
    // A D4 gallery path (no updates folder) and a path that climbs out of the folder.
    [`testnet/${CONTRACT}/5/${BATCH}/0-${sha(jpeg(1))}.jpg`],
    [`${folder}../${BATCH}/0-${sha(jpeg(1))}.jpg`],
    [`${folder}${BATCH.replace("-41d2-", "-11d2-")}/0-${sha(jpeg(1))}.jpg`],
    [pathOf(jpeg(1), 4)],
    [pathOf(jpeg(1)).replace(/[a-f0-9]{64}/, "A".repeat(64))],
    [pathOf(jpeg(1)).replace(".jpg", ".png")],
    [`${pathOf(jpeg(1))}?x=1`],
    [1, 2].map(n => pathOf(jpeg(n))).concat([3, 4, 5].map(n => pathOf(jpeg(n), n % 4))),
    // The same photo twice, even from two upload batches.
    [pathOf(jpeg(1), 0), pathOf(jpeg(1), 1, "2c4e28ba-2fa1-41d2-883f-0016d3cca427")],
    [null],
  ];
  for (const value of bad) assert.throws(() => checkedCauseV2UpdatePhotoPaths(value, CONTRACT, "5"), /The photos could not be verified/, JSON.stringify(value));
  assert.equal(causeV2UpdatePhotoSha(good[1]), sha(jpeg(2)));
});

test("photos asked for upload: 1 to 4 distinct JPEGs of at most 150 KB, each named by its sha256", () => {
  const file = (n: number, size = 1000) => ({ size, sha256: sha(jpeg(n)) });
  assert.deepEqual(checkedCauseV2UpdatePhotoFiles([file(1), file(2, media.CAMPAIGN_MEDIA_MAX_FILE_BYTES)]), [file(1), file(2, 153600)]);
  for (const value of [[], [1, 2, 3, 4, 5].map(n => file(n)), [file(1, 153601)], [file(1, 0)], [file(1, 1.5)], [{ size: 10, sha256: "abc" }],
    [file(1), file(1)], [null], "x"])
    assert.throws(() => checkedCauseV2UpdatePhotoFiles(value), /The photos could not be verified/, JSON.stringify(value));
});

test("the stored URL is built from the path, is kept by the public reader, and maps back to the same path", () => {
  const paths = [pathOf(jpeg(1)), pathOf(jpeg(2), 1)];
  const built = causeV2UpdatePhotoMedia(ORIGIN, paths);
  assert.deepEqual(built[0], { url: `${ORIGIN}/storage/v1/object/public/campaign-media/${paths[0]}`, type: "image" });
  assert.deepEqual(causeV2UpdateMedia(built, ORIGIN), built);
  assert.deepEqual(built.map(item => causeV2UpdatePhotoPathOf(item.url)), paths);
  assert.equal(causeV2UpdatePhotoPathOf("https://elsewhere.example/photo.jpg"), null);
});

type State = {
  creator: string; today: number; filters: unknown[][]; row: { media: unknown } | null; objects: Map<string, Uint8Array>;
  inserts: Record<string, unknown>[]; updates: Record<string, unknown>[]; removed: string[]; downloads: string[]; signed: string[];
};

function actions(changes: Partial<State> = {}) {
  const state: State = { creator: WALLET, today: 0, filters: [], row: null, objects: new Map(), inserts: [], updates: [], removed: [], downloads: [], signed: [], ...changes };
  const query = () => {
    let write: "update" | "insert" | null = null;
    const q = {
      select: () => q, eq: (...filter: unknown[]) => { state.filters.push(filter); return q; },
      async gte(column: string, since: string) {
        assert.equal(column, "created_at"); assert.ok(Math.abs(Date.now() - Date.parse(since) - 86_400_000) < 5_000);
        return { count: state.today, error: null };
      },
      update(payload: Record<string, unknown>) { write = "update"; state.updates.push(plain(payload)); return q; },
      insert(payload: Record<string, unknown>) { write = "insert"; state.inserts.push(plain(payload)); return q; },
      async maybeSingle() { return write === "update" ? { data: { update_id: UPDATE_ID }, error: null } : { data: state.row, error: null }; },
      async single() { return { data: { update_id: UPDATE_ID }, error: null }; },
    };
    return q;
  };
  const bucket = {
    async download(path: string) {
      state.downloads.push(path);
      const bytes = state.objects.get(path);
      return bytes ? { data: new Blob([bytes as Uint8Array<ArrayBuffer>]), error: null } : { data: null, error: { message: "Object not found" } };
    },
    async remove(paths: string[]) { state.removed.push(...paths); return { data: [], error: null }; },
    async createSignedUploadUrl(path: string) { state.signed.push(path); return { data: { path, token: `token-${state.signed.length}` }, error: null }; },
  };
  const modules: Record<string, unknown> = {
    "node:crypto": crypto, "@/lib/campaign-media": media, "@/lib/cause-v2-updates": updates,
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: query, storage: { from: (name: string) => { assert.equal(name, "campaign-media"); return bucket; } } }) },
    "@/lib/supabase/env": { SUPABASE_URL: ORIGIN, supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { return { ownerId: OWNER, address: WALLET }; } },
    "@/lib/server/causeDeployments": { causeActionDeployment: () => ({ deployment: { key: "v3" }, id: "5" }) },
    "@/lib/server/causeCampaignV2": { async readCauseV2Campaign() { return { contractId: CONTRACT, campaign: { id: "5", config: { creator: state.creator } } }; } },
  };
  const code = ts.transpileModule(source("../app/cause-v2-updates-actions.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>> = {};
  runInNewContext(code, { exports, URL, Error, Uint8Array, Promise, require(name: string) {
    if (!(name in modules)) throw new Error(`Unexpected import ${name}`);
    return modules[name];
  } });
  // Results cross back from the VM realm as plain data, so deepEqual compares values, not prototypes.
  const api = Object.fromEntries(Object.entries(exports).map(([name, run]) => [name, async (...args: unknown[]) => plain(await run(...args))]));
  return { api, state };
}

test("a new update stores the photos only after each one is found in storage as the JPEG its name says", async () => {
  const [a, b] = [jpeg(1), jpeg(2)];
  const paths = [pathOf(a), pathOf(b, 1)];
  const ok = actions({ objects: new Map([[paths[0], a], [paths[1], b]]) });
  assert.deepEqual(await ok.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", undefined, paths), { ok: true, updateId: UPDATE_ID, edited: false });
  assert.deepEqual(ok.state.inserts[0].media, causeV2UpdatePhotoMedia(ORIGIN, paths));
  assert.deepEqual(ok.state.downloads.sort(), [...paths].sort());

  // No photos argument: as before photos, an empty list.
  const plain = actions();
  await plain.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.");
  assert.deepEqual(plain.state.inserts[0].media, []);

  const refusals: Array<[string, Partial<State>, unknown]> = [
    ["missing in storage", { objects: new Map([[paths[0], a]]) }, paths],
    ["bytes that do not match the name", { objects: new Map([[paths[0], jpeg(9)]]) }, [paths[0]]],
    ["not a JPEG", { objects: new Map([[`${folder}${BATCH}/0-${sha(Buffer.from("GIF89a"))}.jpg`, Buffer.from("GIF89a")]]) },
      [`${folder}${BATCH}/0-${sha(Buffer.from("GIF89a"))}.jpg`]],
    ["over 150 KB", { objects: new Map([[`${folder}${BATCH}/0-${sha(Buffer.concat([jpeg(1), Buffer.alloc(153600)]))}.jpg`, Buffer.concat([jpeg(1), Buffer.alloc(153600)])]]) },
      [`${folder}${BATCH}/0-${sha(Buffer.concat([jpeg(1), Buffer.alloc(153600)]))}.jpg`]],
    ["another cause's folder", { objects: new Map([[paths[0].replace("/5/", "/6/"), a]]) }, [paths[0].replace("/5/", "/6/")]],
    ["a browser-sent URL", {}, [`${ORIGIN}/storage/v1/object/public/campaign-media/${paths[0]}`]],
  ];
  for (const [name, state, photos] of refusals) {
    const run = actions(state);
    const result = await run.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", undefined, photos);
    assert.equal(result.ok, false, name);
    assert.match(String(result.error), /The photos could not be verified/, name);
    assert.equal(run.state.inserts.length, 0, `${name}: nothing is written`);
  }

  // Only the cause's on-chain creator can save, before any photo is looked at.
  const stranger = actions({ creator: `G${"B".repeat(55)}`, objects: new Map([[paths[0], a]]) });
  const refused = await stranger.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", undefined, [paths[0]]);
  assert.match(String(refused.error), /Only this cause's organizer can post updates\./);
  assert.deepEqual([stranger.state.inserts.length, stranger.state.downloads.length], [0, 0]);
});

test("an organizer posts 20 updates a day at most, and may always edit one", async () => {
  const last = actions({ today: 19 }), full = actions({ today: 20 }), edit = actions({ today: 20, row: { media: [] } });
  assert.equal((await last.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.")).ok, true);
  assert.deepEqual(await full.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought."), { ok: false, error: "You've posted many updates today. Try again tomorrow." });
  assert.equal(full.state.inserts.length, 0);
  assert.deepEqual(full.state.filters.filter(([column]) => column === "owner_id"), [["owner_id", OWNER]], "their own updates only");
  assert.equal((await edit.api.causeV2SaveUpdate("v3-5", "Week one", "Books and pens bought.", UPDATE_ID)).ok, true);
});

test("an edit keeps, adds and removes photos: only new ones are checked, and a removed one leaves storage", async () => {
  const [a, b, c] = [jpeg(1), jpeg(2), jpeg(3)];
  const [pa, pb, pc] = [pathOf(a), pathOf(b, 1), pathOf(c, 0, "2c4e28ba-2fa1-41d2-883f-0016d3cca427")];
  const row = { media: causeV2UpdatePhotoMedia(ORIGIN, [pa, pb]) };
  const run = actions({ row, objects: new Map([[pc, c]]) });
  assert.deepEqual(await run.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", UPDATE_ID, [pb, pc]), { ok: true, updateId: UPDATE_ID, edited: true });
  assert.deepEqual(run.state.updates[0].media, causeV2UpdatePhotoMedia(ORIGIN, [pb, pc]));
  assert.deepEqual(run.state.downloads, [pc]);
  assert.deepEqual(run.state.removed, [pa]);

  // A page from before photos edits text only: the photos stay and nothing is removed.
  const text = actions({ row });
  await text.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", UPDATE_ID);
  assert.equal(Object.hasOwn(text.state.updates[0], "media"), false);
  assert.deepEqual(text.state.removed, []);

  // An update that is not this organizer's published one is not touched.
  const missing = actions({ row: null, objects: new Map([[pc, c]]) });
  const result = await missing.api.causeV2SaveUpdate("v3-5", "Week one", "Books bought.", UPDATE_ID, [pc]);
  assert.match(String(result.error), /This update could not be found\./);
  assert.deepEqual([missing.state.updates.length, missing.state.removed.length], [0, 0]);
});

test("upload slots: organizer only, 1 to 4 photos, one fresh batch folder named by each photo's sha256", async () => {
  const files = [jpeg(1), jpeg(2)].map(bytes => ({ size: bytes.length, sha256: sha(bytes) }));
  const run = actions();
  const result = await run.api.causeV2PrepareUpdatePhotos("v3-5", files) as { ok: boolean; tickets: Array<{ path: string; token: string }> };
  assert.equal(result.ok, true);
  assert.deepEqual(checkedCauseV2UpdatePhotoPaths(result.tickets.map(ticket => ticket.path), CONTRACT, "5"), run.state.signed);
  assert.deepEqual(result.tickets.map(ticket => ticket.path.slice(-68, -4)), files.map(file => file.sha256));
  assert.equal(new Set(result.tickets.map(ticket => ticket.path.split("/")[4])).size, 1, "one batch");

  const tooMany = actions();
  assert.equal((await tooMany.api.causeV2PrepareUpdatePhotos("v3-5", [1, 2, 3, 4, 5].map(n => ({ size: 10, sha256: sha(jpeg(n)) })))).ok, false);
  const stranger = actions({ creator: `G${"B".repeat(55)}` });
  assert.equal((await stranger.api.causeV2PrepareUpdatePhotos("v3-5", files)).ok, false);
  assert.deepEqual([tooMany.state.signed, stranger.state.signed], [[], []]);

  // Discarding an unsaved upload only reaches this cause's own folder.
  const discard = actions();
  assert.equal((await discard.api.causeV2DiscardUpdatePhotos("v3-5", [pathOf(jpeg(1))])).ok, true);
  assert.equal((await discard.api.causeV2DiscardUpdatePhotos("v3-5", [`testnet/${CONTRACT}/5/${BATCH}/0-${sha(jpeg(1))}.jpg`])).ok, false);
  assert.deepEqual(discard.state.removed, [pathOf(jpeg(1))]);
});

test("the composer uploads every new photo before it saves, and takes the uploads back out when the save is refused", () => {
  const screen = source("../components/screens/CauseV2ActivityManageScreen.tsx");
  assert.match(screen, /prepareCampaignPhotos\(picked\.slice\(0, room\), undefined, \{ min: 1, max: CAUSE_V2_UPDATE_PHOTOS_MAX \}\)/);
  const save = screen.slice(screen.indexOf("async function save()"), screen.indexOf("async function remove("));
  assert.ok(save.indexOf("uploadToSignedUrl") < save.indexOf("causeV2SaveUpdate("), "uploads come before the save");
  assert.match(save, /if \(sent\.error\) \{ setError\(c\("The photos could not be uploaded\. Nothing was posted\. Try again\."\)\); return; \}/);
  assert.match(save, /if \(!result\.ok\) \{ orphans = uploaded;/);
  assert.match(save, /if \(orphans\.length\) void causeV2DiscardUpdatePhotos\(routeId, orphans\)/);
});
