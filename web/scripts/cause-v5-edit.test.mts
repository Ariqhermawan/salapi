// The organizer changes the title, story, goal or cover of a running Cause v5, over the fake Stellar, database and photo
// store of scripts/cause-v5-world.mts. The text is on Stellar as a hash and in the app as JSON: donors read it only while
// the two agree, so these tests look at the donors' own page and lists after every step.
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import type { CauseV5ActionCode, CauseV5EditInput } from "../lib/cause-v5-view.ts";
import { code, DAYS_LATER, key, publish, sha256, STORY, STRANGER, USD, world, type World } from "./cause-v5-world.mts";

const TITLE = "Two hundred books for Malaya";
const NEW_STORY = "The boat now sails on Fridays, so we buy two hundred books in Manila instead of sixty and hand them out the same week.";
const prepare = (w: World, edit: CauseV5EditInput) => w.settings.causeV5PrepareEdit("v5-7", edit);
async function review(w: World, edit: CauseV5EditInput) {
  const ready = await prepare(w, edit);
  assert.ok(ready.ok, JSON.stringify(ready.ok ? null : ready.code));
  return ready.intentId;
}
const edit = async (w: World, change: CauseV5EditInput) => w.settings.causeV5ConfirmSetting(await review(w, change));
async function done(w: World, change: CauseV5EditInput) {
  const answer = await edit(w, change);
  assert.ok(answer.ok, JSON.stringify(answer.ok ? null : answer.code));
  return answer.view;
}
const refused = (w: World, change: CauseV5EditInput): Promise<"ok" | CauseV5ActionCode | undefined> => code(prepare(w, change));
const picture = async (width = 1200) => new File([new Uint8Array(await sharp({ create: { width, height: 800, channels: 3, background: "#2f7d4f" } }).jpeg().toBuffer())], "cover.jpg", { type: "image/jpeg" });
async function coverForm(photo: unknown = undefined) {
  const form = new FormData();
  form.set("routeId", "v5-7");
  form.set("photo", photo === undefined ? await picture() : photo as File);
  return form;
}
const operations = (w: World) => w.tables.cause_campaign_v2_operations.map(row => [row.action, row.status]);
const dropped = (w: World) => w.calls.filter(call => call.startsWith("revalidate:")).length;
/** Open to everybody, so the cause is in the public lists. */
const open = () => { const w = world({ phase: "default" }); return { w, ...publish(w) }; };
type Listed = { id: string; title: string; goal: string; coverSrc: string | null };
/** What donors see of the cause: its page, its card in the lists, and a shared link of it. */
async function donors(w: World) {
  const seen = await w.views.publicCauseV5(7n), listed = await (await w.lists.GET(new Request("https://salapi.app/api"))).json() as { page: { causes: Listed[] } };
  const card = listed.page.causes.find(cause => cause.id === "7"), shared = await w.card("v5-7");
  return { title: [seen?.title, card?.title, shared?.title], story: seen?.page?.story, goal: [seen?.goalUnits, card?.goal], photo: [seen?.page?.photos[0], card?.coverSrc, shared?.cover] };
}
const sameText = (w: World) => Buffer.from(w.chain.text.metadata_hash).toString("hex") === w.tables.cause_campaign_v2_drafts[0].metadata_hash;

test("a new title, story and goal are each one call on Stellar, and donors read them everywhere", async () => {
  const { w, row } = open(), before = JSON.parse(String(row.metadata_json)) as Record<string, unknown>;
  assert.equal((await w.views.publicCauseV5(7n))?.page?.story, STORY);
  const reviewed = await review(w, { title: `  ${TITLE} ` });
  assert.equal((await donors(w)).title[0], "Books for Barangay Malaya", "a review changes nothing");
  const answer = await w.settings.causeV5ConfirmSetting(reviewed);
  assert.ok(answer.ok);
  assert.deepEqual([answer.view.title, answer.view.settings.edit.story], [TITLE, STORY]);
  assert.equal(await code(w.settings.causeV5ConfirmSetting(reviewed)), "checking", "a review is used once");
  assert.equal((await done(w, { story: NEW_STORY })).settings.edit.story, NEW_STORY);
  assert.equal((await done(w, { goalUsd: "750.50" })).goalUnits, "7505000000");

  const seen = await donors(w);
  assert.deepEqual([seen.title, seen.story, seen.goal], [[TITLE, TITLE, TITLE], NEW_STORY, ["7505000000", "7505000000"]]);
  assert.deepEqual(operations(w), [["edit_metadata", "confirmed"], ["edit_metadata", "confirmed"], ["update_goal", "confirmed"]]);
  assert.deepEqual([w.chain.stepSubmits, dropped(w), w.landing.length], [3, 3, 3], "each drops the kept lists");
  const { title, story, summary, ...rest } = JSON.parse(String(row.metadata_json)) as Record<string, unknown>;
  assert.deepEqual([title, story, summary], [TITLE, NEW_STORY, w.chain.text.summary], "the short text of a shared link follows the story");
  assert.deepEqual(rest, Object.fromEntries(Object.entries(before).filter(([name]) => !["title", "story", "summary"].includes(name))), "nothing else changes");
});

