// Cause v5 proofs and the fee and tips they unlock, over the fake Stellar and database of scripts/cause-v5-world.mts.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { withdrawSplit } from "../lib/cause-v5-money.ts";
import type { CauseV5OrganizerView } from "../lib/cause-v5-view.ts";
import { code, FIRST, FIRST_GROSS, key, LAUNCHED, report, sha256, STRANGER, USD, withdraw, world, type World } from "./cause-v5-world.mts";

const FEE = withdrawSplit(FIRST_GROSS, 300).organizer;
const TIPS = 3n * USD;
const photo = (red: number, format: "jpeg" | "png" = "jpeg") => sharp({ create: { width: 40, height: 30, channels: 3, background: { r: red, g: 90, b: 40 } } })
  .withExif({ IFD0: { Copyright: "SECRET-PLACE" } }).toFormat(format).toBuffer();
async function form(photos: Array<Uint8Array | string>, receipt?: Uint8Array, routeId = "v5-7") {
  const data = new FormData();
  data.set("routeId", routeId);
  if (receipt) data.set("receipt", new File([receipt as BlobPart], "receipt.jpg", { type: "image/jpeg" }));
  for (const value of photos) data.append("photos", typeof value === "string" ? value : new File([value as BlobPart], "photo.jpg", { type: "image/jpeg" }));
  return data;
}
async function withdrawn(): Promise<World> {
  const w = world();
  w.chain.income = TIPS;
  await withdraw(w);
  return w;
}
async function proof(w: World): Promise<string> {
  const ready = await w.actions.causeV5PrepareProof(await form([await photo(10)]));
  assert.ok(ready.ok, JSON.stringify(ready));
  return ready.intentId;
}
async function share(w: World): Promise<string> {
  const ready = await w.actions.causeV5PrepareShare("v5-7");
  assert.ok(ready.ok, JSON.stringify(ready));
  return ready.intentId;
}
async function done(result: ReturnType<World["actions"]["causeV5ConfirmProof"]>): Promise<CauseV5OrganizerView> {
  const answer = await result;
  assert.ok(answer.ok, JSON.stringify(answer.ok ? null : answer.code));
  return answer.view;
}
const operations = (w: World) => w.tables.cause_campaign_v2_operations.map(row => [row.action, row.status]);

test("a proof unlocks the fee and tips held so far, donors see its photos, and one claim pays them", async () => {
  const w = await withdrawn();
  const ready = await w.actions.causeV5PrepareProof(await form([await photo(10), await photo(20, "png")], await photo(30)));
  assert.ok(ready.ok);
  assert.equal(w.chain.proofs.length, 0);
  assert.equal(w.files.size, 3);
  const hash = String(w.tables.cause_campaign_v2_proofs[0].proof_hash);
  assert.equal(await w.proofs.publicProofMetadata(7n, hash), null, "private until the contract holds its hash");
  assert.equal(await w.proofs.publicProofPhoto(7n, hash, "0"), null);
  assert.deepEqual((await w.views.publicCauseV5(7n))?.proofs, []);

  const view = await done(w.actions.causeV5ConfirmProof(ready.intentId));
  assert.deepEqual(view.share, { heldUnits: "0", feeHeldUnits: "0", claimableUnits: (FEE + TIPS).toString(), claimedUnits: "0" });
  assert.deepEqual([view.steps.proof, view.steps.share, view.proofCount], ["done", "open", 1]);
  assert.deepEqual(view.can.claim, { allowed: true });
  assert.equal(await code(w.actions.causeV5ConfirmProof(ready.intentId)), "nothing_new_to_prove", "a review is used once, and Confirm again says what it did");

  assert.equal(w.chain.proofs[0].hash, hash);
  const donors = await w.views.publicCauseV5(7n);
  assert.deepEqual(donors?.proofs?.map(posted => [posted.index, posted.photos]), [[0, [0, 1, 2].map(at => `/api/public/cause-campaign-v5/7/proof/${hash}/${at}`)]]);
  const metadata = await w.proofs.publicProofMetadata(7n, hash);
  assert.equal(sha256(metadata!).toString("hex"), hash, "anyone can check the page against Stellar");
  for (const [at, red] of [["0", 30], ["1", 10], ["2", 20]] as const) {
    const image = await w.proofs.publicProofPhoto(7n, hash, at);
    assert.ok(image && metadata!.includes(image.sha256));
    assert.ok(!image.bytes.includes("SECRET-PLACE"), "no metadata of the original photo");
    const { data } = await sharp(image.bytes).raw().toBuffer({ resolveWithObject: true });
    assert.ok(Math.abs(data[0] - red) < 6, "the receipt is first");
  }
  for (const at of ["3", "-1", "00", "x"]) assert.equal(await w.proofs.publicProofPhoto(7n, hash, at), null);

  const claim = await w.actions.causeV5PrepareShare("v5-7");
  assert.ok(claim.ok);
  assert.equal(claim.amountUnits, (FEE + TIPS).toString());
  const paid = await done(w.actions.causeV5ConfirmShare(claim.intentId));
  assert.deepEqual(w.chain.incomePayments, [FEE + TIPS]);
  assert.deepEqual([paid.steps.share, paid.share.claimableUnits, paid.share.claimedUnits], ["done", "0", (FEE + TIPS).toString()]);
  assert.deepEqual(operations(w), [["submit_proof", "confirmed"], ["claim_fee", "confirmed"]]);
  assert.equal(w.tables.cause_campaign_v2_operations[1].amount_stroops, (FEE + TIPS).toString());
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "nothing_to_claim");
});

