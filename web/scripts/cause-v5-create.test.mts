// Launching a Cause v5 cause from a saved draft, over the fake Stellar and database of scripts/cause-v5-world.mts, with the
// real draft, cause wallet and permit modules.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parseCauseV5Campaign } from "../lib/cause-campaign-v5.ts";
import { ATTESTOR, DONOR, GIVER, ORGANIZER, OWNER, STRANGER, TOO_MANY_REVIEWS, USD, key, report, sha256, world, type Row, type Setup, type World } from "./cause-v5-world.mts";
import { appRequire } from "./app-require.ts";
import { IDS } from "./usdc-registry-fixture.mts";

const NEW = "55555555-5555-4555-8555-555555555555";
const STORY = "Sixty children in Barangay Malaya share twelve old books. This cause buys a full set for every grade, and a dry shelf to keep them on.";
const FORM = { title: "A shelf of books for Malaya", story: STORY, category: "Education", beneficiaryKind: "A community", beneficiaryName: "Malaya Elementary", location: "Quezon City",
  about: "I teach grade three there.", links: "", payout: "books_for_malaya", goalCents: 50_000, fundingDeadline: "2027-03-01T00:00:00.000Z", organizerFeeBps: 300, recurring: false,
  stages: [{ title: "One-time payout", amountCents: 50_000, dueAt: "" }], budget: [], partner: null };

const photo = (at: number, cover = false) => {
  const path = `public/${NEW}/${randomUUID()}.jpg`;
  return { path, url: `https://storage.isolated.invalid/storage/v1/object/public/cause-campaign-v1-media/${path}`, type: "image", mimeType: "image/jpeg", sizeBytes: 1000 + at, sha256: sha256(`photo ${at}`).toString("hex"), cover, width: 1600, height: 1200 };
};
/** A world with one finished draft in it. */
function wizard(setup: Setup = {}, form: Row = {}, photos = 3): World {
  const w = world(setup);
  const at = new Date(Number(w.chain.now) * 1000).toISOString();
  w.tables.cause_campaign_v2_drafts.push({ draft_id: NEW, owner_id: OWNER, contract_id: IDS.v5, creator_wallet: ORGANIZER.publicKey(), beneficiary_wallet: null, campaign_id: null,
    status: "media_uploaded", form_data: { ...FORM, ...form }, public_media: Array.from({ length: photos }, (_, index) => photo(index, index === 1)), beneficiary_proofs: [], metadata_json: null,
    metadata_hash: null, transaction_hash: null, public_acknowledged: true, created_at: at, updated_at: at, published_at: null });
  return w;
}
const draft = (w: World) => w.tables.cause_campaign_v2_drafts.find(row => row.draft_id === NEW)!;
async function review(w: World) {
  const result = await w.launches.causeV5PrepareCreate(OWNER, NEW);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}
const errorOf = async (result: Promise<{ ok: boolean; error?: string; pending?: boolean }>) => { const answer = await result; return answer.ok ? "ok" : `${answer.pending ? "checking: " : ""}${answer.error}`; };
const PENDING = "checking: Cause launch is still being confirmed. Do not submit it again.";
const FAILED = "This launch did not go through, so nothing was published. Review it and launch again.";