test("a new cover replaces the old photo, and one that is not used is removed again", async () => {
  const { w, covers } = open(), [old] = covers();
  const ready = await w.settings.causeV5PrepareCover(await coverForm());
  assert.ok(ready.ok);
  assert.equal(covers().length, 2, "the old one stays until donors get the new one");
  const answer = await w.settings.causeV5ConfirmSetting(ready.intentId);
  assert.ok(answer.ok);
  const [cover, ...more] = covers(), { photo, story } = await donors(w);
  assert.deepEqual([more.length, cover === old, story], [0, false, STORY]);
  assert.ok(photo.every(url => url?.endsWith(cover)) && answer.view.photoUrl?.endsWith(cover), JSON.stringify(photo));

  // The review could not be saved, Confirm refused it, it failed on Stellar, or it is no photo: nothing is left behind and the cover stays.
  w.chain.broken.add("reviews:insert");
  assert.equal(await code(w.settings.causeV5PrepareCover(await coverForm())), "unavailable");
  w.chain.broken.clear();
  assert.deepEqual(covers(), [cover]);
  const late = await w.settings.causeV5PrepareCover(await coverForm());
  assert.ok(late.ok);
  w.chain.createdAt -= 900n;
  assert.equal(await code(w.settings.causeV5ConfirmSetting(late.intentId)), "edit_closed");
  assert.equal(await code(w.settings.causeV5PrepareCover(await coverForm())), "edit_closed");
  w.chain.createdAt += 900n; w.chain.step = "failed";
  const failed = await w.settings.causeV5PrepareCover(await coverForm());
  assert.ok(failed.ok);
  assert.equal(await code(w.settings.causeV5ConfirmSetting(failed.intentId)), "unavailable");
  w.chain.step = "ok";
  for (const photo of ["text", new File(["not a photo"], "a.jpg", { type: "image/jpeg" }), new File(["x"], "a.gif", { type: "image/gif" })])
    assert.equal(await code(w.settings.causeV5PrepareCover(await coverForm(photo))), "invalid_photos");
  assert.deepEqual(covers(), [cover]);
  // While nobody knows whether it landed, the photo stays: it may be the cover.
  w.chain.step = "lost";
  const lost = await w.settings.causeV5PrepareCover(await coverForm());
  assert.ok(lost.ok);
  assert.equal(await code(w.settings.causeV5ConfirmSetting(lost.intentId)), "checking");
  assert.equal(covers().length, 2);
  w.chain.now += 400n;
  assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "ok");
  assert.deepEqual(covers(), [cover]);
});

