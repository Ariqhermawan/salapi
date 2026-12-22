// PR-16 (DESIGN.md): the 12 photo causes on the USDC deployment (v3), and unlisting/relisting the XLM copies v2-42..66.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import type { CausePack } from "./seed/cause-pack.ts";
import { USDC_EXTRA_ORGANIZERS, USDC_ORGANIZERS, XLM_COPIES, XLM_COPIES_STABLE_MS, assertStableSinceFlip, assignUsdcOrganizers, planXlmCopies, usdcGoalUnits,
  usdcRunId, v3CopiesFromLog } from "./seed/plan.ts";
import { USDC_ISSUER, assignUsdcCauses, createSeedRuntime, enterUsdcPreview, organizerPhotoState, parseSeedArgs, planCause,
  runOrganizers } from "./seed-cause-v2.mts";

const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as CausePack;
const usdcSac = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const v4 = "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55";
const runSlugs = pack.causes.filter(cause => Object.hasOwn(USDC_ORGANIZERS, cause.slug)).map(cause => cause.slug);

test("the USDC run is the 12 USDC_ORGANIZERS causes, one per simulation account, each fixed to its v2-55..66 organizer", () => {
  assert.equal(runSlugs.length, 12);
  assert.equal(Object.keys(USDC_ORGANIZERS).length, 12);
  const chosen = assignUsdcCauses(pack, null);
  assert.deepEqual(chosen.map(item => item.slug), runSlugs, "pack order, USDC_ORGANIZERS causes only");
  assert.equal(new Set(runOrganizers(chosen)).size, 12, "one cause per organizer");
  assert.equal(chosen.find(item => item.slug === "hue-physiotherapy")?.organizer, "patriciaaquino");
  // The XLM copy v2-55..66 of each cause has the same organizer as its USDC cause.
  for (const copy of XLM_COPIES.filter(item => Number(item.campaignId) >= 55))
    assert.ok(Object.values(USDC_ORGANIZERS).includes(copy.organizer), `${copy.organizer} organizes a USDC cause`);
  // --only narrows the run; a cause with no fixed v3 organizer is never part of it; the run id follows the selection.
  const two = assignUsdcCauses(pack, ["hue-physiotherapy", "garut-flood-cleanup"]);
  assert.deepEqual(two.map(item => item.organizer), ["patriciaaquino", "sintamaharani"]);
  assert.throws(() => assignUsdcCauses(pack, ["davao-first-aid-volunteers"]), /only causes with a fixed v3 organizer/);
  assert.match(usdcRunId(chosen), /^usdc-[0-9a-f]{8}$/);
  assert.equal(usdcRunId(chosen), usdcRunId(assignUsdcCauses(pack, null)));
  assert.notEqual(usdcRunId(chosen), usdcRunId(two));
  assert.deepEqual(assignUsdcOrganizers([{ slug: "new-cause", title: "t", category: "Medical" }]), [], "a cause with no fixed organizer is left out");
});

test("--fresh copies already-published v3 causes on their own usdc-fresh run, so the 12-cause run log stays as it is", () => {
  const twelve = assignUsdcCauses(pack, null);
  const two = assignUsdcCauses(pack, ["lombok-solar-lamps", "cianjur-toddler-breakfast"]);
  assert.deepEqual(two.map(item => item.organizer), ["adityapratama", "yogapratama"], "the same fixed organizers");
  assert.match(usdcRunId(two, true), /^usdc-fresh-[0-9a-f]{8}$/);
  assert.equal(usdcRunId(two, true), usdcRunId(two, true), "rerunning the same --fresh command resumes its run");
  assert.notEqual(usdcRunId(two, true), usdcRunId(two));
  assert.notEqual(usdcRunId(two, true), usdcRunId(twelve));
  assert.equal(usdcRunId(two, true, "usdc-fresh-dec"), "usdc-fresh-dec");
  assert.throws(() => usdcRunId(two, false, "usdc-fresh-dec"), /needs --fresh/);
});