test("a finished draft becomes one cause with its own wallet, and its page is held to the hash on Stellar", async () => {
  const w = wizard();
  const ready = await review(w);
  assert.equal(await w.runsCause(OWNER), false);
  assert.deepEqual(ready.launch, { asset: "USDC", title: FORM.title, payout: "books_for_malaya", goalCents: 50_000, organizerFeeBps: 300, networkFeeStroops: "100", payoutNote: null });
  assert.equal(w.chain.launchSubmits, 0, "a review sends nothing");
  const done = await w.launches.causeV5ConfirmCreate(ready.intentId);
  assert.ok(done.ok, JSON.stringify(done));
  assert.deepEqual([done.routeId, done.draftId, draft(w).status, draft(w).campaign_id, draft(w).transaction_hash], ["v5-8", NEW, "published", "8", done.hash]);
  assert.deepEqual([await w.runsCause(OWNER), await w.runsCause(STRANGER)], [true, false], "the wallet that runs a cause stays with the server's key");
  const cause = parseCauseV5Campaign(w.chain.launched[0]);
  const wallet = w.tables.cause_wallets.find(row => row.draft_id === NEW)!;
  assert.deepEqual([cause.creator, cause.causeWallet, cause.goal, cause.organizerFeeBps, cause.photoCount, cause.kycWaived, cause.summary],
    [ORGANIZER.publicKey(), wallet.public_key, 500n * USD, 300, 3, true, STORY]);
  assert.equal(wallet.state, "pending", "its account is only opened at the first withdrawal");
  const metadata = JSON.parse(String(draft(w).metadata_json)) as Row;
  assert.deepEqual([metadata.metadataUri, metadata.goal, metadata.causeWallet, "stages" in metadata, "recurring" in metadata],
    [`https://salapi.app/api/public/cause-campaign-v5/metadata/${NEW}`, { asset: "USDC", units: "5000000000", usdCents: 50_000 }, wallet.public_key, false, false]);
  const view = await w.views.publicCauseV5(8n);
  assert.deepEqual([view?.page?.story, view?.page?.organizer, view?.page?.helps, view?.page?.location, view?.page?.photos.length], [STORY, "books_for_malaya", "Malaya Elementary", "Quezon City", 3]);
  assert.deepEqual([view?.page?.budget, view?.page?.partner, view?.page?.helpsProofs], [[], null, []]);
  assert.equal(view?.photoUrl, (draft(w).public_media as Row[])[1].url, "the photo the organizer picked as cover");
  assert.equal(await w.pages.causeV5Metadata(NEW), draft(w).metadata_json);
  w.chain.launched[0].metadata_hash = new Uint8Array(32).fill(1);
  assert.deepEqual([(await w.views.publicCauseV5(8n))?.page, await w.pages.causeV5Metadata(NEW)], [null, null], "text that is not the text on Stellar is not shown");
});

test("a launch whose answer was lost is found on Stellar, and is never sent again", async () => {
  for (const forgets of ["none", "all"] as const) {
    const w = wizard();
    const { intentId } = await review(w);
    w.chain.launch = "landed-unseen"; w.chain.forgets = forgets;
    assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), PENDING);
    assert.equal(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), "This cause is already live.", "a new review looks first");
    const again = await w.launches.causeV5ConfirmCreate(intentId);
    const checked = await w.launches.causeV5ReconcileCreate(OWNER, NEW);
    assert.ok(again.ok && checked.ok);
    assert.deepEqual([again.routeId, checked.routeId, w.chain.launched.length, w.chain.launchSubmits], ["v5-8", "v5-8", 1, 1]);
  }
});

test("the landing counts its causes and organizers again once, when a launch is public", async () => {
  const w = wizard(), { intentId } = await review(w);
  assert.deepEqual(w.landing, []);
  assert.ok((await w.launches.causeV5ConfirmCreate(intentId)).ok);
  assert.deepEqual(w.landing, [{}]);
  await w.launches.causeV5ConfirmCreate(intentId); await w.launches.causeV5ReconcileCreate(OWNER, NEW);
  assert.deepEqual(w.landing, [{}], "a launch that is already public changes nothing");

  const lost = wizard(), sent = await review(lost);
  lost.chain.launch = "landed-unseen";
  await lost.launches.causeV5ConfirmCreate(sent.intentId);
  assert.deepEqual(lost.landing, [], "still being checked");
  assert.ok((await lost.launches.causeV5ReconcileCreate(OWNER, NEW)).ok);
  assert.deepEqual(lost.landing, [{}]);

  const failed = wizard(), refused = await review(failed);
  failed.chain.launch = "failed";
  await failed.launches.causeV5ConfirmCreate(refused.intentId);
  assert.deepEqual(failed.landing, []);
});

test("a launch nobody has seen stays checking until its envelope has expired, and only then can be reviewed again", async () => {
  const w = wizard();
  const { intentId } = await review(w);
  w.chain.launch = "lost";
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), PENDING);
  assert.equal(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), PENDING.slice("checking: ".length));
  w.chain.now += 140n;
  assert.equal(await errorOf(w.launches.causeV5ReconcileCreate(OWNER, NEW)), PENDING);
  w.chain.rpcDown = true; w.chain.now += 1_000n;
  assert.equal(await errorOf(w.launches.causeV5ReconcileCreate(OWNER, NEW)), PENDING);
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), PENDING);
  w.chain.rpcDown = false;
  w.chain.broken.add("cause_campaign_v2_drafts:read");
  for (const unread of [w.launches.causeV5ReconcileCreate(OWNER, NEW), w.launches.causeV5ConfirmCreate(intentId)])
    assert.equal(await errorOf(unread), "This launch could not be checked right now. Check it again in a moment.");
  w.chain.broken.clear();
  assert.equal(draft(w).status, "submitted", "what cannot be read decides nothing");
  assert.equal(await errorOf(w.launches.causeV5ReconcileCreate(OWNER, NEW)), FAILED);
  w.chain.launch = "ok";
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate((await review(w)).intentId)), "ok");
  assert.deepEqual([w.chain.launched.length, w.tables.cause_wallets.length], [1, 2], "the same draft keeps its one cause wallet");
});

