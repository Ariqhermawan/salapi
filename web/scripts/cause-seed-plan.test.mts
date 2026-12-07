import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import type { CausePack } from "./seed/cause-pack.ts";
import { FIRST_RUN_ID, assertLoggedRun, assertLogWallets, assignOrganizers, assignmentCounts, emptyLog, ensureRun, finishedInRun, freshRunId, migrateLog,
  planUnlist, repeatedCategories, runDraftIds, upsertEntry, upsertUnlist, type ChainState, type SeedLog } from "./seed/plan.ts";

const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as CausePack;
const ORGANIZERS = ["meizasalsabila", "primelendrow", "carlovaldez", "imam", "marioraffael"];
const PHOTO_SLUGS = ["lombok-solar-lamps", "iloilo-waiting-shed", "tegal-cataract-surgery", "hue-physiotherapy", "garut-flood-cleanup",
  "guiuan-storm-relief", "kupang-school-kits", "benguet-reading-corner", "medan-twins-support", "quezon-sari-sari-restock",
  "penjaringan-elderly-meals", "cianjur-toddler-breakfast"];
const v2 = "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z";
const imam = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 4)).publicKey();
const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 5)).publicKey();
const cause = (slug: string, category: string) => ({ slug, title: slug, category });

test("shares are as even as possible in listed order, larger shares first", () => {
  assert.deepEqual(assignmentCounts(24, 5), [5, 5, 5, 5, 4]);
  assert.deepEqual(assignmentCounts(12, 5), [3, 3, 2, 2, 2]);
  assert.deepEqual(assignmentCounts(24, 1), [24]);
  assert.deepEqual(assignmentCounts(10, 4), [3, 3, 2, 2]);
  assert.deepEqual(assignmentCounts(5, 4), [2, 1, 1, 1]);
  assert.throws(() => assignmentCounts(24, 0), /At least one organizer/);
});

test("the 24-cause pack is spread 5,5,5,5,4 across the five organizers with no category repeated", () => {
  const assignments = assignOrganizers(pack.causes, ORGANIZERS);
  assert.equal(assignments.length, 24);
  assert.deepEqual(assignments.map(item => item.slug), pack.causes.map(item => item.slug), "the result is in pack order, every cause once");
  assert.deepEqual(ORGANIZERS.map(name => assignments.filter(item => item.organizer === name).length), [5, 5, 5, 5, 4]);
  assert.deepEqual(repeatedCategories(assignments), []);
  assert.deepEqual(assignOrganizers(pack.causes, ORGANIZERS), assignments, "deterministic");
  const of = (name: string) => assignments.filter(item => item.organizer === name).map(item => item.slug);
  // Every category's first cause, then every second cause, cut in listed order.
  assert.deepEqual(of("meizasalsabila"), ["lombok-solar-lamps", "tegal-cataract-surgery", "garut-flood-cleanup", "kupang-school-kits", "medan-twins-support"]);
  assert.deepEqual(of("primelendrow"), ["penjaringan-elderly-meals", "gianyar-dog-sterilisation", "surabaya-river-cleanup", "yogyakarta-wayang-comic", "pekalongan-raised-floor"]);
  assert.deepEqual(of("carlovaldez"), ["iloilo-waiting-shed", "hue-physiotherapy", "guiuan-storm-relief", "bandung-home-compost", "bentre-rainwater-jars"]);
  assert.deepEqual(of("imam"), ["benguet-reading-corner", "quezon-sari-sari-restock", "cianjur-toddler-breakfast", "mandaue-rescued-cats", "davao-first-aid-volunteers"]);
  assert.deepEqual(of("marioraffael"), ["gialam-ceramics-studio", "gunungkidul-new-roof", "camau-mangrove-planting", "sumba-school-water"]);
  assert.deepEqual(assignOrganizers(pack.causes, ["imam"]).map(item => item.organizer), Array(24).fill("imam"), "--organizer keeps the whole pack on one organizer");
});