test("limits are those of Create, the title in bytes for the contract, and a goal never goes under what donors gave", async () => {
  const w = world();
  publish(w);
  const wrong: unknown[] = [{ title: "ab" }, { title: "a".repeat(91) }, { title: "ế".repeat(31) }, { title: "bad\u0007title" }, { title: 7 }, { story: "short" }, { story: "a".repeat(1501) },
    { goalUsd: "99.99" }, { goalUsd: "0.99" }, { goalUsd: "-5" }, { goalUsd: "1e9" }, { goalUsd: "100.005" }, { goalUsd: 500 }, { title: TITLE, goalUsd: "600" }, { category: "Health" }, {}, null, "title"];
  for (const input of wrong) assert.equal(await refused(w, input as CauseV5EditInput), "invalid_edit", JSON.stringify(input));
  for (const same of [{ title: "Books for Barangay Malaya" }, { story: STORY }, { goalUsd: "500" }]) assert.equal(await refused(w, same), "expired", "nothing to change");
  assert.equal(w.intents.size + w.chain.stepSubmits, 0);
  assert.equal((await done(w, { goalUsd: "100" })).goalUnits, String(100n * USD), "exactly what was given is allowed");
  assert.equal((await done(w, { title: "ế".repeat(30) })).title, "ế".repeat(30));
  // The longest story, in letters of three bytes: its summary still fits the contract.
  const long = "ế".repeat(1500);
  assert.equal((await done(w, { story: long })).settings.edit.story, long);
  // A donation that arrives between the review and Confirm counts too.
  const reviewed = await review(w, { goalUsd: "150" });
  w.chain.donated = 200n * USD;
  const answer = await w.settings.causeV5ConfirmSetting(reviewed);
  assert.ok(!answer.ok);
  assert.deepEqual([answer.code, answer.view?.donatedUnits, w.chain.goal], ["invalid_edit", String(200n * USD), 100n * USD]);
});

test("only the organizer edits, in the first 15 minutes, while the cause still takes donations or is paused", async () => {
  const each: CauseV5EditInput[] = [{ title: TITLE }, { goalUsd: "900" }];
  for (const change of each) {
    const other = world({ owner: STRANGER, address: key(9).publicKey() }), passkey = world({ custody: "turnkey" }), out = world(), off = world({ phase: "off" });
    for (const w of [other, passkey, out, off]) publish(w);
    out.viewer.signedIn = false;
    assert.deepEqual(await Promise.all([other, passkey, out, off].map(w => refused(w, change))), ["not_owner", "passkey_wallet", "signed_out", "not_found"]);

    const w = world();
    publish(w);
    w.chain.createdAt = w.chain.now - 899n;
    assert.ok((await w.views.readOrganizerCause("v5-7").then(w.views.organizerCauseV5View)).settings.edit.can.allowed);
    const reviewed = await review(w, change);
    w.chain.now += 1n;
    const answer = await w.settings.causeV5ConfirmSetting(reviewed);
    assert.ok(!answer.ok);
    assert.deepEqual([answer.code, answer.view?.settings.edit.can, answer.view?.settings.edit.closesAt], ["edit_closed", { allowed: false, reason: "edit_closed" }, Number(w.chain.now) * 1000]);
    assert.equal(await refused(w, change), "edit_closed");
    w.chain.now -= 100n;
    for (const [state, frozenAt, answer] of [["Paused", null, "ok"], ["Ended", null, "ended"], ["Refunding", null, "ended"], ["Frozen", w.chain.now, "frozen"], ["Closed", w.chain.now, "frozen"]] as const) {
      Object.assign(w.chain, { state, frozenAt });
      assert.equal(await refused(w, change), answer, state);
    }
    assert.equal(w.chain.stepSubmits, 0);
  }
  // Somebody else's review is not theirs to confirm.
  const w = world();
  publish(w);
  const reviewed = await review(w, { title: TITLE });
  Object.assign(w.viewer, { ownerId: STRANGER, address: key(9).publicKey() });
  assert.equal(await code(w.settings.causeV5ConfirmSetting(reviewed)), "expired");
});

test("a text that could not be saved after Stellar took it is saved on the next look, never sent again, and holds other changes back", async () => {
  const { w } = open();
  const reviewed = await review(w, { title: TITLE });
  w.chain.broken.add("cause_campaign_v2_drafts:update");
  const answer = await w.settings.causeV5ConfirmSetting(reviewed);
  assert.ok(!answer.ok);
  assert.deepEqual([answer.code, answer.view?.settings.edit.story, sameText(w), dropped(w)], ["checking", null, false, 0], "an unread story is never shown as empty");
  // Also long after the transaction could have expired: donors do not read this text yet.
  w.chain.now += 400n;
  for (const other of [{ goalUsd: "900" }, { story: NEW_STORY }]) assert.equal(await refused(w, other), "checking");
  assert.equal(await code(w.settings.causeV5PrepareSetting("v5-7", "hide")), "checking");
  assert.deepEqual(operations(w), [["edit_metadata", "submitting"]]);
  // The 15 minutes are over by now, and what Stellar took is served all the same.
  w.chain.now += 900n;
  w.chain.broken.clear();
  const told = await w.settings.causeV5CheckSetting("v5-7");
  assert.ok(told.ok);
  assert.deepEqual([told.view.title, told.view.settings.edit.story, sameText(w), w.chain.stepSubmits, dropped(w)], [TITLE, STORY, true, 1, 1]);
  assert.deepEqual([operations(w), (await donors(w)).title], [[["edit_metadata", "confirmed"]], [TITLE, TITLE, TITLE]]);
});