test("a draft that was sent is settled first even when an upload put it back to editing", async () => {
  const w = wizard();
  const { intentId } = await review(w);
  w.chain.launch = "landed-unseen";
  await w.launches.causeV5ConfirmCreate(intentId);
  draft(w).status = "media_uploaded";
  assert.notEqual(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), "ok");
  assert.equal(w.chain.launchSubmits, 1);
});

test("two launches at once: the one that lost its place asks for one more review, and the saved files can wait", async () => {
  const w = wizard();
  w.chain.raced = true;
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate((await review(w)).intentId)), FAILED);
  assert.equal(draft(w).status, "failed");
  w.chain.raced = false;
  w.chain.broken.add("cause_campaign_v2_drafts:read");
  assert.match(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), /could not be launched/);
  w.chain.broken.clear();
  const [first, second] = [await review(w), await review(w)];
  assert.equal(first.metadataHash, second.metadataHash);
  const answers = await Promise.all([w.launches.causeV5ConfirmCreate(first.intentId), w.launches.causeV5ConfirmCreate(second.intentId)]);
  assert.equal(answers.filter(answer => answer.ok).length, 1);
  assert.deepEqual([w.chain.launched.length, w.chain.launchSubmits], [1, 2]);
});

test("a review is dropped when the draft, the wallet or the account behind it changed", async () => {
  const w = wizard();
  const { intentId } = await review(w);
  draft(w).metadata_hash = sha256("other").toString("hex");
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), "Cause launch details changed. Review the launch again.");
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(randomUUID())), "Cause launch details changed. Review the launch again.");
  w.viewer.ownerId = STRANGER; w.viewer.address = key(1).publicKey();
  assert.equal(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), "Your account changed. Refresh and try again.");
  w.viewer.signedIn = false;
  assert.equal(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), "Sign in");
  assert.equal(w.chain.launchSubmits, 0);
});

test("who may launch: the switch's creators, a checked identity or the Testnet waiver, and a wallet only its own key can move", async () => {
  const refusals: Array<[Setup, (w: World) => void, RegExp]> = [
    [{ creators: STRANGER }, () => {}, /not available for your account/],
    [{ phase: "off" }, () => {}, /not available for your account/],
    [{ kyc: "none" }, () => {}, /identity check/],
    [{ waiver: false }, () => {}, /identity check/],
    [{}, w => { w.chain.otherSigners = [{ key: key(9).publicKey(), weight: 1 }]; }, /can't run a cause yet/],
    [{}, w => { w.chain.masterWeight = 0; }, /can't run a cause yet/],
    [{}, w => { w.chain.horizonDown = true; }, /could not be launched right now/],
    [{}, w => { w.chain.usernameHolder = key(9).publicKey(); }, /username on this cause/],
    [{ attestorSecret: key(9).secret() }, () => {}, /could not be launched right now/],
  ];
  for (const [setup, change, expected] of refusals) {
    const w = wizard(setup);
    change(w);
    assert.match(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), expected);
    // An account with a cause wallet cannot be deleted, so a refused launch leaves none behind.
    assert.deepEqual([w.intents.size, w.tables.cause_wallets.length, draft(w).metadata_hash], [0, 1, null]);
  }
  const checked = wizard({ kyc: "approved", phase: "default", creators: "" });
  assert.equal(await errorOf(checked.launches.causeV5ConfirmCreate((await review(checked)).intentId)), "ok");
  assert.equal(checked.chain.launched[0].kyc_waived, false, "a real check is not recorded as a waiver");
});

test("a server key that cannot sign is named in the log by its reason, never by its value, and spaces around the right key are fine", async () => {
  const other = key(9);
  for (const [attestorSecret, reason] of [["", "is missing"], [" ", "is missing"], ["not a key", "is not a Stellar secret key"], [other.secret(), "belongs to " + other.publicKey()]]) {
    const w = wizard({ attestorSecret });
    assert.match(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), /could not be launched right now/);
    assert.ok(w.calls.some(call => call.includes(reason)), reason);
    assert.ok(!w.calls.some(call => attestorSecret.trim() && call.includes(attestorSecret)), "the secret never reaches the log");
    assert.equal(w.tables.cause_wallets.length, 1);
  }
  const spaced = wizard({ attestorSecret: ATTESTOR.secret() + "\n" });
  assert.equal(await errorOf(spaced.launches.causeV5ConfirmCreate((await review(spaced)).intentId)), "ok");
});