test("--unlist-v3 / --relist-v3 take v3 ids that a USDC seed run published, each with its logged organizer", () => {
  const unlist = parseSeedArgs(["--unlist-v3", "v3-1,V3-12", "--execute", "--network", "testnet"]);
  assert.ok(unlist !== "help" && unlist.v3Visibility?.unlisted === true);
  assert.deepEqual(unlist.v3Visibility?.ids, ["1", "12"]);
  const relist = parseSeedArgs(["--relist-v3", "1,12"]);
  assert.ok(relist !== "help" && relist.v3Visibility?.unlisted === false && relist.mode === "dry-run");
  assert.throws(() => parseSeedArgs(["--unlist-v3", "v2-1"]), /needs v3 campaign ids/);
  assert.throws(() => parseSeedArgs(["--unlist-v3", "1,1"]), /twice/);
  assert.throws(() => parseSeedArgs(["--unlist-v3", "1", "--relist-v3", "2"]), /not both/);
  assert.throws(() => parseSeedArgs(["--unlist-v3", "1", "--deployment", "v3"]), /takes only/);
  assert.throws(() => parseSeedArgs(["--unlist-v3", "1", "--flipped-at", "2026-12-07T08:00:00Z"]), /needs --unlist-xlm-copies/);
  assert.throws(() => parseSeedArgs(["--unlist-v3", "1", "--execute"]), /needs --network testnet/);
  const entry = (campaignId: string, organizer: string, status: "published" | "skipped" | "failed") =>
    ({ runId: "usdc-9ab022f2", organizer, organizerWallet: "G", slug: "s", title: "t", status, campaignId, updatedAt: "" });
  const log = { entries: [entry("1", "adityapratama", "published"), entry("1", "adityapratama", "skipped"), entry("12", "yogapratama", "skipped"),
    entry("13", "ekofirmanto", "failed"), entry("14", "a", "published"), entry("14", "b", "published")] };
  assert.deepEqual(v3CopiesFromLog(log, ["1", "12"]), [{ campaignId: "1", organizer: "adityapratama" }, { campaignId: "12", organizer: "yogapratama" }]);
  assert.throws(() => v3CopiesFromLog(log, ["1", "99"]), /v3-99/, "a cause no seed run published (a real user's) is refused");
  assert.throws(() => v3CopiesFromLog(log, ["13"]), /v3-13/, "a failed entry is not a publication");
  assert.throws(() => v3CopiesFromLog(log, ["14"]), /two organizers/);
});

test("a v2-only story joins v3 only when --only names it, on its own run id, with its Gemini photos", () => {
  const river = "surabaya-river-cleanup";
  assert.ok(USDC_EXTRA_ORGANIZERS[river] && Object.isFrozen(USDC_EXTRA_ORGANIZERS));
  assert.deepEqual(pack.causes.find(cause => cause.slug === river)!.photos.map(photo => photo.file),
    [1, 2, 3].map(n => `photos/${river}-${n}.jpg`), "realistic photos, never drawn covers");
  // Without --only (and with --only naming photo causes) the 12-cause run is unchanged, so usdc-9ab022f2 resumes.
  const twelve = assignUsdcCauses(pack, null);
  assert.ok(!twelve.some(item => item.slug === river));
  assert.ok(!assignUsdcCauses(pack, ["hue-physiotherapy"]).some(item => item.slug === river));
  const only = assignUsdcCauses(pack, [river]);
  assert.deepEqual(only.map(item => [item.slug, item.organizer]), [[river, USDC_EXTRA_ORGANIZERS[river]]]);
  assert.notEqual(usdcRunId(only), usdcRunId(twelve));
});

test("a USDC goal is the USD goal exactly: cents x 100,000 base units, never through a quote", () => {
  assert.equal(usdcGoalUnits(145_000), 14_500_000_000n);
  assert.equal(usdcGoalUnits(1), 100_000n);
  assert.throws(() => usdcGoalUnits(0), /positive/);
  assert.throws(() => usdcGoalUnits(1.5), /whole number/);
});