test("a node that is a ledger behind does not get the new text early", async () => {
  const w = world();
  publish(w);
  const reviewed = await review(w, { story: NEW_STORY });
  // Every read of the next Confirm still sees the old text, also after the edit landed.
  w.chain.before = w.chain.text; w.chain.staleText = 6;
  assert.equal(await code(w.settings.causeV5ConfirmSetting(reviewed)), "checking");
  assert.equal(sameText(w), false);
  w.chain.staleText = 0;
  const told = await w.settings.causeV5CheckSetting("v5-7");
  assert.ok(told.ok);
  assert.deepEqual([told.view.settings.edit.story, w.chain.stepSubmits], [NEW_STORY, 1]);
});

test("a node two edits behind does not end an edit whose text is not served yet", async () => {
  const { w } = open(), first = w.chain.text;
  await done(w, { title: TITLE });
  const reviewed = await review(w, { story: NEW_STORY });
  w.chain.broken.add("cause_campaign_v2_drafts:update");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(reviewed)), "checking");
  w.chain.broken.clear();
  Object.assign(w.chain, { before: first, staleText: 20 });
  assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "checking");
  assert.deepEqual([operations(w)[1], sameText(w)], [["edit_metadata", "submitting"], false]);
  w.chain.staleText = 0;
  assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "ok");
  assert.deepEqual([(await donors(w)).story, operations(w)[1], w.chain.stepSubmits], [NEW_STORY, ["edit_metadata", "confirmed"], 2]);
});

/** The cron's look at every open edit (app/api/cron/transaction-receipts). Nobody is signed in while it runs. */
async function schedule(w: World) {
  w.viewer.signedIn = false;
  try { return await w.load<typeof import("../lib/server/causeV5Operations.ts")>("lib/server/causeV5Operations.ts").serveLandedEdits(); }
  finally { w.viewer.signedIn = true; }
}
/** Stellar took this edit and the app could not save its text; the organizer then closed the app. */
async function unserved(change: CauseV5EditInput | "cover") {
  const made = open(), { w } = made;
  const ready = change === "cover" ? await w.settings.causeV5PrepareCover(await coverForm()) : await prepare(w, change);
  assert.ok(ready.ok);
  w.chain.broken.add("cause_campaign_v2_drafts:update");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(ready.intentId)), "checking");
  return made;
}
const storyShown = async (w: World) => { const seen = await w.views.publicCauseV5(7n); return [seen?.page?.story ?? null, seen?.storyUpdating ?? false]; };

test("a text that could not be saved is served by the schedule when the organizer never comes back, and nothing is sent again", async () => {
  for (const change of [{ title: TITLE }, { story: NEW_STORY }, "cover"] as const) {
    const { w, covers } = await unserved(change), [old] = covers();
    assert.deepEqual([await storyShown(w), (await w.views.causeV5ToDonate(7n) as { storyUpdating?: true }).storyUpdating], [[null, true], true], "donors are told the story is being updated");
    assert.deepEqual(await schedule(w), { ok: false, checked: 1, served: 0 }, "the database still fails: the next run tries again");
    assert.deepEqual([operations(w), sameText(w), dropped(w)], [[["edit_metadata", "submitting"]], false, 0]);
    // Days later, and long after the 15 minutes.
    w.chain.broken.clear(); w.chain.now += DAYS_LATER;
    assert.deepEqual(await schedule(w), { ok: true, checked: 1, served: 1 });
    const seen = await donors(w), title = typeof change === "object" && "title" in change ? TITLE : "Books for Barangay Malaya";
    assert.deepEqual([seen.title, seen.story, await storyShown(w)], [[title, title, title], change === "cover" || "title" in change ? STORY : NEW_STORY, [seen.story, false]]);
    assert.deepEqual([operations(w), sameText(w), w.chain.stepSubmits, dropped(w), w.landing.length], [[["edit_metadata", "confirmed"]], true, 1, 1, 1]);
    if (change === "cover") assert.deepEqual([covers().length, covers()[0] === old, seen.photo.every(url => url?.endsWith(covers()[0]))], [1, false, true], "the old photo goes only now");
    assert.deepEqual(await schedule(w), { ok: true, checked: 0, served: 0 }, "once");
    assert.ok((await w.settings.causeV5CheckSetting("v5-7")).ok, "and nothing holds the organizer back");
  }
});