test("too many reviews in an hour is said as it is, with nothing launched", async () => {
  const w = wizard();
  w.chain.broken.add("reviews:limit");
  assert.equal(await errorOf(w.launches.causeV5PrepareCreate(OWNER, NEW)), TOO_MANY_REVIEWS);
  assert.equal(w.chain.launched.length, 0);
});

test("a wallet that stopped answering to its own key alone after the review launches nothing", async () => {
  for (const change of [(w: World) => { w.chain.masterWeight = 0; }, (w: World) => { w.chain.horizonDown = true; }]) {
    const w = wizard();
    const { intentId } = await review(w);
    change(w);
    assert.notEqual(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), "ok");
    assert.deepEqual([w.chain.launched.length, draft(w).status, draft(w).transaction_hash], [0, "prepared", null]);
  }
});

test("asking about a launch that was never sent makes nothing, and a first Confirm still running is not called over", async () => {
  const w = wizard();
  assert.equal(await errorOf(w.launches.causeV5ReconcileCreate(OWNER, NEW)), "There is no pending cause launch to check.");
  assert.equal(w.tables.cause_wallets.length, 1);
  const { intentId } = await review(w);
  w.intents.get(intentId)!.consumed = true;
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), PENDING.replace("checking: ", ""));
  w.chain.now += 150n;
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), "There is no pending cause launch to check.");
});

test("the page carries the organizer's budget, the NGO they named and the public files, and leaves out what is not one", async () => {
  const budget = [{ item: "Storybooks", qty: 100, unitCents: 500 }], partner = { name: "Malaya Reads", line: "", website: "https://malayareads.org", logo: "" };
  const w = wizard({}, { budget, partner });
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate((await review(w)).intentId)), "ok");
  const page = (await w.views.publicCauseV5(8n))?.page;
  assert.deepEqual([page?.budget, page?.partner, page?.helpsProofs], [budget, partner, []]);
  const campaign = parseCauseV5Campaign(w.chain.launched[0]);
  const pageOf = (change: Row) => w.pages.causeV5PageOf(campaign, { draftId: NEW, campaignId: "8", metadataHash: campaign.metadataHash, media: [],
    metadataJson: JSON.stringify({ ...JSON.parse(String(draft(w).metadata_json)), ...change }) } as unknown as Parameters<typeof w.pages.causeV5PageOf>[1]);
  const file = { url: "https://storage.isolated.invalid/letter.pdf", mimeType: "application/pdf", sizeBytes: 10, sha256: "ab" };
  assert.deepEqual(pageOf({ beneficiaryProofs: [file, { ...file, url: "javascript:alert(1)" }, { mimeType: "image/png" }, null, "x"] })?.helpsProofs, [{ url: file.url, mimeType: file.mimeType }]);
  const odd = pageOf({ budget: [{ item: "Books", qty: 1.5, unitCents: 500 }], partner: { ...partner, website: "http://malayareads.org" }, beneficiaryProofs: "none" });
  assert.deepEqual([odd?.budget, odd?.partner, odd?.helpsProofs, odd?.story], [[], null, [], STORY], "the rest of the page still shows");
});

test("the contract's own limits are checked here first, in bytes", async () => {
  const long = "Đây là câu chuyện về lớp học ở vùng cao, nơi sáu mươi em nhỏ dùng chung mười hai cuốn sách cũ. ".repeat(6).trim();
  const w = wizard({}, { story: long }, 7);
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate((await review(w)).intentId)), "ok");
  const cause = parseCauseV5Campaign(w.chain.launched[0]);
  assert.ok(Buffer.byteLength(cause.summary) <= 280 && long.startsWith(cause.summary) && !cause.summary.includes("\uFFFD"), "cut between characters");
  assert.equal((await w.views.publicCauseV5(8n))?.page?.story, long);
  for (const [form, expected] of [[{ recurring: true, stages: [{ title: "One", amountCents: 25_000, dueAt: "2027-02-20T00:00:00Z" }, { title: "Two", amountCents: 25_000, dueAt: "2027-02-25T00:00:00Z" }] }, /Recurring/],
    [{ fundingDeadline: "2027-01-16T08:05:00.000Z" }, /1–365 days/], [{ fundingDeadline: "2028-02-01T00:00:00.000Z" }, /1–365 days/], [{ title: "ộ".repeat(31) }, /too long/]] as const) {
    const refused = wizard({}, form);
    assert.match(await errorOf(refused.launches.causeV5PrepareCreate(OWNER, NEW)), expected);
    assert.equal(refused.tables.cause_wallets.length, 1, "no wallet is made for a cause that cannot launch");
  }
});