test("--deployment v3 takes no organizers, run ids or quote; the copy commands take only their own flags", () => {
  const dry = parseSeedArgs(["--deployment", "v3"]);
  assert.ok(dry !== "help" && dry.deployment === "v3" && dry.mode === "dry-run");
  const run = parseSeedArgs(["--deployment", "V3", "--execute", "--network", "testnet", "--limit", "1"]);
  assert.ok(run !== "help" && run.deployment === "v3" && run.mode === "execute" && run.limit === 1);
  assert.throws(() => parseSeedArgs(["--deployment", "v1"]), /v2 \(XLM\) or v3/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--organizers", "imam"]), /fixed organizer/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--fresh"]), /needs --only/);
  const copy = parseSeedArgs(["--deployment", "v3", "--only", "lombok-solar-lamps,cianjur-toddler-breakfast", "--fresh", "--execute", "--network", "testnet"]);
  assert.ok(copy !== "help" && copy.fresh && copy.only?.length === 2 && copy.runId === null);
  const named = parseSeedArgs(["--deployment", "v3", "--only", "lombok-solar-lamps", "--fresh", "--run-id", "usdc-fresh-dec"]);
  assert.ok(named !== "help" && named.runId === "usdc-fresh-dec");
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--only", "lombok-solar-lamps", "--run-id", "usdc-x"]), /needs --fresh/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--only", "lombok-solar-lamps", "--fresh", "--run-id", "first"]), /run-id/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--quote", "0.3"]), /fixed organizer/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--execute"]), /needs --network testnet/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--execute", "--network", "testnet", "--offline"]), /dry-run only/);
  const unlist = parseSeedArgs(["--unlist-xlm-copies", "--execute", "--network", "testnet", "--flipped-at", "2026-12-20T03:00:00Z"]);
  assert.ok(unlist !== "help" && unlist.xlmCopies === true && unlist.flippedAt === "2026-12-20T03:00:00Z");
  const relist = parseSeedArgs(["--relist-xlm-copies"]);
  assert.ok(relist !== "help" && relist.xlmCopies === false);
  assert.throws(() => parseSeedArgs(["--unlist-xlm-copies", "--relist-xlm-copies"]), /not both/);
  assert.throws(() => parseSeedArgs(["--relist-xlm-copies", "--flipped-at", "2026-12-20T03:00:00Z"]), /needs --unlist-xlm-copies/);
  assert.throws(() => parseSeedArgs(["--unlist-xlm-copies", "--organizer", "imam"]), /takes only/);
  assert.throws(() => parseSeedArgs(["--unlist-xlm-copies", "--execute"]), /needs --network testnet/);
  const waived = parseSeedArgs(["--unlist-xlm-copies", "--execute", "--network", "testnet", "--flipped-at", "2026-12-07T08:00:00Z", "--owner-waived-72h"]);
  assert.ok(waived !== "help" && waived.waiveStableWait === true);
  assert.throws(() => parseSeedArgs(["--relist-xlm-copies", "--owner-waived-72h"]), /needs --unlist-xlm-copies/);
  assert.throws(() => parseSeedArgs(["--deployment", "v3", "--owner-waived-72h"]), /needs --unlist-xlm-copies/);
});

test("the copy list is exactly the 25 XLM seed causes v2-42..66, each with the account that created it", () => {
  assert.deepEqual(XLM_COPIES.map(copy => Number(copy.campaignId)), Array.from({ length: 25 }, (_, index) => 42 + index));
  assert.ok(!XLM_COPIES.some(copy => Number(copy.campaignId) <= 41), "v2-6..41 were unlisted on 2026-12-04");
  assert.equal(XLM_COPIES.find(copy => copy.campaignId === "54")?.organizer, "ekofirmanto");
  assert.ok(Object.isFrozen(XLM_COPIES) && Object.isFrozen(USDC_ORGANIZERS));
});