test("the 12 first photo causes are spread 3,3,2,2,2 with no organizer holding both causes of a category", () => {
  const photoCauses = pack.causes.filter(item => PHOTO_SLUGS.includes(item.slug));
  assert.deepEqual(photoCauses.map(item => item.slug), PHOTO_SLUGS);
  const assignments = assignOrganizers(photoCauses, ORGANIZERS);
  assert.deepEqual(ORGANIZERS.map(name => assignments.filter(item => item.organizer === name).length), [3, 3, 2, 2, 2]);
  assert.deepEqual(repeatedCategories(assignments), []);
  const of = (name: string) => assignments.filter(item => item.organizer === name).map(item => item.slug);
  assert.deepEqual(of("meizasalsabila"), ["lombok-solar-lamps", "tegal-cataract-surgery", "garut-flood-cleanup"]);
  assert.deepEqual(of("primelendrow"), ["kupang-school-kits", "medan-twins-support", "penjaringan-elderly-meals"]);
  assert.deepEqual(of("carlovaldez"), ["iloilo-waiting-shed", "hue-physiotherapy"]);
  assert.deepEqual(of("imam"), ["guiuan-storm-relief", "benguet-reading-corner"]);
  assert.deepEqual(of("marioraffael"), ["quezon-sari-sari-restock", "cianjur-toddler-breakfast"]);
});

test("a share left with a repeated category is repaired by a swap when one exists, and kept when it cannot be avoided", () => {
  const avoidable = [cause("a1", "A"), cause("a2", "A"), cause("a3", "A"), cause("a4", "A"), cause("b", "B"), cause("c", "C"), cause("d", "D"), cause("e", "E")];
  const repaired = assignOrganizers(avoidable, ["w", "x", "y", "z"]);
  assert.deepEqual(repeatedCategories(repaired), []);
  assert.deepEqual(["w", "x", "y", "z"].map(name => repaired.filter(item => item.organizer === name).length), [2, 2, 2, 2]);
  const unavoidable = [cause("a1", "A"), cause("a2", "A"), cause("a3", "A"), cause("b", "B"), cause("c", "C"), cause("d", "D")];
  const kept = assignOrganizers(unavoidable, ["x", "y"]);
  assert.equal(kept.length, 6);
  assert.equal(repeatedCategories(kept).length, 1, "three causes of one category cannot fit two organizers without a repeat");
  assert.throws(() => assignOrganizers(avoidable, ["x", "x"]), /only once/);
});

test("a --fresh run id is stable for the same organizer list, or given explicitly", () => {
  assert.equal(freshRunId(ORGANIZERS), freshRunId([...ORGANIZERS]));
  assert.equal(freshRunId(ORGANIZERS, null, PHOTO_SLUGS), freshRunId(ORGANIZERS, null, [...PHOTO_SLUGS]));
  assert.notEqual(freshRunId(ORGANIZERS, null, PHOTO_SLUGS), freshRunId(ORGANIZERS, null, pack.causes.map(item => item.slug)), "a different cause set is a different run");
  assert.notEqual(freshRunId(ORGANIZERS), freshRunId(["imam"]));
  assert.match(freshRunId(ORGANIZERS), /^spread-[0-9a-f]{8}$/);
  assert.equal(freshRunId(ORGANIZERS, "spread-dec"), "spread-dec");
  assert.throws(() => freshRunId(ORGANIZERS, FIRST_RUN_ID), /run-id/);
  assert.throws(() => freshRunId(ORGANIZERS, "Bad Id"), /run-id/);
});

const v1Log = () => ({ schemaVersion: 1, network: "testnet", contractId: v2, organizer: "imam", organizerWallet: imam, siteOrigin: "https://salapi.app",
  entries: [
    { slug: "lombok-solar-lamps", title: "Lamps", status: "skipped", draftId: "d6", campaignId: "6", updatedAt: "2026-12-03T09:23:47.235Z" },
    { slug: "iloilo-waiting-shed", title: "Shed", status: "published", draftId: "d7", campaignId: "7", updatedAt: "2026-12-03T09:24:00.187Z" },
    { slug: "tegal-cataract-surgery", title: "Cataract", status: "published", draftId: "d8", campaignId: "8", updatedAt: "2026-12-03T09:24:30.876Z" },
    { slug: "hue-physiotherapy", title: "Physio", status: "published", draftId: "d10", campaignId: "10", updatedAt: "2026-12-03T09:25:00.000Z" },
    { slug: "garut-flood-cleanup", title: "Flood", status: "failed", draftId: "d0", updatedAt: "2026-12-03T09:25:30.000Z" },
  ] });