test("a story is said to be on its way only when the published text is not the one on Stellar", async () => {
  const shown: Record<string, (row: Record<string, unknown>, w: World) => void> = {
    "nothing published": (_, w) => { w.tables.cause_campaign_v2_drafts.length = 0; },
    "a published row that is refused": row => { row.public_media = "none"; },
    "the text on Stellar, with fields missing": (row, w) => {
      row.metadata_json = JSON.stringify({ story: STORY });
      row.metadata_hash = sha256(String(row.metadata_json)).toString("hex");
      w.chain.text.metadata_hash = new Uint8Array(sha256(String(row.metadata_json)));
    },
    "a database that does not answer": (_, w) => { w.chain.broken.add("cause_campaign_v2_drafts:read"); },
  };
  for (const [what, change] of Object.entries(shown)) {
    const { w, row } = open();
    change(row, w);
    assert.deepEqual(await storyShown(w), [null, false], what);
  }
});

test("the schedule answers in time when a node never does, and the text is saved on the next run", async () => {
  const { w } = await unserved({ story: NEW_STORY });
  w.chain.broken.clear(); w.chain.broken.add("rpc:silent");
  assert.deepEqual(await schedule(w), { ok: false, checked: 1, served: 0 });
  w.chain.broken.clear();
  assert.deepEqual([await schedule(w), await storyShown(w), w.chain.stepSubmits], [{ ok: true, checked: 1, served: 1 }, [NEW_STORY, false], 1]);
});

test("the schedule saves only the text whose hash is on Stellar, on the row of the step's owner and the cause's creator", async () => {
  type Words = { edit: Record<string, unknown>; oldHash: string; newHash: string };
  const forged = { story: "A story nobody signed, long enough to pass every limit there is on a story." };
  const wrong: Record<string, (w: World, step: Record<string, unknown>, words: Words) => void> = {
    "other words under the hash on Stellar": (_, __, words) => { words.edit = forged; },
    "other words with their own hash": (w, _, words) => {
      words.edit = forged;
      words.newHash = sha256(JSON.stringify({ ...JSON.parse(String(w.tables.cause_campaign_v2_drafts[0].metadata_json)) as object, ...forged })).toString("hex");
    },
    "a node that does not have the edit yet": w => { w.chain.before = { ...w.chain.before }; w.chain.staleText = 99; },
    "a step of somebody else's": (_, step) => { step.owner_id = STRANGER; },
    "a cause of another creator on Stellar": w => { w.chain.creator = key(9).publicKey(); },
  };
  for (const [what, change] of Object.entries(wrong)) {
    const { w, row } = await unserved({ story: NEW_STORY }), step = w.tables.cause_campaign_v2_operations[0];
    w.chain.broken.clear();
    change(w, step, (step.payload as { words: Words }).words);
    const before = structuredClone(row);
    assert.deepEqual(await schedule(w), { ok: false, checked: 1, served: 0 }, what);
    assert.deepEqual([row, step.status, w.chain.stepSubmits], [before, "submitting", 1], what);
    w.chain.staleText = 0;
    assert.deepEqual(await storyShown(w), [null, true], `${what}: donors never see it`);
  }
});

