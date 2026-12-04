import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import { causeSummaryText, validateCause, type CausePack } from "./seed/cause-pack.ts";
import { createSwitchableSeedIdentity, type SeedActor } from "./seed/identity.ts";
import { readOnlySupabase } from "./seed/read-only-supabase.ts";
import * as H from "./seed/history.ts";
import { createSeedRuntime, planCause, simulatedCampaignRecord } from "./seed-cause-v2.mts";
import { imageFacts, imageReport, parseHistoryArgs } from "./seed-cause-history.mts";

const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as CausePack;
const plan = JSON.parse(readFileSync(new URL("./seed/history-plan.json", import.meta.url), "utf8")) as H.HistoryPlan;
const copy = () => structuredClone(plan);
const site = "https://salapi.app";
const v2 = "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z";
const xlmSac = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const T0 = Math.floor(Date.parse("2026-12-08T02:00:00Z") / 1000); // 09:00 in Jakarta
const MIN = 60, HOUR = 3_600, DAY = 86_400;
const canary = plan.causes.find(cause => cause.wave === "canary")!;
const waveA = plan.causes.filter(cause => cause.wave === "A");

/** Testnet balances of the 50 synthetic accounts on 2026-12-04 (public Horizon data, whole XLM). */
const BALANCES: Record<string, number> = { adityapratama: 10018, adrianlim: 9212, angelamercado: 7495, armanhidayat: 7912, ayuanggraini: 4608,
  bagassetiawan: 8310, beatrizocampo: 5810, biancacruz: 7079, bimasantoso: 9918, camillenavarro: 632, carlovaldez: 5880, citrahandayani: 6056,
  clarissetorres: 1278, danicavillanueva: 8758, dewikurnia: 994, dimasprakoso: 4424, donisaputra: 8113, ekofirmanto: 4458, enzocastillo: 9221,
  fajarnugraha: 8064, francissantiago: 3550, gabrielflores: 4349, galihramadhan: 8821, intanlestari: 5682, isabelmendoza: 3125, joaquinrivera: 4016,
  laraspuspita: 4864, lorenzosantos: 2542, marcodelacruz: 2904, maureenfernandez: 5799, melatianindya: 9967, migueldominguez: 677, mikaelareyes: 6537,
  nadiapermata: 5056, nathanielgarcia: 6207, nikensafitri: 2189, ninacabrera: 8553, paologutierrez: 4723, patriciaaquino: 5710, putriamelia: 9986,
  rafaelbautista: 2753, rafiwicaksono: 5053, rezafirmansyah: 8337, rizkymaulana: 6579, sintamaharani: 8347, sofiaramos: 800, taniaoktavia: 3812,
  trishasalazar: 691, vinaaprilia: 8130, yogapratama: 5436 };

// ── The plan ───────────────────────────────────────────────────────────────────────────────────────────
test("the committed plan is valid: 6 one-time causes, one per seed organizer, donors, raters with comments and follows", () => {
  assert.deepEqual(H.validateHistoryPlan(plan, pack), []);
  assert.equal(plan.causes.length, 6);
  assert.deepEqual(plan.causes.map(cause => cause.organizer).sort(), [...H.SEED_ORGANIZERS].sort());
  assert.deepEqual(plan.causes.map(cause => cause.slug).sort(), ["bandung-home-compost", "bentre-rainwater-jars", "gialam-ceramics-studio",
    "gianyar-dog-sterilisation", "mandaue-rescued-cats", "surabaya-river-cleanup"]);
  for (const cause of plan.causes) assert.equal(pack.causes.find(item => item.slug === cause.slug)!.recurring, false);
  assert.equal(plan.causes.reduce((sum, cause) => sum + cause.donors.length + 1, 0), 76);
  assert.equal(plan.causes.reduce((sum, cause) => sum + cause.raters.length, 0), 18);
  assert.equal(plan.follows.length, 75);
  const stars = plan.causes.flatMap(cause => cause.raters.map(rater => rater.stars));
  assert.ok(stars.includes(3) && stars.includes(4) && stars.includes(5), "ratings are varied, not all 5★");
  assert.equal(H.planAccounts(plan).length, 50, "every synthetic account takes part");
  assert.equal(canary.slug, "surabaya-river-cleanup");
});