test("a photo the team removed is gone, and a photo that is not the proven one is never served", async () => {
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  const hash = w.chain.proofs[0].hash, [path] = w.files.keys();
  assert.ok(await w.proofs.publicProofPhoto(7n, hash, "0"));
  // The list's small copy (?w=256) is made from the checked photo on each request, so it goes with it.
  const { GET } = w.load<typeof import("../app/api/public/cause-campaign-v5/[id]/proof/[hash]/[photo]/route.ts")>("app/api/public/cause-campaign-v5/[id]/proof/[hash]/[photo]/route.ts");
  const get = (query = "") => GET(new Request(`https://salapi.app/api/public/cause-campaign-v5/7/proof/${hash}/0${query}`), { params: Promise.resolve({ id: "7", hash, photo: "0" }) });
  const whole = await get(), small = await get("?w=256");
  const size = async (answer: Response) => { const bytes = Buffer.from(await answer.arrayBuffer()); return { bytes: bytes.length, ...await sharp(bytes).metadata() }; };
  const [full, thumb] = [await size(whole), await size(small)];
  assert.deepEqual([small.status, small.headers.get("content-type"), thumb.format], [200, "image/webp", "webp"]);
  assert.ok(thumb.width! <= 256 && thumb.width! <= full.width! && thumb.bytes < full.bytes, `${thumb.width} px, ${thumb.bytes} of ${full.bytes} bytes`);
  assert.equal(small.headers.get("cache-control"), "public, max-age=0, s-maxage=0, must-revalidate");
  assert.equal(small.headers.get("cache-control"), whole.headers.get("cache-control"));
  assert.notEqual(small.headers.get("etag"), whole.headers.get("etag"));
  w.files.set(path, await photo(200));
  assert.equal(await w.proofs.publicProofPhoto(7n, hash, "0"), null);
  assert.equal((await get("?w=256")).status, 404);
  w.files.delete(path);
  assert.equal(await w.proofs.publicProofPhoto(7n, hash, "0"), null);
  const gone = await get("?w=256");
  assert.deepEqual([gone.status, gone.headers.get("cache-control")], [404, "no-store"]);
  await w.actions.causeV5MarkSeen(String(w.rows()[0].id));
  await withdraw(w, { ...FIRST, grossUnits: (20n * USD).toString(), note: "More books" });
  await done(w.actions.causeV5ConfirmProof(await proof(w))); // the very same picture, on a later proof
  assert.ok(await w.proofs.publicProofPhoto(7n, w.chain.proofs[1].hash, "0"));
  assert.equal(await w.proofs.publicProofPhoto(7n, hash, "0"), null, "a later proof never brings a removed photo back");
  assert.equal(await w.proofs.publicProofPhoto(8n, hash, "0"), null, "another cause does not hold this proof");
  w.chain.proofs.push({ hash: "ab".repeat(32), at: w.chain.now });
  assert.deepEqual((await w.views.publicCauseV5(7n))?.proofs?.map(posted => posted.photos.length), [0, 1, 1], "a proof posted elsewhere shows without photos");
});