test("the schedule closes an edit that never landed while Stellar can still say so, and removes only its own unused photo", async () => {
  const unlanded = async (outcome: "lost" | "late") => {
    const made = open(), { w } = made;
    const ready = await w.settings.causeV5PrepareCover(await coverForm());
    assert.ok(ready.ok);
    w.chain.step = outcome;
    assert.equal(await code(w.settings.causeV5ConfirmSetting(ready.intentId)), "checking");
    return { ...made, before: structuredClone(made.row), old: String((made.row.public_media as { path: string }[])[0].path) };
  };
  const nothing = { ok: true, checked: 1, served: 0 };
  for (const outcome of ["lost", "late"] as const) {
    const { w, row, covers, before } = await unlanded(outcome), kept = covers();
    assert.deepEqual([await schedule(w), operations(w), covers()], [nothing, [["edit_metadata", "submitting"]], kept], "it may still land: nothing is closed or removed");
    w.chain.now += 400n;
    assert.deepEqual([await schedule(w), operations(w), covers()], [nothing, [["edit_metadata", "failed"]], kept.slice(0, 1)]);
    assert.deepEqual([row, w.chain.stepSubmits, dropped(w), await schedule(w)], [before, 1, 0, { ...nothing, checked: 0 }], "the page is as it was, and no later run looks again");
    assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "ok", "the organizer reads the cause as it is");
  }
  const forgotten = await unlanded("lost"), photos = forgotten.covers();
  forgotten.w.chain.now += DAYS_LATER;
  assert.deepEqual([await schedule(forgotten.w), operations(forgotten.w), forgotten.covers()], [nothing, [["edit_metadata", "submitting"]], photos], "no node can say any more: it is not guessed");

  const wrong: Record<string, (step: Record<string, unknown>, cover: { path: string }, old: string) => void> = {
    "the photo donors see": (_, cover, old) => { cover.path = old; },
    "a step of somebody else's": step => { step.owner_id = STRANGER; },
    "a step of another wallet": step => { step.wallet_address = key(9).publicKey(); },
  };
  for (const [what, change] of Object.entries(wrong)) {
    const { w, covers, old } = await unlanded("lost"), [step] = w.tables.cause_campaign_v2_operations, kept = covers();
    change(step, (step.payload as { words: { edit: { cover: { path: string } } } }).words.edit.cover, old);
    w.chain.now += 400n;
    await schedule(w);
    assert.deepEqual(covers(), kept, `${what}: no photo is removed`);
  }
});

test("nobody's visit saves a text, and one bad or foreign record keeps the schedule from no other", async () => {
  const { w } = await unserved({ story: NEW_STORY });
  w.chain.broken.clear();
  const before = structuredClone(w.tables);
  for (const visitor of [{ signedIn: false }, { signedIn: true, ownerId: STRANGER, address: key(9).publicKey() }]) {
    Object.assign(w.viewer, visitor);
    assert.deepEqual(await storyShown(w), [null, true]);
    await w.donorPage("v5-7"); await w.donatePage("v5-7"); await donors(w);
    assert.equal(await w.pages.causeV5Metadata(String(w.tables.cause_campaign_v2_drafts[0].draft_id)), null);
    assert.notEqual(await code(w.settings.causeV5CheckSetting("v5-7")), "ok");
    assert.notEqual(await refused(w, { story: NEW_STORY }), "ok");
  }
  assert.deepEqual(w.tables, before, "reading writes nothing");
  const [step] = w.tables.cause_campaign_v2_operations;
  // A v3 edit is saved in the same table with other fields, and a record that can't be read is only its own problem.
  w.tables.cause_campaign_v2_operations.push({ ...step, operation_id: "v3", contract_id: `C${"A".repeat(55)}`, payload: { metadataJson: "{}" } }, { ...step, operation_id: "bad", payload: {} });
  assert.deepEqual(await schedule(w), { ok: false, checked: 2, served: 1 });
  assert.deepEqual([operations(w).map(([, status]) => status), await storyShown(w)], [["confirmed", "submitting", "submitting"], [NEW_STORY, false]]);

  const off = world({ phase: "off" });
  publish(off);
  assert.deepEqual([await schedule(off), off.calls], [{ ok: true, checked: 0, served: 0 }, []], "nothing is read while the switch is off");
  const down = world();
  publish(down);
  down.chain.broken.add("cause_campaign_v2_operations:read");
  assert.equal((await schedule(down)).ok, false, "a list that can't be read is not an empty one");
});