test("a schema-1 log becomes the first run of @imam; a log for another contract is refused", () => {
  const log = migrateLog(v1Log(), v2);
  assert.equal(log.schemaVersion, 2);
  assert.deepEqual(log.runs, [{ runId: FIRST_RUN_ID, organizers: ["imam"], startedAt: "2026-12-03T09:23:47.235Z" }]);
  assert.ok(log.entries.every(entry => entry.runId === FIRST_RUN_ID && entry.organizer === "imam" && entry.organizerWallet === imam));
  assert.equal(log.entries[1].campaignId, "7");
  assert.deepEqual(log.unlists, []);
  assert.deepEqual(migrateLog(JSON.parse(JSON.stringify(log)), v2), log, "schema 2 reads back unchanged");
  assert.throws(() => migrateLog(v1Log(), "C".repeat(56)), /different network or contract/);
  assert.throws(() => migrateLog({ ...v1Log(), schemaVersion: 7 }, v2), /unknown schema/);
  assert.doesNotThrow(() => assertLogWallets(log, new Map([["imam", imam], ["carlovaldez", other]])));
  assert.throws(() => assertLogWallets(log, new Map([["imam", other]])), /registry resolves/);
});

test("log entries are keyed by run, organizer and slug, so a fresh run never overwrites the first run's record", () => {
  const log = migrateLog(v1Log(), v2);
  const run = freshRunId(ORGANIZERS);
  ensureRun(log, run, ORGANIZERS);
  ensureRun(log, run, ["imam"]);
  assert.equal(log.runs.length, 2);
  upsertEntry(log, { runId: run, organizer: "imam", organizerWallet: imam, slug: "iloilo-waiting-shed", title: "Shed", status: "draft", draftId: "n7" });
  upsertEntry(log, { runId: run, organizer: "imam", organizerWallet: imam, slug: "iloilo-waiting-shed", title: "Shed", status: "published", draftId: "n7", campaignId: "40" });
  const shed = log.entries.filter(entry => entry.slug === "iloilo-waiting-shed");
  assert.deepEqual(shed.map(entry => [entry.runId, entry.status, entry.campaignId]), [[FIRST_RUN_ID, "published", "7"], [run, "published", "40"]]);
  assert.deepEqual([...finishedInRun(log, run, "imam")], ["iloilo-waiting-shed"]);
  assert.deepEqual([...finishedInRun(log, FIRST_RUN_ID, "imam")].sort(), ["hue-physiotherapy", "iloilo-waiting-shed", "lombok-solar-lamps", "tegal-cataract-surgery"]);
  assert.deepEqual([...runDraftIds(log, run, "imam")], ["n7"]);
  assert.deepEqual([...runDraftIds(log, run, "carlovaldez")], []);
  upsertUnlist(log, { campaignId: "7", organizer: "imam", organizerWallet: imam, fromRunId: FIRST_RUN_ID, slug: "iloilo-waiting-shed", title: "Shed", status: "submitted" });
  upsertUnlist(log, { campaignId: "7", organizer: "imam", organizerWallet: imam, fromRunId: FIRST_RUN_ID, slug: "iloilo-waiting-shed", title: "Shed", status: "unlisted", transactionHash: "a".repeat(64) });
  assert.deepEqual(log.unlists.map(entry => [entry.campaignId, entry.status]), [["7", "unlisted"]]);
  assert.deepEqual(emptyLog(v2, "https://salapi.app").entries, []);
});