test("nothing moves when the network fee cannot be paid, and a lost page write is finished later", async () => {
  const w = wizard();
  w.chain.sponsorRefuses = true;
  assert.equal(await errorOf(w.launches.causeV5ConfirmCreate((await review(w)).intentId)), "sponsor limit");
  assert.equal(draft(w).status, "failed");
  w.chain.sponsorRefuses = false;
  const { intentId } = await review(w);
  const submitted = w.chain.launch;
  assert.equal(submitted, "ok");
  // The database stops answering right after the launch was sent.
  const push = w.chain.launched.push.bind(w.chain.launched);
  w.chain.launched.push = (...rows) => { w.chain.broken.add("cause_campaign_v2_drafts:update"); return push(...rows); };
  assert.match(await errorOf(w.launches.causeV5ConfirmCreate(intentId)), /^checking: Cause is live on Stellar/);
  w.chain.broken.clear();
  // No schedule finishes this one, so its page never promises donors a story in a few minutes.
  for (const seen of [await w.views.publicCauseV5(8n), await w.views.causeV5ToDonate(8n)]) {
    assert.ok(seen && seen !== "unread");
    assert.deepEqual([seen.routeId, seen.page, seen.storyUpdating], ["v5-8", null, undefined]);
  }
  const done = await w.launches.causeV5ReconcileCreate(OWNER, NEW);
  assert.ok(done.ok);
  assert.deepEqual([done.routeId, w.chain.launched.length], ["v5-8", 1]);
});

const catalog = async (w: World, query = "?offset=0&scope=browse") => {
  const response = await w.lists.GET(new Request(`https://salapi.app/api/public/cause-campaign-v5/catalog${query}`));
  return { status: response.status, edge: response.headers.get("Vercel-CDN-Cache-Control"), body: await response.json() as { ok: boolean; listed?: boolean; page?: { nextOffset: string | null; causes: Row[] } } };
};