test("the copy plan changes only listed campaigns of the right creator, and relist is the exact reverse", () => {
  const wallet = (name: string) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, name.length)).publicKey();
  const copies = [{ campaignId: "42", organizer: "intanlestari" }, { campaignId: "43", organizer: "intanlestari" },
    { campaignId: "44", organizer: "rizkymaulana" }, { campaignId: "45", organizer: "ekofirmanto" }, { campaignId: "46", organizer: "nobody" },
    { campaignId: "47", organizer: "ekofirmanto" }];
  const wallets = new Map([["intanlestari", wallet("intanlestari")], ["rizkymaulana", wallet("rizkymaulana")], ["ekofirmanto", wallet("ekofirmanto")]]);
  const chain = new Map([
    ["42", { creator: wallet("intanlestari"), unlisted: false, state: "AwaitingProof" }],
    ["43", { creator: wallet("intanlestari"), unlisted: true, state: "Funding" }],
    ["44", { creator: wallet("ekofirmanto"), unlisted: false, state: "Funding" }],
    ["45", { creator: wallet("ekofirmanto"), unlisted: false, state: "Released" }],
    ["46", { creator: wallet("nobody"), unlisted: false, state: "Funding" }],
    ["47", null],
  ]);
  const unlist = planXlmCopies(copies, wallets, chain, true);
  assert.deepEqual(unlist.map(row => [row.campaignId, row.action]), [["42", "change"], ["43", "skip"], ["44", "skip"], ["45", "skip"], ["46", "skip"], ["47", "skip"]]);
  assert.match(unlist[1].reason, /already unlisted/);
  assert.match(unlist[2].reason, /created on chain by/);
  assert.match(unlist[3].reason, /Released/);
  assert.match(unlist[4].reason, /did not resolve/);
  assert.match(unlist[5].reason, /could not be read/);
  const relist = planXlmCopies(copies, wallets, chain, false);
  assert.deepEqual(relist.filter(row => row.action === "change").map(row => row.campaignId), ["43"]);
  assert.match(relist[0].reason, /already listed/);
});

test("unlisting the copies needs the flip time and 72 h stable since it", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  assert.throws(() => assertStableSinceFlip(null, now), /needs --flipped-at/);
  assert.throws(() => assertStableSinceFlip("yesterday", now), /needs --flipped-at/);
  assert.throws(() => assertStableSinceFlip("2026-12-24T00:00:00Z", now), /future/);
  assert.throws(() => assertStableSinceFlip("2026-12-21T12:00:00Z", now), /not been stable for 72 h/);
  assert.doesNotThrow(() => assertStableSinceFlip(new Date(now.getTime() - XLM_COPIES_STABLE_MS).toISOString(), now));
  // --owner-waived-72h: no wait, but the flip time must still be a real past time.
  assert.doesNotThrow(() => assertStableSinceFlip("2026-12-21T12:00:00Z", now, 0));
  assert.throws(() => assertStableSinceFlip(null, now, 0), /needs --flipped-at/);
  assert.throws(() => assertStableSinceFlip("2026-12-24T00:00:00Z", now, 0), /future/);
});

test("the run enters the USDC preview for its organizers in this process only, and never overrides default", () => {
  const env: Record<string, string | undefined> = { SALAPI_USDC_ROLLOUT_OWNERS: " a ,b" };
  assert.equal(enterUsdcPreview(["b", "c"], env), "preview");
  assert.equal(env.SALAPI_USDC_ROLLOUT, "preview");
  assert.deepEqual(env.SALAPI_USDC_ROLLOUT_OWNERS!.split(","), ["a", "b", "c"]);
  const flipped: Record<string, string | undefined> = { SALAPI_USDC_ROLLOUT: "default" };
  assert.equal(enterUsdcPreview(["c"], flipped), "default");
  assert.equal(flipped.SALAPI_USDC_ROLLOUT_OWNERS, undefined);
});

test("preflight labels: the app's photo kinds, and the Circle Testnet USDC issuer the app uses", () => {
  assert.equal(organizerPhotoState({ kind: "custom" }), "custom photo");
  assert.equal(organizerPhotoState({ kind: "google" }), "Google photo");
  assert.equal(organizerPhotoState({ kind: "initials" }), "initials");
  const source = readFileSync(new URL("../lib/wallet-activity.ts", import.meta.url), "utf8");
  assert.ok(source.includes(`USDC_TESTNET_ISSUER = "${USDC_ISSUER}"`));
});