test("a step nobody saw land is looked up, never sent again", async () => {
  for (const kind of ["proof", "claim"] as const) {
    const w = await withdrawn();
    if (kind === "claim") await done(w.actions.causeV5ConfirmProof(await proof(w)));
    const before = w.chain.stepSubmits;
    const confirm = async () => kind === "proof" ? w.actions.causeV5ConfirmProof(await proof(w)) : w.actions.causeV5ConfirmShare(await share(w));
    const again = async () => kind === "proof" ? code(w.actions.causeV5PrepareProof(await form([await photo(10)]))) : code(w.actions.causeV5PrepareShare("v5-7"));
    w.chain.step = "landed-unseen"; w.chain.forgets = "all";
    assert.equal(await code(confirm()), "checking", kind);
    assert.equal(await again(), "checking");
    w.chain.now += 10_000n; // expired, and the RPC never heard of it: the contract's own figure answers
    assert.ok((await w.actions.causeV5Reconcile("v5-7")).ok);
    assert.equal(operations(w).at(-1)?.[1], "confirmed");
    assert.equal(await again(), kind === "proof" ? "nothing_new_to_prove" : "nothing_to_claim");
    assert.equal(w.chain.stepSubmits, before + 1);
    assert.deepEqual(w.chain.incomePayments, kind === "proof" ? [] : [FEE + TIPS]);
  }
});

test("a step that never landed waits for its expiry, then can be reviewed again", async () => {
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  for (const outcome of ["lost", "refused"] as const) {
    w.chain.step = outcome;
    assert.equal(await code(w.actions.causeV5ConfirmShare(await share(w))), "checking");
    w.chain.now += 149n;
    assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "checking", "it may still land");
    w.chain.now += 2n;
    assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "ok");
    assert.equal(operations(w).at(-1)?.[1], "failed");
  }
  w.chain.step = "failed";
  assert.equal(await code(w.actions.causeV5ConfirmShare(await share(w))), "unavailable");
  w.chain.step = "ok"; w.chain.rpcDown = false;
  await done(w.actions.causeV5ConfirmShare(await share(w)));
  assert.deepEqual(w.chain.incomePayments, [FEE + TIPS]);
});

test("two devices confirming the same step at once: one is sent, and only that one counts as done", async () => {
  for (const kind of ["proof", "claim"] as const) {
    const w = await withdrawn();
    if (kind === "claim") await done(w.actions.causeV5ConfirmProof(await proof(w)));
    const before = w.chain.stepSubmits, make = kind === "proof" ? proof : share;
    const confirm = kind === "proof" ? w.actions.causeV5ConfirmProof : w.actions.causeV5ConfirmShare;
    const ids = [await make(w), await make(w)];
    await Promise.all(ids.map(id => confirm(id)));
    w.chain.now += 200n;
    const last = await w.actions.causeV5Reconcile("v5-7");
    assert.ok(last.ok);
    if (w.chain.stepSubmits === before) await done(confirm(await make(w))); // both stood back
    assert.equal(kind === "proof" ? w.chain.proofs.length : w.chain.incomePayments.length, 1);
    assert.equal(operations(w).filter(([action, status]) => action === (kind === "proof" ? "submit_proof" : "claim_fee") && status === "confirmed").length, 1, kind);
  }
});

test("a step that never landed is not called done because a later one was", async () => {
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  w.chain.step = "lost";
  assert.equal(await code(w.actions.causeV5ConfirmShare(await share(w))), "checking");
  w.chain.claimed += FEE; // the same share, claimed from somewhere else in the meantime
  w.chain.now += 200n;
  assert.ok((await w.actions.causeV5Reconcile("v5-7")).ok);
  assert.equal(operations(w).at(-1)?.[1], "failed");
});

test("while a step is open, check again says so, and the money on its way to the exchange still comes first", async () => {
  const w = await withdrawn();
  w.chain.step = "landed-unseen"; w.chain.forgets = "all";
  assert.equal(await code(w.actions.causeV5ConfirmProof(await proof(w))), "checking");
  const still = await w.actions.causeV5Reconcile("v5-7");
  assert.deepEqual([still.ok, !still.ok && still.code, !still.ok && !!still.view], [false, "checking", true]);
  w.chain.forgets = "none"; w.chain.step = "ok";
  assert.ok((await w.actions.causeV5Reconcile("v5-7")).ok);
  await w.actions.causeV5MarkSeen(String(w.rows()[0].id));
  w.chain.forward = "landed-unseen"; w.chain.forgets = "payments";
  await withdraw(w, { ...FIRST, grossUnits: (20n * USD).toString(), note: "More books" });
  w.chain.forgets = "none";
  w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.equal(await code(w.actions.causeV5Reconcile("v5-7")), "unavailable");
  assert.equal(w.rows()[1].status, "forwarded", "a failed look at the steps does not hold the withdrawal back");
});