test("an organizer's own list has every cause of theirs with its money, and costs anyone else no read on Stellar", async () => {
  const w = wizard();
  assert.ok((await w.launches.causeV5ConfirmCreate((await review(w)).intentId)).ok);
  const mine = await w.actions.causeV5OwnedCauses();
  assert.ok(mine.ok);
  assert.deepEqual(mine.rows.map(row => [row.routeId, row.state, row.photoUrl !== null]), [["v5-8", "Open", true], ["v5-7", "Open", false]], "newest first, and one without a readable page is still there");
  assert.deepEqual([mine.rows[1].withdrawableUnits, mine.rows[1].donatedUnits, mine.rows[1].withdrawnUnits, mine.rows[1].organizerFeeBps],
    [w.chain.donated.toString(), w.chain.donated.toString(), "0", 300]);
  // What Your causes sorts by and writes on its cards, from the contract itself (times in milliseconds).
  const launched = parseCauseV5Campaign(w.chain.launched[0]);
  assert.deepEqual([mine.rows[0].createdAt, mine.rows[0].category, mine.rows[0].donorCount, mine.rows[0].unlisted, mine.rows[0].poolUnits],
    [Number(launched.createdAt) * 1000, launched.category, 0, false, "0"]);
  for (const [state, withdrawable] of [["Ended", w.chain.donated], ["Refunding", 0n], ["Frozen", 0n], ["Closed", 0n]] as const) {
    w.chain.state = state;
    const read = await w.actions.causeV5OwnedCauses();
    assert.equal(read.ok && read.rows[1].withdrawableUnits, withdrawable.toString(), `${state}: only what the contract still pays out`);
    assert.equal(read.ok && read.rows[1].poolUnits, w.chain.donated.toString(), `${state}: what is still in the cause is the donors' or the organizer's`);
  }
  w.chain.state = "Open";

  // The newest withdrawal of each cause, while its money has not settled at the exchange.
  const saved = (id: string, index: number, change: Row) => w.tables.cause_v5_withdrawals.push({ id: `00000000-0000-4000-8000-00000000000${index}`, owner_id: OWNER, wallet_address: w.viewer.address,
    contract_id: draft(w).contract_id, campaign_id: id, withdrawal_index: index, gross_units: "157900000", arrive_units: "150000000", vault_units: "0", salapi_units: "3158000", organizer_units: "4742000",
    note: "First small withdrawal to check the address", first_to_address: true, practice: false, exchange: "other", destination: key(91).publicKey(), memo: "1", status: "forwarded", withdraw_hash: "a".repeat(64),
    withdraw_max_time: "1", withdrawn_at: "2027-01-15T08:00:00.000Z", forward_attempts: 1, forward_hash: "b".repeat(64), forward_sequence: "1", forward_max_time: "1", seen_at: null,
    created_at: `2027-01-1${index}T08:00:00.000Z`, ...change });
  const unsettled = async () => { const read = await w.actions.causeV5OwnedCauses(); assert.ok(read.ok); return read.rows.map(row => row.unsettled); };
  assert.deepEqual(await unsettled(), [null, null]);
  saved("7", 1, {});
  assert.deepEqual(await unsettled(), [null, { state: "sent", units: "150000000" }], "sent, and the organizer has not said that it arrived");
  w.tables.cause_v5_withdrawals[0].seen_at = "2027-01-16T08:00:00.000Z";
  saved("7", 2, { status: "held", arrive_units: "80000000", forward_hash: null });
  assert.deepEqual(await unsettled(), [null, { state: "not_sent", units: "80000000" }], "the newest one speaks for the cause");
  w.tables.cause_v5_withdrawals[1].status = "forwarding";
  assert.equal((await unsettled())[1]?.state, "checking");
  w.tables.cause_v5_withdrawals[1].status = "returning";
  assert.deepEqual(await unsettled(), [null, null], "it goes back to donors, so the organizer has nothing left to do");
  Object.assign(w.tables.cause_v5_withdrawals[1], { status: "forwarded", first_to_address: false });
  assert.deepEqual(await unsettled(), [null, null], "arrived");
  w.chain.broken.add("cause_v5_withdrawals:read");
  assert.deepEqual((await unsettled()).map(row => row?.state), ["unread", "unread"], "the causes are still listed, and nothing says that the money arrived");
  w.chain.broken.clear();

  // A report holds back what the server would refuse, by the same rules: under review the withdrawals, open the photos.
  const held = async () => { const read = await w.actions.causeV5OwnedCauses(); assert.ok(read.ok); return read.rows.map(row => row.held); };
  assert.deepEqual(await held(), [undefined, { withdraw: false, proof: false }], "v5-8 holds nothing: its reports are not even read");
  report(w, "under_review", "v5-7", BigInt(mine.rows[1].createdAt / 1000) - 1n);
  assert.deepEqual((await held())[1], { withdraw: false, proof: false }, "from before its launch: about another cause of that number");
  const open = report(w);
  assert.deepEqual((await held())[1], { withdraw: false, proof: false }, "nothing was withdrawn, so no photos wait");
  Object.assign(w.chain, { withdrawn: 10n * USD, count: 1 });
  assert.deepEqual((await held())[1], { withdraw: false, proof: true });
  open.status = "under_review";
  assert.deepEqual((await held())[1], { withdraw: true, proof: true });
  open.created_at = new Date(Number(w.chain.now - 23n * 86_400n) * 1000).toISOString();
  assert.deepEqual((await held())[1], { withdraw: true, proof: false }, "a report holds photos back for 23 days, and withdrawals until it is closed");
  w.chain.broken.add("cause_reports:read");
  assert.deepEqual(await held(), [undefined, "unread"], "the causes are still listed, and nothing says that their money is ready");
  w.chain.broken.clear();

  // More causes than one page of the contract, from other people: still both of this organizer's, each once.
  const [own] = w.chain.launched;
  for (let id = 9n; id <= 53n; id++) w.chain.launched.push({ ...own, id, config: { ...own.config as Row, creator: key(90).publicKey() } });
  const deep = await w.actions.causeV5OwnedCauses();
  assert.deepEqual(deep.ok && deep.rows.map(row => row.routeId), ["v5-8", "v5-7"]);

  w.chain.rpcDown = true;
  assert.deepEqual(await w.actions.causeV5OwnedCauses(), { ok: false, code: "unavailable" }, "never an empty list when it could not be read");
  w.chain.rpcDown = false;
  w.viewer.signedIn = false;
  assert.deepEqual(await w.actions.causeV5OwnedCauses(), { ok: false, code: "signed_out" });
  w.viewer.signedIn = true; w.viewer.ownerId = STRANGER; w.calls.length = 0;
  assert.deepEqual(await w.actions.causeV5OwnedCauses(), { ok: true, rows: [] });
  assert.ok(!w.calls.some(call => call.startsWith("read:")), "no read on Stellar");
  const off = wizard({ phase: "off" });
  off.calls.length = 0;
  assert.equal(await off.homeListsOwnCauses(OWNER), false);
  assert.deepEqual([await off.actions.causeV5OwnedCauses(), off.calls], [{ ok: true, rows: [] }, []], "off: nothing at all is read");
});