test("the unlist plan covers only the first run's campaigns of that organizer and skips what is already unlisted or locked", () => {
  const log: SeedLog = migrateLog(v1Log(), v2);
  upsertEntry(log, { runId: "spread-x", organizer: "imam", organizerWallet: imam, slug: "iloilo-waiting-shed", title: "Shed", status: "published", campaignId: "40" });
  upsertEntry(log, { runId: FIRST_RUN_ID, organizer: "carlovaldez", organizerWallet: other, slug: "x", title: "X", status: "published", campaignId: "41" });
  const chain = new Map<string, ChainState | null>([
    ["6", { creator: imam, unlisted: false, state: "Funding" }],
    ["7", { creator: imam, unlisted: true, state: "Funding" }],
    ["8", { creator: other, unlisted: false, state: "Funding" }],
    ["10", { creator: imam, unlisted: false, state: "Released" }],
    ["40", { creator: imam, unlisted: false, state: "Funding" }],
  ]);
  const plan = planUnlist(log, "imam", imam, chain);
  assert.deepEqual(plan.map(row => [row.campaignId, row.action]), [["6", "unlist"], ["7", "skip"], ["8", "skip"], ["10", "skip"]],
    "campaign id order; the fresh run's v2-40, other organizers and the failed entry are not included");
  assert.match(plan[1].reason, /already unlisted/);
  assert.match(plan[2].reason, /created on chain by/);
  assert.match(plan[3].reason, /Released/);
  assert.deepEqual(planUnlist(log, "imam", imam, new Map([["6", null]])).find(row => row.campaignId === "6")?.reason, "campaign could not be read on chain");
  assert.ok(planUnlist(log, "imam", other, chain).every(row => row.action === "skip"), "a wallet other than the logged one never unlists");
  assert.deepEqual(planUnlist(log, "carlovaldez", other, new Map([["41", { creator: other, unlisted: false, state: "Funding" }]])).map(row => row.campaignId), ["41"]);
});

test("an unlist pass from a later run (--from-run) covers only that run's campaigns of that organizer", () => {
  const log: SeedLog = migrateLog(v1Log(), v2);
  const spread = "spread-458532a9";
  ensureRun(log, spread, ["imam", "carlovaldez"]);
  upsertEntry(log, { runId: spread, organizer: "imam", organizerWallet: imam, slug: "guiuan-storm-relief", title: "Guiuan", status: "published", campaignId: "35" });
  upsertEntry(log, { runId: spread, organizer: "imam", organizerWallet: imam, slug: "benguet-reading-corner", title: "Benguet", status: "published", campaignId: "37" });
  upsertEntry(log, { runId: spread, organizer: "imam", organizerWallet: imam, slug: "lombok-solar-lamps", title: "Lombok", status: "skipped", campaignId: "30",
    note: "already published in this run" });
  upsertEntry(log, { runId: spread, organizer: "imam", organizerWallet: imam, slug: "kupang-school-kits", title: "Kupang", status: "failed", note: "boom" });
  upsertEntry(log, { runId: spread, organizer: "carlovaldez", organizerWallet: other, slug: "hue-physiotherapy", title: "Hue", status: "published", campaignId: "33" });
  upsertEntry(log, { runId: "spread-other", organizer: "imam", organizerWallet: imam, slug: "tegal-cataract-surgery", title: "Tegal", status: "published", campaignId: "50" });
  const listed = (creator: string): ChainState => ({ creator, unlisted: false, state: "Funding" });
  const chain = new Map<string, ChainState | null>([["6", listed(imam)], ["30", listed(imam)], ["33", listed(other)], ["35", listed(imam)],
    ["37", { creator: imam, unlisted: true, state: "Funding" }], ["50", listed(imam)]]);
  const plan = planUnlist(log, "imam", imam, chain, spread);
  assert.deepEqual(plan.map(row => [row.campaignId, row.slug, row.action]),
    [["30", "lombok-solar-lamps", "unlist"], ["35", "guiuan-storm-relief", "unlist"], ["37", "benguet-reading-corner", "skip"]],
    "campaign id order; the first run's v2-6..v2-10, other runs, other organizers and the failed entry are not included");
  assert.match(plan[2].reason, /already unlisted/);
  assert.deepEqual(planUnlist(log, "carlovaldez", other, chain, spread).map(row => [row.campaignId, row.action]), [["33", "unlist"]]);
  assert.deepEqual(planUnlist(log, "imam", imam, chain).map(row => row.campaignId), ["6", "7", "8", "10"], "the default is still the first run");
  assert.deepEqual(planUnlist(log, "imam", imam, chain, "spread-unknown"), []);
  assert.doesNotThrow(() => assertLoggedRun(log, spread));
  assert.doesNotThrow(() => assertLoggedRun(log, FIRST_RUN_ID));
  assert.throws(() => assertLoggedRun(log, "spread-unknown"), /--from-run spread-unknown is not a run in the seed log \(logged runs: first, spread-458532a9\)/);
  assert.throws(() => assertLoggedRun(emptyLog(v2, "https://salapi.app"), FIRST_RUN_ID), /logged runs: none/);
});