// K14 (bbf7a55a, 20 Dec 2026): an account on USDC creates on v4 (split claims); v3 keeps its causes and takes no new ones.
test("a USDC dry run goes through the app's own create path: v4 contract, USDC token, exact goal, v4 metadata, catalog accepted; v3 takes no new cause", async t => {
  // The launch review looks up the organizer's USDC line on Horizon; this made-up wallet has no account.
  const horizon = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  const saved = { rollout: process.env.SALAPI_USDC_ROLLOUT, owners: process.env.SALAPI_USDC_ROLLOUT_OWNERS };
  process.env.NEXT_PUBLIC_SITE_URL = "https://salapi.app";
  const address = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
  const organizer = { ownerId: "00000000-0000-4000-8000-0000000000a3", address, username: "patriciaaquino" };
  const now = BigInt(Math.floor(Date.now() / 1000));
  // The seed CLI and its types still name only v2 and v3; the runtime takes any pinned deployment.
  const runtime = (deployment: string) => createSeedRuntime({ mode: "dry-run", organizer, deployment: deployment as "v3", supabaseUrl: "https://fixture.supabase.co",
    signer: async () => { throw new Error("no signing in tests"); },
    offlineChain: (_id, method) => ({ version: deployment === "v4" ? 3 : 2, token: usdcSac,
      clock: now, resolve: address, username_of: organizer.username } as Record<string, unknown>)[method] });
  try {
    delete process.env.SALAPI_USDC_ROLLOUT; delete process.env.SALAPI_USDC_ROLLOUT_OWNERS;
    const cause = pack.causes.find(item => item.slug === "hue-physiotherapy")!;
    // Outside the preview the app refuses a USDC draft for this account: the seed cannot write to USDC by accident.
    for (const deployment of ["v3", "v4"])
      await assert.rejects(planCause(runtime(deployment), organizer, cause, 0), /Save draft: Cause deployment is not configured/);
    assert.equal(enterUsdcPreview([organizer.ownerId]), "preview");
    await assert.rejects(planCause(runtime("v3"), organizer, cause, 0), /Save draft: Cause deployment is not configured/);
    const plan = await planCause(runtime("v4"), organizer, cause, 0);
    assert.equal(plan.contractId, v4);
    assert.equal(plan.asset, "USDC");
    assert.equal(plan.create.config.token, usdcSac);
    assert.equal(plan.goalExact, true);
    assert.equal(plan.goalUnits, usdcGoalUnits(cause.goalCents).toString());
    assert.match(plan.metadataUri, /^https:\/\/salapi\.app\/api\/public\/cause-campaign-v4\/metadata\//);
    assert.equal(plan.catalogAccepted, true);
    assert.equal(plan.create.photoCount, 3);
    assert.deepEqual(horizon.mock.calls.map(call => String(call.arguments[0])), [`https://horizon-testnet.stellar.org/accounts/${address}`]);
    assert.deepEqual(plan.uploads.map(file => file.file), [1, 2, 3].map(n => `photos/${cause.slug}-${n}.jpg`));
    // No "example" label anywhere a donor sees it: the on-chain title and summary are the pack's own text.
    assert.equal(plan.create.title, cause.title);
    assert.doesNotMatch(`${plan.create.title} ${plan.create.summary} ${plan.metadataJson}`, /\b(example|contoh|AI concept)\b/i);
  } finally {
    if (saved.rollout === undefined) delete process.env.SALAPI_USDC_ROLLOUT; else process.env.SALAPI_USDC_ROLLOUT = saved.rollout;
    if (saved.owners === undefined) delete process.env.SALAPI_USDC_ROLLOUT_OWNERS; else process.env.SALAPI_USDC_ROLLOUT_OWNERS = saved.owners;
  }
});