test("a launch whose page cannot be read yet goes to Manage, which can try again, and never back to an empty form", async () => {
  const live = async (cause: { creator: string } | null, wallet: { ok: boolean; address?: string }, id = "v5-8", older: Row = {}) => {
    const { default: Page } = appRequire({ stubs: {
      "next/navigation": { redirect: (to: string) => { throw new Error(`to ${to}`); } }, "@/lib/local-preview": { isLocalPreview: false },
      "@/components/screens/CauseCreateLiveScreen": { default: "Live" }, "@/lib/server/causeCampaignV2": { publicCauseV2Detail: async () => older },
      "@/lib/server/causeDeployments": { causeDeployment: () => ({}) }, "@/app/manage/_lib/organizer-server": { requireOrganizerSession: async () => wallet }, "@/lib/server/causeV5Views": { publicCauseV5: async () => cause },
    } })<{ default(props: { params: Promise<{ id: string }> }): Promise<{ type(props: unknown): Promise<{ type: unknown }>; props: unknown }> }>("@/app/create/live/[id]/page");
    return Page({ params: Promise.resolve({ id }) }).then(({ type, props }) => type(props)).then(screen => screen.type, (error: Error) => error.message);
  };
  const mine = { ok: true, address: ORGANIZER.publicKey() }, cause = { creator: mine.address, goalUnits: "5000000000", deadlineAt: 1_800_000_000_000, page: null };
  assert.deepEqual([await live(cause, mine), await live(null, mine), await live(cause, { ok: false }), await live(cause, { ok: true, address: key(90).publicKey() })],
    ["Live", "to /manage/v5-8", "to /manage/v5-8", "to /create"]);
  // The same for an earlier cause; one that does not exist still goes to Create.
  assert.deepEqual([await live(null, mine, "v3-9", { ok: false, unread: true }), await live(null, mine, "v3-9", { ok: false })], ["to /manage/v3-9", "to /create"]);
  // And Manage, with Stellar still not answering: its own "try again" screen, never a redirect back.
  const w = wizard();
  assert.ok((await w.launches.causeV5ConfirmCreate((await review(w)).intentId)).ok);
  w.chain.rpcDown = true;
  const manage = await w.manage("v5-8");
  assert.equal(typeof manage === "string" ? manage : manage.screen, "Unreadable");
});