test("a claim is recorded with what the contract paid, and one whose end could not be saved is settled later", async () => {
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  const late = await share(w);
  w.chain.broken.add("cause_campaign_v2_operations:update");
  assert.equal(await code(w.actions.causeV5ConfirmShare(late)), "ok", "Stellar said it landed");
  assert.equal(operations(w).at(-1)?.[1], "submitting");
  w.chain.broken.clear();
  assert.equal(await code(w.actions.causeV5ConfirmShare(late)), "nothing_to_claim", "Confirm again settles it and sends nothing");
  w.chain.broken.add("cause_campaign_v2_operations:read");
  assert.equal(await code(w.actions.causeV5ConfirmShare(late)), "checking", "never \"nothing was sent\" for a review that was used");
  w.chain.broken.clear();
  assert.deepEqual([operations(w).at(-1)?.[1], w.chain.incomePayments], ["confirmed", [FEE + TIPS]]);
  w.chain.broken.add("cause_campaign_v2_operations:insert");
  w.chain.claimable = USD;
  assert.equal(await code(w.actions.causeV5ConfirmShare(await share(w))), "unavailable");
  assert.equal(w.chain.incomePayments.length, 1, "a step that cannot be saved is not sent");
});

test("a frozen or closed cause asks for no proof, and what was already unlocked can still be claimed", async () => {
  const w = await withdrawn();
  for (const state of ["Frozen", "Closed"]) {
    w.chain.state = state;
    const view = await w.actions.causeV5Reconcile("v5-7");
    assert.ok(view.ok);
    assert.equal(view.view.steps.proof, "locked", state);
    assert.deepEqual(view.view.can.claim, { allowed: false, reason: "nothing_to_claim" }, state);
  }
  w.chain.state = "Open";
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  w.chain.state = "Closed";
  await done(w.actions.causeV5ConfirmShare(await share(w)));
  assert.deepEqual(w.chain.incomePayments, [FEE + TIPS]);
});

test("a fee the sponsor refuses is told as it is, and the step can be reviewed again at once", async () => {
  const w = await withdrawn();
  w.chain.sponsorRefuses = true;
  assert.equal(await code(w.actions.causeV5ConfirmProof(await proof(w))), "network_fee");
  assert.deepEqual(operations(w), [["submit_proof", "failed"]]);
  w.chain.sponsorRefuses = false;
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
});

test("made-up proof links never reach Stellar, and one organizer prepares at most twenty proofs a day", async () => {
  const w = await withdrawn();
  const reads = () => w.calls.filter(call => call === "read:campaign" || call === "read:proofs").length;
  const before = reads();
  assert.equal(await w.proofs.publicProofMetadata(7n, "cd".repeat(32)), null);
  assert.equal(await w.proofs.publicProofPhoto(7n, "cd".repeat(32), "0"), null);
  assert.equal(reads(), before);
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(10), await photo(10)]))), "ok", "one picture chosen twice");
  for (let count = 1; count < 20; count++) await proof(w);
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(10)]))), "unavailable");
  for (const row of w.tables.cause_campaign_v2_proofs) row.created_at = "2026-01-01T00:00:00.000Z";
  await proof(w);
});

test("a wallet signed by a passkey is told before it picks photos", async () => {
  const w = await withdrawn();
  w.tables.wallets[0].custody = "turnkey";
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(10)]))), "passkey_wallet");
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "passkey_wallet");
});

test("a review that no longer fits the cause sends nothing", async () => {
  const w = await withdrawn();
  const first = await proof(w), second = await proof(w);
  w.chain.count += 1; w.chain.withdrawn += USD; // another withdrawal: its money is not what these photos show
  assert.equal(await code(w.actions.causeV5ConfirmProof(first)), "expired");
  w.chain.count -= 1; w.chain.withdrawn -= USD;
  await done(w.actions.causeV5ConfirmProof(second));
  const [one, two] = [await share(w), await share(w)];
  assert.equal(await code(w.actions.causeV5ConfirmProof(one)), "expired", "a claim's review is not a proof's");
  const both = [await share(w), await share(w)];
  await done(w.actions.causeV5ConfirmShare(two));
  for (const id of both) assert.equal(await code(w.actions.causeV5ConfirmShare(id)), "nothing_to_claim");
  assert.deepEqual(w.chain.incomePayments, [FEE + TIPS]);
});