test("an edit nobody saw land is looked up, and one that was lost changed nothing", async () => {
  for (const change of [{ title: TITLE }, { goalUsd: "900" }]) {
    const w = world();
    publish(w);
    Object.assign(w.chain, { step: "landed-unseen", forgets: "all" });
    assert.equal(await code(edit(w, change)), "checking");
    assert.equal(await refused(w, { story: NEW_STORY }), "checking");
    // Days later only Horizon still knows its hash.
    w.chain.now += DAYS_LATER;
    assert.equal(await code(w.settings.causeV5CheckSetting("v5-7")), "ok");
    assert.deepEqual([operations(w)[0][1], w.chain.stepSubmits, sameText(w)], ["confirmed", 1, true]);

    const gone = world();
    publish(gone);
    gone.chain.step = "lost";
    assert.equal(await code(edit(gone, change)), "checking");
    gone.chain.now += 400n;
    const told = await gone.settings.causeV5CheckSetting("v5-7");
    assert.ok(told.ok);
    assert.deepEqual([told.view.title, told.view.goalUnits, operations(gone)[0][1], sameText(gone)], ["Books for Barangay Malaya", String(500n * USD), "failed", true]);
    gone.chain.step = "ok";
    assert.equal(await code(edit(gone, change)), "ok");
  }
});

test("an edit reviewed on an older text is not sent, and a published text that is not the one on Stellar is not edited", async () => {
  const { w } = open();
  const twice = [await review(w, { title: TITLE }), await review(w, { story: NEW_STORY })];
  assert.equal(await code(w.settings.causeV5ConfirmSetting(twice[0])), "ok");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(twice[1])), "expired");
  assert.deepEqual([w.chain.stepSubmits, (await donors(w)).story], [1, STORY]);

  const odd = world(), { row } = publish(odd), json = `${String(row.metadata_json)} `;
  Object.assign(row, { metadata_json: json, metadata_hash: sha256(json).toString("hex") });
  assert.equal(await refused(odd, { title: TITLE }), "unavailable");
  assert.equal(await code(odd.settings.causeV5PrepareCover(await coverForm())), "unavailable");
  assert.equal(await code(edit(odd, { goalUsd: "900" })), "ok", "the goal is Stellar's alone");
});

test("the review and the saved step hold only what changes, and nothing is sent without that record", async () => {
  const w = world();
  publish(w);
  const long = "ế".repeat(500), reviewed = await review(w, { story: long });
  assert.ok(JSON.stringify(w.intents.get(reviewed)!.payload).length < 6_000);
  w.chain.broken.add("cause_campaign_v2_operations:insert");
  assert.equal(await code(w.settings.causeV5ConfirmSetting(reviewed)), "unavailable");
  assert.equal(w.chain.stepSubmits, 0);
  w.chain.broken.clear();
  await done(w, { story: long });
  const { words } = w.tables.cause_campaign_v2_operations[0].payload as { words: Record<string, unknown> };
  assert.deepEqual(Object.keys(words).sort(), ["edit", "newHash", "oldHash"]);
});

test("what asks for no session is called only from a saved step, and the save only where the hash was just read on Stellar", () => {
  const web = new URL("../", import.meta.url);
  const callers = (name: RegExp) => ["app", "components", "lib"].flatMap(folder => readdirSync(new URL(`${folder}/`, web), { recursive: true, encoding: "utf8" }).map(file => `${folder}/${file.replaceAll("\\", "/")}`))
    .filter(file => /\.tsx?$/.test(file) && name.test(readFileSync(new URL(file, web), "utf8"))).sort();
  assert.deepEqual(callers(/saveLandedCauseMetadata/), ["lib/server/causeV1Drafts.ts", "lib/server/causeV5Edit.ts"]);
  assert.deepEqual(callers(/discardStepCover/), ["lib/server/causeV1Drafts.ts", "lib/server/causeV5Operations.ts"]);
});

test("the contract this mirrors still refuses an edit only outside Open and Paused, and still counts bytes", () => {
  const source = readFileSync(new URL("../../contracts/cause-campaign-v5/src/lib.rs", import.meta.url), "utf8");
  for (const name of ["edit_metadata", "update_goal"]) assert.match(source.slice(source.indexOf(`pub fn ${name}(`)).slice(0, 900), /require_auth\(\)[\s\S]*require_open\(/, name);
});