test("plan rules: self-donation, raters, closer, comments, follows and photos are checked", () => {
  const expectProblem = (mutate: (p: H.HistoryPlan) => void, pattern: RegExp) => {
    const p = copy(); mutate(p);
    const problems = H.validateHistoryPlan(p, pack);
    assert.ok(problems.some(problem => pattern.test(problem)), `expected ${pattern} in ${JSON.stringify(problems)}`);
  };
  expectProblem(p => p.causes[0].donors.push({ username: p.causes[0].organizer, usd: "10", show: true }), /organizer and cannot donate/);
  expectProblem(p => { p.causes[0].raters[0].username = "trishasalazar"; }, /should follow|rates|rater/);
  expectProblem(p => { p.causes[0].raters[0].username = p.causes[0].closer.username; }, /closer cannot be a rater/);
  expectProblem(p => { p.causes[0].raters.pop(); }, /exactly three raters/);
  expectProblem(p => { p.causes[0].raters[0].stars = 6; }, /stars must be 1-5/);
  expectProblem(p => { p.causes[0].raters[0].comment = "x".repeat(281); }, /refused by the app \(long\)/);
  expectProblem(p => { p.causes[0].raters[0].comment = "Great, see salapi.app for more"; }, /refused by the app \(link\)/);
  expectProblem(p => { p.causes[0].raters[0].comment = "Nice <b>work</b>"; }, /refused by the app/);
  expectProblem(p => { p.causes[0].closer.username = p.causes[0].organizer; }, /closer cannot be the organizer/);
  expectProblem(p => { p.causes[0].donors.push({ username: "adrianlim", usd: "400", show: true }); }, /already reach the goal|closer's share/);
  expectProblem(p => { p.causes[1].organizer = p.causes[0].organizer; }, /needs exactly one history cause/);
  expectProblem(p => { p.follows.push({ ...p.follows[0] }); }, /listed twice/);
  expectProblem(p => { p.follows.push({ organizer: "intanlestari", follower: "intanlestari", kind: "fan" }); }, /cannot follow itself/);
  expectProblem(p => { p.follows.push({ organizer: "intanlestari", follower: "trishasalazar", kind: "rater" }); }, /not a rater/);
  expectProblem(p => { for (const organizer of ["intanlestari", "rizkymaulana", "francissantiago", "angelamercado", "mikaelareyes"])
    if (!p.follows.some(f => f.organizer === organizer && f.follower === "sofiaramos")) p.follows.push({ organizer, follower: "sofiaramos", kind: "fan" });
    p.follows.push({ organizer: "ekofirmanto", follower: "sofiaramos", kind: "fan" }); }, /follows 6 organizers/);
  expectProblem(p => { p.causes[0].photos[2].file = "photos/surabaya-river-cleanup-3.jpg"; }, /photos must be history-photos/);
  expectProblem(p => { p.causes[0].photos[0].alt = "A scene."; }, /alt text/);
  expectProblem(p => { p.causes[0].proof.note = "x".repeat(201); }, /proof note must be 1-200 characters/);
  expectProblem(p => { p.causes[0].proof.note = ` ${p.causes[0].proof.note}`; }, /proof note must be 1-200 characters/);
  expectProblem(p => { p.causes[0].proof.note = `${p.causes[0].proof.note} Photo: AI concept image (Testnet example).`; }, /must not carry the AI-image label/);
  expectProblem(p => { (p as unknown as Record<string, unknown>).proofLabel = " Photo: AI concept image (Testnet example)."; }, /proofLabel is no longer used/);
  expectProblem(p => { p.causes[2].edits!.story![0].find = "this text is not in the story"; }, /must match exactly once/);
  expectProblem(p => { p.schedule.raterDonationMinutes = [20, 45, 200]; }, /schedule is invalid/);
  expectProblem(p => { p.dryRunCapture = { campaignId: "47", donor: "joaquinrivera", usd: "1.00" }; }, /must not name a live cause/);
});

test("proof notes are sent exactly as written: no label, 1-200 characters, each matching its story", () => {
  for (const cause of plan.causes) {
    const note = H.proofNote(cause);
    assert.equal(note, cause.proof.note, `${cause.slug}: nothing is appended`);
    assert.ok(note.length >= 1 && note.length <= 200, `${cause.slug}: ${note.length} characters`);
    assert.doesNotMatch(note, /AI concept image|Testnet example|Photo:/);
  }
  const notes = Object.fromEntries(plan.causes.map(cause => [cause.slug, cause.proof.note]));
  assert.match(notes["gialam-ceramics-studio"], /ordered and on the way/, "the shelves arrive about two weeks after close (story)");
  assert.match(notes["mandaue-rescued-cats"], /first of two vet visits .* is booked/, "the vet visits come later (story)");
  assert.match(notes["surabaya-river-cleanup"], /booked for the next eight Saturdays/, "no Saturday has passed yet");
  assert.doesNotMatch(notes["gianyar-dog-sterilisation"], /vaccines? (are|is) (bought|kept|stored)/, "the vet brings the vaccines (cold chain)");
});

test("narrator edits make the narrator match the organizer and keep every pack rule", () => {
  for (const cause of plan.causes) {
    const edited = H.historySeedCause(pack, cause);
    assert.deepEqual(validateCause({ ...edited, photos: undefined }), [], cause.slug);
    assert.deepEqual(edited.photos?.map(photo => photo.file), [1, 2, 3].map(n => `history-photos/${cause.slug}-${n}.jpg`));
  }
  const gianyar = H.historySeedCause(pack, plan.causes.find(cause => cause.slug === "gianyar-dog-sterilisation")!);
  assert.match(gianyar.story, /I lead the youth group of our banjar/);
  assert.doesNotMatch(gianyar.story, /I am a vet nurse/);
  assert.match(H.historySeedCause(pack, plan.causes.find(cause => cause.slug === "gialam-ceramics-studio")!).story, /potter from Pampanga/);
  const bentre = H.historySeedCause(pack, plan.causes.find(cause => cause.slug === "bentre-rainwater-jars")!);
  assert.match(bentre.story, /moving to Huế/);
  assert.notEqual(causeSummaryText(bentre.story), causeSummaryText(pack.causes.find(item => item.slug === "bentre-rainwater-jars")!.story),
    "the derived on-chain summary changes for bentre (harmless for a new cause)");
  assert.equal(pack.causes.find(item => item.slug === "gianyar-dog-sterilisation")!.story.includes("I am a vet nurse"), true, "the pack itself is unchanged");
});

// ── The live causes ────────────────────────────────────────────────────────────────────────────────────
test("every action on v2-42..v2-53 is refused, prepare-only captures included", () => {
  const kinds: H.HistoryAction[] = ["create-check", "donate", "capture", "end", "update_goal", "proof", "rate", "review", "release", "unlist", "read-write"];
  for (let id = 42; id <= 53; id++) for (const kind of kinds) {
    assert.throws(() => H.refuseLiveCampaign(String(id), kind), /12 live causes/);
    assert.throws(() => H.refuseLiveCampaign(BigInt(id), kind), /12 live causes/);
    assert.throws(() => H.refuseForeignCampaign(String(id), new Set([String(id)]), kind), /12 live causes/, "even if it were in the history set");
  }
  for (const id of ["41", "54", "31", "120"]) assert.doesNotThrow(() => H.refuseLiveCampaign(id, "donate"));
  assert.throws(() => H.refuseForeignCampaign("60", new Set(["61"]), "proof"), /not created by this history run/);
  assert.doesNotThrow(() => H.refuseForeignCampaign("61", new Set(["61"]), "proof"));
});

test("a history cause that somehow resolves to a live id is blocked at every step", () => {
  const chain = { [canary.slug]: { ...H.emptyChainState(), campaignId: "47", createdAt: T0, fundingClosedAt: T0 + HOUR, proofAt: T0 + DAY, approvedAt: T0 + 2 * DAY } };
  const steps = H.buildSteps({ plan, chain, follows: {}, now: T0 + 10 * DAY }).filter(step => step.slug === canary.slug && step.kind !== "follow");
  assert.ok(steps.length > 5);
  for (const step of steps) assert.equal(step.status, "blocked", step.id);
});

// ── Order, schedule and resume from chain state ────────────────────────────────────────────────────────
test("raters donate first, the closer last, in a stable order", () => {
  for (const cause of plan.causes) {
    const order = H.donationOrder(cause);
    assert.deepEqual(order.slice(0, 3).map(item => item.username).sort(), cause.raters.map(rater => rater.username).sort());
    assert.equal(order.at(-1)!.username, cause.closer.username);
    assert.equal(order.at(-1)!.role, "closer");
    assert.equal(order.length, cause.donors.length + 1);
    assert.deepEqual(H.donationOrder(cause), order, "deterministic");
  }
});

const noImageProblems = Object.fromEntries(plan.causes.map(cause => [cause.slug, { photos: [], proof: [] }]));
const statusOf = (steps: H.HistoryStep[], id: string) => steps.find(step => step.id === id)!;

test("only the canary can start; wave A waits for the canary's proof, a day after the canary started", () => {
  const steps = H.buildSteps({ plan, chain: {}, follows: {}, now: T0, imageProblems: noImageProblems });
  assert.equal(statusOf(steps, `${canary.slug}:create`).status, "due");
  for (const cause of waveA) assert.match(statusOf(steps, `${cause.slug}:create`).reason, /waits for wave canary's proof/);
  const created = { ...H.emptyChainState(), campaignId: "60", createdAt: T0, fundingClosedAt: T0 + 8 * HOUR, goalStroops: 1n, netTotalStroops: 1n };
  const beforeProof = H.buildSteps({ plan, chain: { [canary.slug]: created }, follows: {}, now: T0 + 2 * DAY, imageProblems: noImageProblems });
  for (const cause of waveA) assert.equal(statusOf(beforeProof, `${cause.slug}:create`).status, "waiting");
  const proved = { ...created, proofAt: T0 + 22 * HOUR };
  const after = H.buildSteps({ plan, chain: { [canary.slug]: proved }, follows: {}, now: T0 + 22 * HOUR, imageProblems: noImageProblems });
  const times = waveA.map(cause => statusOf(after, `${cause.slug}:create`).notBefore!);
  assert.ok(times.every(time => time >= T0 + DAY && time >= proved.proofAt + 20 * MIN), "a day after the canary began and after its proof");
  assert.ok(times.every((time, index) => index === 0 || time - times[index - 1] >= 30 * MIN), "spaced out");
});

test("the photo rule: a cause without its three photos and its proof image never starts, and proof waits for its image", () => {
  const problems = { ...noImageProblems, [canary.slug]: { photos: ["history-photos/surabaya-river-cleanup-2.jpg is missing"], proof: ["missing"] } };
  const steps = H.buildSteps({ plan, chain: {}, follows: {}, now: T0, imageProblems: problems });
  assert.equal(statusOf(steps, `${canary.slug}:create`).status, "blocked");
  const proofOnly = { ...noImageProblems, [canary.slug]: { photos: [], proof: ["history-photos/surabaya-river-cleanup-proof.jpg is missing"] } };
  assert.equal(statusOf(H.buildSteps({ plan, chain: {}, follows: {}, now: T0, imageProblems: proofOnly }), `${canary.slug}:create`).status, "blocked",
    "the proof image must exist before the cause starts");
  const closed = { ...H.emptyChainState(), campaignId: "60", createdAt: T0, fundingClosedAt: T0 + 8 * HOUR };
  const later = H.buildSteps({ plan, chain: { [canary.slug]: closed }, follows: {}, now: T0 + 2 * DAY, imageProblems: problems });
  assert.match(statusOf(later, `${canary.slug}:proof`).reason, /proof image not ready/);
});

test("donations: raters at their times, the others only after the raters, the closer only after everyone", () => {
  const order = H.donationOrder(canary);
  const raters = order.filter(item => item.role === "rater"), others = order.filter(item => item.role === "donor");
  const base = { ...H.emptyChainState(), campaignId: "60", createdAt: T0, goalStroops: 1_000n, netTotalStroops: 0n };
  let steps = H.buildSteps({ plan, chain: { [canary.slug]: base }, follows: {}, now: T0 + 19 * MIN });
  for (const rater of raters) assert.equal(statusOf(steps, `${canary.slug}:donate:${rater.username}`).status, "waiting");
  steps = H.buildSteps({ plan, chain: { [canary.slug]: base }, follows: {}, now: T0 + 3 * HOUR });
  for (const rater of raters) assert.equal(statusOf(steps, `${canary.slug}:donate:${rater.username}`).status, "due");
  for (const other of others) assert.equal(statusOf(steps, `${canary.slug}:donate:${other.username}`).reason, "raters give first");
  const ratersIn = { ...base, contributions: Object.fromEntries(raters.map(item => [item.username, 10n])) };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: ratersIn }, follows: {}, now: T0 + 3 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:donate:${others[0].username}`).status, "due");
  assert.equal(statusOf(steps, `${canary.slug}:donate:${canary.closer.username}`).reason, "the closer gives last");
  const othersIn = { ...ratersIn, contributions: { ...ratersIn.contributions, ...Object.fromEntries(others.map(item => [item.username, 10n])) } };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: othersIn }, follows: {}, now: T0 + 7 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:donate:${canary.closer.username}`).reason, "scheduled", "not before its time");
  steps = H.buildSteps({ plan, chain: { [canary.slug]: othersIn }, follows: {}, now: T0 + 8 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:donate:${canary.closer.username}`).status, "due");
  const skip = new Set([`${canary.slug}:donate:${others[0].username}`]);
  const allButOne = { ...ratersIn, contributions: { ...ratersIn.contributions, ...Object.fromEntries(others.slice(1).map(item => [item.username, 10n])) } };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: allButOne }, follows: {}, now: T0 + 8 * HOUR, skip });
  assert.equal(statusOf(steps, `${canary.slug}:donate:${others[0].username}`).status, "skipped");
  assert.equal(statusOf(steps, `${canary.slug}:donate:${canary.closer.username}`).status, "due", "a skipped donor no longer holds the closer");
});

test("after an early close the remaining donors are not needed, but a rater that missed it blocks the cause", () => {
  const raters = H.donationOrder(canary).filter(item => item.role === "rater");
  const closed = { ...H.emptyChainState(), campaignId: "60", createdAt: T0, fundingClosedAt: T0 + 5 * HOUR,
    contributions: Object.fromEntries(raters.map(item => [item.username, 10n])) };
  let steps = H.buildSteps({ plan, chain: { [canary.slug]: closed }, follows: {}, now: T0 + 6 * HOUR });
  const others = steps.filter(step => step.slug === canary.slug && step.kind === "donate" && step.donation!.role === "donor");
  assert.ok(others.every(step => step.status === "skipped"));
  assert.equal(statusOf(steps, `${canary.slug}:donate:${canary.closer.username}`).status, "done", "the close itself is done");
  const missing = { ...closed, contributions: { [raters[0].username]: 10n } };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: missing }, follows: {}, now: T0 + 6 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:donate:${raters[1].username}`).status, "blocked");
});