test("no proof while somebody's report on the cause is open, and never one that shows nothing", async () => {
  const fresh = world();
  assert.equal(await code(fresh.actions.causeV5PrepareProof(await form([await photo(1)]))), "nothing_withdrawn");
  assert.equal(await code(fresh.actions.causeV5PrepareShare("v5-7")), "nothing_to_claim");
  const w = await withdrawn();
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "proof_needed");
  const ready = await proof(w);
  report(w, "received", "v5-70");
  report(w).status = "no_action";
  const open = report(w);
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "open_report");
  assert.equal(await code(w.actions.causeV5ConfirmProof(ready)), "open_report");
  open.status = "resolved";
  const pictures = await Promise.all([1, 2, 3, 4, 5, 6].map(red => photo(red)));
  for (const bad of [[], ["text"], pictures, [Buffer.from("<svg onload=alert(1)>")], [pictures[0].subarray(0, 60)], [Buffer.alloc(0)]])
    assert.equal(await code(w.actions.causeV5PrepareProof(await form(bad))), "invalid_photos");
  assert.equal(await code(w.actions.causeV5PrepareProof(await form(pictures.slice(0, 5), pictures[5]))), "ok");
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "nothing_new_to_prove");
});

test("an open report holds the photos for at most 23 days from the oldest one, and never what a proof already unlocked", async () => {
  const DAY = 86_400n, asked = async (w: World) => code(w.actions.causeV5PrepareProof(await form([await photo(1)])));
  for (const status of ["received", "under_review"] as const) {
    const w = await withdrawn();
    const first = report(w, status);
    w.chain.now += 10n * DAY;
    report(w); // A second report does not start the days over.
    w.chain.now += 12n * DAY;
    assert.equal(await asked(w), "open_report", `${status}: day 22`);
    w.chain.now += DAY - 1n;
    assert.equal(await asked(w), "open_report", `${status}: the last second of day 23`);
    w.chain.now += 1n;
    assert.equal(await asked(w), "ok", `${status}: 23 days`);
    first.status = "no_action"; // The oldest one still open is now 13 days old.
    assert.equal(await asked(w), "open_report");
  }
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  report(w, "under_review");
  await done(w.actions.causeV5ConfirmShare(await share(w)));
  assert.deepEqual(w.chain.incomePayments, [FEE + TIPS], "a claim never waits for a report");
});

test("a report from before the cause was launched is about another one: it holds no photos, and never shortens the days of a real one", async () => {
  const w = await withdrawn(), asked = async () => code(w.actions.causeV5PrepareProof(await form([await photo(1)])));
  report(w, "received", "v5-7", LAUNCHED - 1n);
  w.chain.now = LAUNCHED + 5n * 86_400n;
  assert.equal(await asked(), "ok");
  w.chain.now = LAUNCHED + 30n * 86_400n;
  report(w);
  assert.equal(await asked(), "open_report", "the older one is past day 23, and this one is not");
  const first = await withdrawn();
  report(first, "received", "v5-7", LAUNCHED);
  first.chain.now = LAUNCHED + 86_400n;
  assert.equal(await code(first.actions.causeV5PrepareProof(await form([await photo(1)]))), "open_report", "one from its first second counts");
});

test("reports that can't be read hold the photos, and say so", async () => {
  const w = await withdrawn(), ready = await proof(w);
  w.chain.broken.add("cause_reports:read");
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "unavailable");
  assert.equal(await code(w.actions.causeV5ConfirmProof(ready)), "unavailable");
  w.chain.broken.clear();
  report(w).created_at = "yesterday";
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "unavailable", "a report with no readable day");
});

test("a claim needs a Personal wallet that can hold USDC", async () => {
  const w = await withdrawn();
  await done(w.actions.causeV5ConfirmProof(await proof(w)));
  w.chain.exchange.trustline = false;
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "no_trustline");
});

test("only the signed-in organizer, and nothing at all while the switch is off", async () => {
  const w = await withdrawn();
  const ready = await proof(w);
  w.viewer.signedIn = false;
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "signed_out");
  assert.equal(await code(w.actions.causeV5ConfirmProof(ready)), "signed_out");
  Object.assign(w.viewer, { signedIn: true, ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(w.actions.causeV5PrepareProof(await form([await photo(1)]))), "not_owner");
  assert.equal(await code(w.actions.causeV5PrepareShare("v5-7")), "not_owner");
  assert.equal(await code(w.actions.causeV5ConfirmProof(ready)), "expired");
  const off = world({ phase: "off" });
  assert.equal(await code(off.actions.causeV5PrepareProof(await form([await photo(1)]))), "not_found");
  assert.equal(await code(off.actions.causeV5PrepareShare(FIRST.routeId)), "not_found");
  assert.equal(await off.proofs.publicProofPhoto(7n, "ab".repeat(32), "0"), null);
  assert.deepEqual(off.calls.filter(call => call.startsWith("read:") || call.startsWith("fetch:")), []);
});