test("the public catalog answers by the switch only: unlisted while off and in preview, the cards once it is default", async () => {
  const w = wizard({ phase: "default" });
  assert.ok((await w.launches.causeV5ConfirmCreate((await review(w)).intentId)).ok);
  const own = w.chain.launched[0];
  Object.assign(own, { donated: 25n * USD, donor_count: 2 });
  const page = await catalog(w);
  assert.deepEqual([page.status, page.body.listed, page.body.page?.nextOffset, page.edge?.startsWith("max-age=60")], [200, true, null, true]);
  // v5-7's page is not in the database here, so no card is made up for it.
  assert.deepEqual(page.body.page?.causes.map(({ id, title, creatorUsername, location, state, paused, goal, total, netTotal, donorCount, recurring }) =>
    ({ id, title, creatorUsername, location, state, paused, goal, total, netTotal, donorCount, recurring })),
    [{ id: "8", title: FORM.title, creatorUsername: "books_for_malaya", location: "Quezon City", state: "Funding", paused: false, goal: "5000000000", total: "250000000", netTotal: "250000000", donorCount: 2, recurring: false }]);
  const shown = async (change: Row, query?: string) => { Object.assign(own, { state: ["Open"], unlisted: false, frozen_at: null, donated: 25n * USD, refunded: 0n }, change); return (await catalog(w, query)).body.page?.causes.map(cause => cause.state); };
  assert.deepEqual([await shown({ unlisted: true }), await shown({ state: ["Frozen"], frozen_at: 1n }), await shown({ state: ["Ended"], donated: 0n }), await shown({ state: ["Refunding"] }), await shown({ state: ["Refunding"], refunded: 25n * USD }), await shown({ state: ["Paused"] })],
    [[], [], [], ["Refundable"], ["Closed"], ["Funding"]], "refunds are open until donors took back what was left");
  assert.deepEqual([await shown({ state: ["Paused"] }, "?offset=0"), await shown({ state: ["Ended"] }, "?offset=0"), await shown({ state: ["Refunding"] }, "?offset=0"), await shown({}, "?offset=0")], [[], [], [], ["Funding"]], "Home lists only what takes gifts now");

  // Pages follow the contract's ids, twenty at a time, with nothing twice and nothing skipped.
  for (let id = 9n; id <= 47n; id++) w.chain.launched.push({ ...own, id });
  const asked = async (offset: number) => { w.calls.length = 0; const { body } = await catalog(w, `?offset=${offset}&scope=browse`); return [body.page?.nextOffset, w.calls.filter(call => call === "read:campaigns").length]; };
  assert.deepEqual([await asked(0), await asked(20), await asked(40), await asked(60)], [["20", 1], ["40", 2], [null, 2], [null, 1]]);
  const ids = async (offset: number) => (await catalog(w, `?offset=${offset}&scope=browse`)).body.page?.causes.map(cause => cause.id);
  assert.deepEqual([await ids(0), await ids(20), await ids(40)], [[], ["8"], []], "a cause whose page is another cause's is left out");

  for (const query of ["?offset=-1", "?offset=1.5", "?offset=0&offset=20", "?scope=all", "?viewer=me", "?fresh=xyz"]) assert.equal((await catalog(w, query)).status, 400, query);
  assert.equal((await catalog(w, "?fresh=0a1b2c3d")).edge, null, "the tab that just gave is never answered from, or kept on, the edge");
  w.chain.rpcDown = true;
  const down = await catalog(w);
  assert.deepEqual([down.status, down.edge], [503, null]);
  for (const phase of ["off", "preview"]) {
    const unlisted = wizard({ phase });
    unlisted.calls.length = 0;
    const { status, body, edge } = await catalog(unlisted);
    assert.deepEqual([status, body.listed, body.page?.causes, edge, unlisted.calls], [200, false, [], "max-age=10, stale-while-revalidate=20", []], phase);
  }
});

test("a tip given with a donation is on its organizer's public list, named only when that donor chose it, while the cause is public", async () => {
  const w = wizard({ phase: "default" });
  assert.ok((await w.launches.causeV5ConfirmCreate((await review(w)).intentId)).ok);
  Object.assign(w.viewer, { address: DONOR.publicKey(), ownerId: GIVER });
  for (const [tipUsd, named] of [["2.50", true], ["1", false], ["0", true]] as const) {
    const gift = await w.gifts.causeV5PrepareGift({ routeId: "v5-8", amountUsd: "25", tipUsd });
    assert.ok(gift.ok && (await w.gifts.causeV5ConfirmGift(gift.intentId, named)).ok);
    w.chain.now += 60n;
  }
  // The organizer's own gift with a tip, as the contract would take it: it is nobody's thanks.
  const [first] = w.tables.cause_campaign_v2_operations.filter(row => row.action === "donate");
  w.tables.cause_campaign_v2_operations.push({ ...first, operation_id: "77777777-7777-4777-8777-777777777777", transaction_hash: "7".repeat(64), wallet_address: ORGANIZER.publicKey(), owner_id: OWNER });
  const tips = async (wallet = ORGANIZER.publicKey()) => (await w.load<typeof import("../lib/server/causeV5Tips.ts")>("lib/server/causeV5Tips.ts").readCauseV5Tips(wallet)).rows
    .map(row => [row.amount_units, row.organizer_units, row.show_username, { ...row.cause as Row }]).sort();
  const cause = { routeId: "v5-8", title: FORM.title };
  assert.deepEqual(await tips(), [["10000000", null, false, cause], ["25000000", null, true, cause]]);
  assert.deepEqual(await tips(DONOR.publicKey()), [], "someone else's page");
  // Hidden, the cause is on no public page; stopped, its tips go back to the donors.
  for (const change of [{ unlisted: true }, { unlisted: false, state: ["Frozen"], frozen_at: w.chain.now }]) {
    Object.assign(w.chain.launched[0], change);
    assert.deepEqual(await tips(), [], JSON.stringify(Object.keys(change)));
  }
});