test("proof, ratings, comments, release and follows are anchored on chain times and stay inside the contract windows", () => {
  const raters = canary.raters.map(rater => rater.username);
  const closedAt = T0 + 8 * HOUR;
  const funded = { ...H.emptyChainState(), campaignId: "60", createdAt: T0, fundingClosedAt: closedAt, goalStroops: 1n, netTotalStroops: 1n,
    contributions: Object.fromEntries([...canary.donors.map(d => d.username), canary.closer.username].map(name => [name, 10n])) };
  let steps = H.buildSteps({ plan, chain: { [canary.slug]: funded }, follows: {}, now: closedAt + HOUR, imageProblems: noImageProblems });
  const proof = statusOf(steps, `${canary.slug}:proof`);
  assert.equal(proof.status, "waiting");
  assert.ok(proof.notBefore! >= closedAt + 16 * HOUR && proof.notBefore! < closedAt + 5 * DAY);
  assert.equal(proof.deadline, closedAt + 7 * DAY);
  steps = H.buildSteps({ plan, chain: { [canary.slug]: funded }, follows: {}, now: closedAt + 8 * DAY, imageProblems: noImageProblems });
  assert.match(statusOf(steps, `${canary.slug}:proof`).reason, /7-day proof window/);
  const proved = { ...funded, proofAt: closedAt + 17 * HOUR };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: proved }, follows: {}, now: proved.proofAt + 2 * HOUR });
  for (const name of raters) assert.equal(statusOf(steps, `${canary.slug}:rate:${name}`).status, "waiting");
  steps = H.buildSteps({ plan, chain: { [canary.slug]: proved }, follows: {}, now: proved.proofAt + 30 * HOUR });
  for (const name of raters) assert.equal(statusOf(steps, `${canary.slug}:rate:${name}`).status, "due");
  assert.ok(H.deadlineWarnings(H.buildSteps({ plan, chain: { [canary.slug]: proved }, follows: {}, now: proved.proofAt + 6 * DAY }), proved.proofAt + 6 * DAY)
    .some(line => line.includes(`${canary.slug}:rate:`)), "a rating less than 48 h from its deadline warns");
  const rated = { ...proved, ratings: { [raters[0]]: true }, comments: { [raters[0]]: false } };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: rated }, follows: {}, now: proved.proofAt + 30 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:comment:${raters[0]}`).status, "due", "a rating without its comment gets the comment next");
  const approved = { ...proved, ratings: Object.fromEntries(raters.map(name => [name, true])), comments: Object.fromEntries(raters.map(name => [name, true])),
    approvedAt: proved.proofAt + 27 * HOUR };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: approved }, follows: {}, now: approved.approvedAt + 3 * HOUR });
  assert.equal(statusOf(steps, `${canary.slug}:release`).status, "due");
  assert.equal(statusOf(steps, `${canary.slug}:release`).deadline, approved.approvedAt + 30 * DAY);
  const raterFollow = plan.follows.find(f => f.organizer === canary.organizer && f.kind === "rater")!;
  const fan = plan.follows.find(f => f.organizer === canary.organizer && f.kind === "fan")!;
  assert.equal(statusOf(steps, `follow:${raterFollow.follower}>${canary.organizer}`).status, "due");
  assert.equal(statusOf(steps, `follow:${fan.follower}>${canary.organizer}`).reason, "after release");
  const following = { [`${raterFollow.follower}>${canary.organizer}`]: true };
  steps = H.buildSteps({ plan, chain: { [canary.slug]: approved }, follows: following, now: approved.approvedAt + 3 * HOUR });
  assert.equal(statusOf(steps, `follow:${raterFollow.follower}>${canary.organizer}`).status, "done", "a follow already made is never repeated");
});

test("times outside the active hours move to the next morning", () => {
  const night = Math.floor(Date.parse("2026-12-08T16:30:00Z") / 1000); // 23:30 in Jakarta
  const moved = H.intoActiveHours(night, "Asia/Jakarta", { from: 7, to: 22 })!;
  assert.match(H.localTime(moved, "Asia/Jakarta"), /^2026-12-09 07:[0-2]\d$/);
  const noon = Math.floor(Date.parse("2026-12-08T05:00:00Z") / 1000);
  assert.equal(H.intoActiveHours(noon, "Asia/Jakarta", { from: 7, to: 22 }), noon);
});

test("the projected run: 187 steps over D0-D4, each cause's lifecycle in order, inside the active hours", () => {
  const projection = H.projectRun({ plan, pack, quoteUsdPerXlm: 0.1111, startAt: T0 });
  assert.equal(projection.length, 6 + 76 + 6 + 18 + 6 + 75);
  for (const cause of plan.causes) {
    const mine = projection.filter(step => step.slug === cause.slug);
    const when = (kind: H.StepKind) => mine.filter(step => step.kind === kind).map(step => step.at);
    const create = when("create")[0], donations = when("donate"), proof = when("proof")[0], ratings = when("rate"), release = when("release")[0];
    assert.ok(create < Math.min(...donations) && Math.max(...donations) < proof && proof < Math.min(...ratings) && Math.max(...ratings) < release, cause.slug);
    const raterNames = new Set(cause.raters.map(rater => rater.username));
    const gifts = mine.filter(step => step.kind === "donate");
    assert.ok(gifts.slice(0, 3).every(step => raterNames.has(step.actor)), `${cause.slug}: raters first`);
    assert.equal(gifts.at(-1)!.actor, cause.closer.username, `${cause.slug}: closer last`);
    assert.ok(proof - gifts.at(-1)!.at < 5 * DAY && Math.max(...ratings) - proof < 5 * DAY && release - Math.max(...ratings) < DAY);
  }
  const days = new Set(projection.map(step => H.localTime(step.at, "Asia/Jakarta").slice(0, 10)));
  assert.ok(days.size >= 4 && days.size <= 6, `spread over days: ${[...days].join(", ")}`);
  const canaryRelease = projection.find(step => step.slug === canary.slug && step.kind === "release")!.at;
  assert.ok(canaryRelease - T0 < 3 * DAY, "the canary finishes within about 3 days");
  for (const step of projection) {
    const hour = Number(H.localTime(step.at, "Asia/Jakarta").slice(11, 13));
    assert.ok(hour >= 7 && hour < 22, `${step.id} at ${H.localTime(step.at, "Asia/Jakarta")}`);
  }
  const compressed = H.projectRun({ plan, pack, quoteUsdPerXlm: 0.1111, startAt: T0, compressed: true });
  assert.equal(compressed.length, projection.length);
});

test("balances stay safe at today's quote and at a 20% lower XLM price", () => {
  const balances = new Map(Object.entries(BALANCES).map(([name, value]) => [name, BigInt(value) * 10_000_000n]));
  for (const quote of [0.1111, 0.09]) {
    const spend = H.projectedSpend(H.projectRun({ plan, pack, quoteUsdPerXlm: quote, startAt: T0 }), quote);
    const rows = H.spendCheck(plan, spend, balances);
    assert.deepEqual(rows.filter(row => row.problem).map(row => `${row.username}: ${row.problem}`), [], `quote ${quote}`);
    assert.equal(rows.length, 50);
  }
});

// ── Money ──────────────────────────────────────────────────────────────────────────────────────────────
test("the closer's amount closes funding at the quote it was computed with, and its margin covers a small quote move", () => {
  for (const [remaining, fee] of [[12_345_678_901n, 0], [27_000_000_000n, 150], [3_000_000_000n, 300]] as const) {
    const quote = 0.1111;
    const usd = H.closerUsd({ remainingNetStroops: remaining, organizerFeeBps: fee, quoteUsdPerXlm: quote });
    assert.match(usd, /^\d+\.00$/, "a whole-dollar amount, as a person would type it");
    assert.ok(H.closesFunding(H.netOf(H.stroopsForUsd(usd, quote), fee), remaining));
    assert.ok(H.closesFunding(H.netOf(H.stroopsForUsd(usd, quote * 1.008), fee), remaining), "a 0.8% quote rise inside prepare still closes");
    const exact = Number(H.grossForNet(remaining, fee)) / 1e7 * quote;
    assert.ok(H.usdCents(usd) / 100 - exact >= 1 && H.usdCents(usd) / 100 - exact <= Math.max(2, exact * 0.02), "the margin is 1%, at least $1");
    const short = H.centsText(Math.floor(exact * 0.99 * 100));
    assert.equal(H.closesFunding(H.netOf(H.stroopsForUsd(short, quote), fee), remaining), false, "the check detects a short closer");
  }
  for (const fee of [0, 150, 200, 300]) for (const net of [1n, 999n, 12_345_678n, 27_000_000_001n]) {
    const gross = H.grossForNet(net, fee);
    assert.ok(H.netOf(gross, fee) >= net && (gross === 1n || H.netOf(gross - 1n, fee) < net), "grossForNet is the smallest gross");
  }
});

test("a gift is refused when it would break the account's cap or its 500 XLM floor", () => {
  const xlm = (value: number) => BigInt(Math.round(value * 1e7));
  const base = { plan, username: "camillenavarro", balanceStroops: xlm(632), givenInHistoryStroops: 0n, feeStroops: xlm(0.01) };
  assert.equal(H.giftAllowed({ ...base, giftStroops: xlm(45) }), null);
  assert.match(H.giftAllowed({ ...base, giftStroops: xlm(140) })!, /would keep/);
  assert.equal(H.giftAllowed({ ...base, username: "putriamelia", balanceStroops: xlm(9_000), givenInHistoryStroops: xlm(3_000), giftStroops: xlm(2_000) }), null,
    "5,000 of a 12,000 XLM start is 41.7%, inside the 45% cap");
  assert.match(H.giftAllowed({ ...base, username: "putriamelia", balanceStroops: xlm(9_000), givenInHistoryStroops: xlm(3_000), giftStroops: xlm(3_000) })!, /45% cap/);
  assert.match(H.giftAllowed({ ...base, username: "intanlestari", balanceStroops: xlm(5_000), givenInHistoryStroops: xlm(1_000), giftStroops: xlm(600) })!, /25% cap/,
    "organizers have the lower cap");
});

// ── Images, proof encodings and the lock ───────────────────────────────────────────────────────────────
test("photos and proof images must be 1500x1000 JPEGs of at most 400 KB; nothing else is accepted", async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(100).fill(0)]);
  assert.deepEqual(H.imageProblems("a.jpg", { exists: true, bytes: jpeg, width: 1500, height: 1000, format: "jpeg" }), []);
  assert.match(H.imageProblems("a.jpg", { exists: false })[0], /missing/);
  assert.match(H.imageProblems("a.jpg", { exists: true, bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), width: 1500, height: 1000, format: "png" }).join(), /not a JPEG/);
  assert.match(H.imageProblems("a.jpg", { exists: true, bytes: jpeg, width: 1200, height: 800, format: "jpeg" }).join(), /needs 1500x1000/);
  assert.match(H.imageProblems("a.jpg", { exists: true, bytes: new Uint8Array(500 * 1024).fill(0xff), width: 1500, height: 1000, format: "jpeg" }).join(), /> 400 KB/);
  // The two accepted Gianyar finals are in place and pass through the real reader (sharp metadata).
  for (const n of [1, 2]) {
    const file = `history-photos/gianyar-dog-sterilisation-${n}.jpg`;
    assert.deepEqual(H.imageProblems(file, await imageFacts(file)), [], file);
  }
  const report = await imageReport(plan);
  assert.equal(report["gianyar-dog-sterilisation"].ready >= 2, true);
  assert.ok((await imageFacts("../seed-cause-v2.mts")).exists === false, "paths outside scripts/seed are never read");
});

test("a proof retry uses an encoding no earlier proof row of the stage used", () => {
  const encodings = [{ sha256: "a", label: "original" }, { sha256: "b", label: "q92" }, { sha256: "c", label: "q89" }];
  assert.equal(H.nextProofEncoding(encodings, new Set())!.label, "original");
  assert.equal(H.nextProofEncoding(encodings, new Set(["a"]))!.label, "q92");
  assert.equal(H.nextProofEncoding(encodings, new Set(["a", "b", "c"])), null);
});

test("one runner at a time: the lock refuses a live holder and a stale lock unless the operator clears it", () => {
  const dir = mkdtempSync(join(tmpdir(), "history-lock-"));
  const path = join(dir, "history-run.lock");
  const release = H.acquireLock(path, { pid: 111, mode: "execute", isAlive: () => true });
  assert.ok(existsSync(path));
  assert.throws(() => H.acquireLock(path, { pid: 222, mode: "execute", isAlive: pid => pid === 111 }), /Another history runner holds/);
  release();
  assert.equal(existsSync(path), false);
  writeFileSync(path, JSON.stringify({ pid: 333, startedAt: "2026-12-08T00:00:00Z", mode: "execute" }));
  assert.throws(() => H.acquireLock(path, { pid: 444, mode: "execute", isAlive: () => false }), /--clear-stale-lock/);
  const again = H.acquireLock(path, { pid: 444, mode: "execute", isAlive: () => false, clearStale: true });
  assert.equal(JSON.parse(readFileSync(path, "utf8")).pid, 444);
  again();
});

// ── The switchable identity and the app's own actions ──────────────────────────────────────────────────
const account = (seed: number, username: string): SeedActor => {
  const keypair = Keypair.fromRawEd25519Seed(Buffer.alloc(32, seed));
  return { ownerId: `00000000-0000-4000-8000-0000000000${String(seed).padStart(2, "0")}`, address: keypair.publicKey(), username,
    signer: async () => ({ publicKey: keypair.publicKey(), secret: keypair.secret(), demo: false }) };
};

test("the switchable identity acts as one account at a time and never lets an intent cross accounts", async () => {
  const identity = createSwitchableSeedIdentity();
  const a = account(11, "donora"), b = account(12, "donorb");
  const modules = identity.overrides as Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;
  const intents = modules["lib/server/confirmationIntent"], wallet = modules["lib/server/accountWallet"], signer = modules["lib/server/userWallet"];
  assert.deepEqual(await wallet.readAccountWallet(), { ok: false, code: "guest" });
  await assert.rejects(intents.getConfirmationWallet(), /No seed actor/);
  const draft = { action: "cause_v2_rate", payload: {}, transactionXdr: "AAAA", feeStroops: "100" };
  const id = await identity.withActor(a, async () => {
    assert.deepEqual(await wallet.readAccountWallet(), { ok: true, ownerId: a.ownerId, address: a.address });
    assert.equal(((await signer.getAuthenticatedSigner(a.ownerId)) as { publicKey: string }).publicKey, a.address);
    await assert.rejects(signer.getAuthenticatedSigner(b.ownerId), /authenticated account changed/);
    await assert.rejects(identity.withActor(b, async () => null), /still acting/);
    return ((await intents.createConfirmationIntent(draft)) as { id: string }).id;
  });
  assert.equal(identity.pendingIntents(), 0, "an unconsumed intent is dropped when the action ends");
  await identity.withActor(b, async () => { await assert.rejects(intents.consumeConfirmationIntent(id, "cause_v2_rate"), /expired or was already used/); });
  await identity.withActor(a, async () => {
    const own = (await intents.createConfirmationIntent(draft)) as { id: string };
    assert.equal(((await intents.consumeConfirmationIntent(own.id, "cause_v2_rate")) as { ownerId: string }).ownerId, a.ownerId);
  });
  assert.equal(identity.current(), null);
});

test("through the app's own actions, a rating, a follow and a comment are each made by the account acting", async () => {
  process.env.NEXT_PUBLIC_SITE_URL = site;
  const identity = createSwitchableSeedIdentity();
  const organizer = account(20, "orgx"), a = account(21, "ratera"), b = account(22, "raterb");
  const now = BigInt(T0);
  let record: Record<string, unknown> | null = null;
  const runtime = createSeedRuntime({ mode: "dry-run", identity, quoteUsdPerXlm: 0.1111, supabaseUrl: "https://fixture.supabase.co",
    offlineChain: (_id, method) => method === "campaign" ? record
      : method === "contribution" ? { amount: 10_000_000n, net_amount: 9_800_000n, stages: [9_800_000n], gross_stages: [10_000_000n], refunded: false }
      : method === "rating" ? null
      : ({ version: 2, token: xlmSac, clock: now, resolve: organizer.address, username_of: "orgx", payout_attestation_key: new Uint8Array(32).fill(1) } as Record<string, unknown>)[method] });
  const cause = H.historySeedCause(pack, canary);
  await identity.withActor(organizer, async () => planCause(runtime, organizer, { ...cause, photos: undefined }, 0));
  const created = simulatedCampaignRecord(runtime.prepared[0].args, 61n, now) as unknown as Record<string, unknown>;
  const stages = created.stages as Array<Record<string, unknown>>;
  record = { ...created, state: ["InReview"], funding_closed_at: now - 86_400n, net_total: created.goal, total: created.goal, escrow: created.goal, donor_count: 8,
    stages: [{ ...stages[0], funded: created.goal, gross_funded: created.goal, proof_hash: new Uint8Array(32).fill(7), proof_uri: `${site}/api/public/cause-campaign-v2/61/proof/0`,
      review_deadline: now + 6n * 86_400n }], proof_hash: new Uint8Array(32).fill(7), proof_uri: `${site}/api/public/cause-campaign-v2/61/proof/0`,
    review_deadline: now + 6n * 86_400n };
  for (const [who, stars] of [[a, 5], [b, 3]] as const) {
    const before = runtime.prepared.length;
    const prepared = await identity.withActor(who, async () => runtime.manage().causeV2PrepareRating("61", stars));
    assert.equal(prepared.ok, true, prepared.ok ? "" : prepared.error);
    const call = runtime.prepared[before];
    assert.equal(call.method, "rate");
    assert.equal(call.source, who.address);
    const args = call.args.map(arg => scValToNative(arg));
    assert.deepEqual(args.slice(0, 3), [61n, who.address, stars]);
    assert.equal(args[3], null, "stars only on chain; the comment is saved by the app after the rating confirms");
  }
  const memory = runtime.memory!;
  memory.memory.onRpc("set_organizer_follow", args => ({ ok: true, following: args.p_follow, followers: 1 }));
  for (const who of [a, b]) {
    const result = await identity.withActor(who, async () => runtime.follow().setOrganizerFollowing(organizer.address, true));
    assert.equal(result.ok, true);
    const call = memory.memory.rpcCalls().at(-1)!;
    assert.deepEqual(call, { name: "set_organizer_follow", args: { p_follower: who.ownerId, p_organizer: organizer.address, p_follow: true } });
  }
  const self = await identity.withActor(organizer, async () => runtime.follow().setOrganizerFollowing(organizer.address, true));
  assert.equal(self.ok, false, "the app refuses following your own wallet");
  const hash = "c".repeat(64);
  memory.memory.rows("cause_campaign_v2_operations").push({ owner_id: a.ownerId, wallet_address: a.address, contract_id: v2, campaign_id: "61", action: "rate",
    status: "confirmed", transaction_hash: hash, payload: { kind: "cause_v2_rate", donor: a.address, campaignId: "61", stageIndex: 0, stars: 5 },
    confirmed_at: new Date().toISOString() });
  const wrong = await identity.withActor(b, async () => runtime.review().causeV2SaveReview(hash, canary.raters[0].comment));
  assert.deepEqual(wrong.ok ? "ok" : wrong.code, "not_rater", "only the rater can comment on a rating");
  const saved = await identity.withActor(a, async () => runtime.review().causeV2SaveReview(hash, canary.raters[0].comment));
  assert.equal(saved.ok, true);
  const row = memory.memory.rows("cause_v2_reviews").find(item => item.transaction_hash === hash)!;
  assert.deepEqual([row.owner_id, row.rater_wallet, row.body, row.campaign_id], [a.ownerId, a.address, canary.raters[0].comment, "61"]);
  assert.equal(identity.pendingIntents(), 0);
});

test("through the app's own donate prepare, each donor's gift is built from its own wallet and balance", async () => {
  process.env.NEXT_PUBLIC_SITE_URL = site;
  const identity = createSwitchableSeedIdentity();
  const organizer = account(30, "orgy"), a = account(31, "donora"), b = account(32, "donorb");
  const now = BigInt(T0);
  let record: Record<string, unknown> | null = null;
  const runtime = createSeedRuntime({ mode: "dry-run", identity, quoteUsdPerXlm: 0.1111, supabaseUrl: "https://fixture.supabase.co",
    offlineChain: (_id, method) => method === "campaign" ? record
      : ({ version: 2, token: xlmSac, clock: now, resolve: organizer.address, username_of: "orgy", payout_attestation_key: new Uint8Array(32).fill(1) } as Record<string, unknown>)[method] });
  await identity.withActor(organizer, async () => planCause(runtime, organizer, { ...H.historySeedCause(pack, canary), photos: undefined }, 0));
  record = simulatedCampaignRecord(runtime.prepared[0].args, 62n, now) as unknown as Record<string, unknown>;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const match = /accounts\/(G[A-Z2-7]{55})/.exec(url);
    if (match) return new Response(JSON.stringify({ account_id: match[1], subentry_count: 0, num_sponsoring: 0, num_sponsored: 0,
      balances: [{ asset_type: "native", balance: "5000.0000000", selling_liabilities: "0.0000000" }] }), { status: 200 });
    if (url.includes("ledgers")) return new Response(JSON.stringify({ _embedded: { records: [{ base_reserve_in_stroops: 5_000_000 }] } }), { status: 200 });
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    for (const who of [a, b]) {
      const before = runtime.prepared.length;
      const prepared = await identity.withActor(who, async () => runtime.manage().causeV2PrepareDonation("62", "40"));
      assert.equal(prepared.ok, true, prepared.ok ? "" : prepared.error);
      const call = runtime.prepared[before];
      assert.equal(call.method, "donate");
      assert.equal(call.source, who.address);
      assert.deepEqual(call.args.map(arg => scValToNative(arg)).slice(0, 2), [62n, who.address]);
      assert.equal(prepared.ok && prepared.amountStroops, H.stroopsForUsd("40", 0.1111).toString(), "the USD input converts exactly as the plan expects");
    }
    await assert.rejects(Promise.resolve().then(() => H.refuseLiveCampaign("47", "capture")), /12 live causes/);
  } finally { globalThis.fetch = realFetch; }
});

test("the dry run's read-only Supabase view refuses every write", async () => {
  const calls: string[] = [];
  const builder = { insert: () => calls.push("insert"), update: () => calls.push("update"), upsert: () => calls.push("upsert"), delete: () => calls.push("delete"),
    select: (columns: string) => { calls.push(`select ${columns}`); return { eq: () => "rows" }; } };
  const client = { from: () => builder, rpc: () => calls.push("rpc"), storage: { from: () => ({ upload: () => calls.push("upload") }) },
    auth: { admin: { getUserById: async () => ({ data: { user: null }, error: null }), deleteUser: async () => calls.push("deleteUser") } } };
  const view = readOnlySupabase(client as never) as unknown as typeof client;
  assert.equal((view.from() as typeof builder).select("a").eq(), "rows");
  for (const write of ["insert", "update", "upsert", "delete"] as const) assert.throws(() => (view.from() as typeof builder)[write](), /read-only/);
  assert.throws(() => view.rpc(), /read-only/);
  assert.throws(() => (view.storage.from() as { upload: () => void }).upload(), /read-only/);
  assert.equal((view.auth.admin as { deleteUser?: unknown }).deleteUser, undefined);
  await view.auth.admin.getUserById();
  assert.deepEqual(calls, ["select a"]);
});

// ── Arguments ──────────────────────────────────────────────────────────────────────────────────────────
test("arguments: dry run by default; execute needs Testnet; pacing cannot be skipped on a real run", () => {
  const defaults = parseHistoryArgs([]);
  assert.ok(defaults !== "help" && defaults.mode === "dry-run" && !defaults.watch && defaults.delayMs === 15_000);
  const run = parseHistoryArgs(["--execute", "--network", "testnet", "--watch", "--phase", "fund,rate", "--only", "surabaya-river-cleanup", "--limit", "3"]);
  assert.ok(run !== "help" && run.mode === "execute" && run.watch && run.limit === 3);
  assert.deepEqual(run.phases, ["donate", "rate", "comment"], "asserted above: not help");
  assert.throws(() => parseHistoryArgs(["--execute"]), /needs --network testnet/);
  assert.throws(() => parseHistoryArgs(["--execute", "--network", "public"]), /Only --network testnet/);
  assert.throws(() => parseHistoryArgs(["--execute", "--network", "testnet", "--compressed"]), /refused with --execute/);
  assert.throws(() => parseHistoryArgs(["--execute", "--network", "testnet", "--offline"]), /dry-run only/);
  assert.throws(() => parseHistoryArgs(["--watch"]), /for --execute/);
  assert.throws(() => parseHistoryArgs(["--quote", "0.1"]), /for --offline/);
  assert.throws(() => parseHistoryArgs(["--delay-ms", "5000"]), /at least/);
  assert.throws(() => parseHistoryArgs(["--phase", "donate"]), /--phase takes/);
  assert.throws(() => parseHistoryArgs(["--skip", "surabaya-river-cleanup:rate:dimasprakoso"]), /donation step ids/);
  assert.equal(parseHistoryArgs(["--help"]), "help");
});
