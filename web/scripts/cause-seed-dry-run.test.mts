import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import { marketUsdToStroops } from "../lib/money.ts";
import { causeSummaryText, type CausePack } from "./seed/cause-pack.ts";
import { DRAFTS_TABLE, balanceCheck, classifyExisting, createSeedRuntime, parseSeedArgs, planCause, siteOrigin, simulatedCampaignRecord } from "./seed-cause-v2.mts";

const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as CausePack;
const site = "https://salapi.app";
const v2 = "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z";
const xlmSac = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
const organizer = { ownerId: "00000000-0000-4000-8000-000000000042", address: wallet, username: "imam" };
const quote = 0.25;
const now = BigInt(Math.floor(Date.now() / 1000));

function offlineRuntime() {
  process.env.NEXT_PUBLIC_SITE_URL = site;
  return createSeedRuntime({ mode: "dry-run", organizer, quoteUsdPerXlm: quote, supabaseUrl: "https://fixture.supabase.co",
    signer: async () => { throw new Error("no signing in tests"); },
    offlineChain: (_id, method) => ({ version: 2, token: xlmSac, clock: now, resolve: wallet, username_of: "imam" } as Record<string, unknown>)[method] });
}

test("arguments default to a dry run and execute demands an organizer and Testnet", () => {
  const defaults = parseSeedArgs([]);
  assert.ok(defaults !== "help" && defaults.mode === "dry-run" && defaults.organizer === null && defaults.limit === null);
  const run = parseSeedArgs(["--execute", "--organizer", "@Imam", "--network", "testnet", "--limit", "1"]);
  assert.ok(run !== "help" && run.mode === "execute" && run.organizer === "imam" && run.limit === 1);
  assert.throws(() => parseSeedArgs(["--execute", "--network", "testnet"]), /needs --organizer/);
  assert.throws(() => parseSeedArgs(["--execute", "--organizer", "imam"]), /needs --network testnet/);
  assert.throws(() => parseSeedArgs(["--execute", "--organizer", "imam", "--network", "public"]), /Only --network testnet/);
  assert.throws(() => parseSeedArgs(["--organizer", "imam", "--network", "mainnet"]), /Only --network testnet/);
  assert.throws(() => parseSeedArgs(["--execute", "--organizer", "imam", "--network", "testnet", "--offline"]), /dry-run only/);
  assert.throws(() => parseSeedArgs(["--limit", "0"]), /positive whole number/);
  assert.throws(() => parseSeedArgs(["--delay-ms", "500"]), /at least/);
  assert.throws(() => parseSeedArgs(["--no-disclosure"]), /Unknown argument/);
  assert.equal(parseSeedArgs(["--help"]), "help");
});

test("--organizers lists the run's organizers; --organizer still works; --fresh, --run-id and --unlist-old are checked", () => {
  const spread = parseSeedArgs(["--organizers", "meizasalsabila, @PrimeLendrow,carlovaldez,imam,marioraffael", "--fresh"]);
  assert.ok(spread !== "help");
  assert.deepEqual(spread.organizers, ["meizasalsabila", "primelendrow", "carlovaldez", "imam", "marioraffael"]);
  assert.equal(spread.organizer, null);
  assert.equal(spread.fresh, true);
  const single = parseSeedArgs(["--organizer", "imam"]);
  assert.ok(single !== "help" && single.organizer === "imam");
  assert.deepEqual(single.organizers, ["imam"]);
  const run = parseSeedArgs(["--execute", "--organizers", "imam,carlovaldez", "--network", "testnet", "--fresh", "--friendbot-if-needed"]);
  assert.ok(run !== "help" && run.mode === "execute" && run.friendbotIfNeeded);
  assert.throws(() => parseSeedArgs(["--organizer", "imam", "--organizers", "imam"]), /not both/);
  assert.throws(() => parseSeedArgs(["--organizers", "imam,imam"]), /twice/);
  assert.throws(() => parseSeedArgs(["--organizers", "imam,x"]), /x is not/);
  assert.throws(() => parseSeedArgs(["--organizers", "imam", "--run-id", "spread-a"]), /needs --fresh/);
  assert.throws(() => parseSeedArgs(["--organizers", "imam", "--fresh", "--run-id", "first"]), /run-id/);
  const unlist = parseSeedArgs(["--unlist-old", "--organizer", "imam"]);
  assert.ok(unlist !== "help" && unlist.unlistOld && unlist.mode === "dry-run");
  assert.equal(unlist.fromRunId, "first", "--unlist-old defaults to the first run");
  assert.throws(() => parseSeedArgs(["--unlist-old"]), /exactly one/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizers", "imam,carlovaldez"]), /exactly one/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--fresh"]), /takes only/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--execute"]), /needs --network testnet/);
});

test("--from-run names the logged run --unlist-old reads, and is accepted only with --unlist-old", () => {
  const later = parseSeedArgs(["--unlist-old", "--from-run", "Spread-458532A9", "--organizer", "imam", "--network", "testnet"]);
  assert.ok(later !== "help" && later.unlistOld && later.fromRunId === "spread-458532a9" && later.mode === "dry-run");
  const first = parseSeedArgs(["--unlist-old", "--from-run", "first", "--organizer", "imam"]);
  assert.ok(first !== "help" && first.fromRunId === "first");
  const run = parseSeedArgs(["--execute", "--network", "testnet", "--unlist-old", "--from-run", "spread-458532a9", "--organizer", "imam", "--limit", "2"]);
  assert.ok(run !== "help" && run.mode === "execute" && run.fromRunId === "spread-458532a9" && run.limit === 2);
  assert.equal((parseSeedArgs(["--organizers", "imam", "--fresh"]) as Exclude<ReturnType<typeof parseSeedArgs>, "help">).fromRunId, "first");
  assert.throws(() => parseSeedArgs(["--from-run", "spread-458532a9", "--organizer", "imam"]), /--from-run needs --unlist-old/);
  assert.throws(() => parseSeedArgs(["--from-run", "spread-458532a9", "--organizers", "imam", "--fresh"]), /--from-run needs --unlist-old/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--from-run"]), /--from-run needs a value/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--from-run", "--execute"]), /--from-run needs a value/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--from-run", "x"]), /logged run id/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--from-run", "spread/../x"]), /logged run id/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--organizer", "imam", "--from-run", "a", "--from-run", "b"]), /Duplicate --from-run/);
  assert.throws(() => parseSeedArgs(["--unlist-old", "--from-run", "spread-458532a9", "--organizer", "imam", "--fresh"]), /takes only --organizer, --from-run,/);
});

test("the site origin must be the public https catalog origin", () => {
  assert.equal(siteOrigin("https://salapi.app"), site);
  assert.equal(siteOrigin(""), site);
  assert.throws(() => siteOrigin("http://salapi.app"), /public https origin/);
  assert.throws(() => siteOrigin("https://localhost:3000"), /public https origin/);
  assert.throws(() => siteOrigin("https://salapi.app/causes"), /public https origin/);
});

test("the dry run builds create() arguments and metadata through the real /create pipeline, and the catalog accepts them", async () => {
  const runtime = offlineRuntime();
  const chosen = [pack.causes.find(cause => !cause.recurring)!, pack.causes.find(cause => cause.recurring && cause.stages!.length === 3)!,
    pack.causes.find(cause => cause.country === "VN" && cause.recurring)!];
  for (const [index, cause] of chosen.entries()) {
    const plan = await planCause(runtime, organizer, cause, index);
    const c = plan.create;
    assert.equal(plan.contractId, v2);
    assert.equal(plan.source, wallet);
    assert.deepEqual(c.config, { creator: wallet, beneficiary: wallet, token: xlmSac, organizerFeeBps: cause.organizerFeeBps,
      fundingDeadline: String(Math.floor(Date.parse(plan.fundingDeadline) / 1000)), recurring: cause.recurring });
    assert.equal(c.title, cause.title);
    assert.equal(c.category, cause.category);
    assert.equal(c.summary, causeSummaryText(cause.story), "the seed and /create derive the same on-chain summary");
    assert.equal(c.metadataUri, `${site}/api/public/cause-campaign-v2/metadata/${plan.draftId}`);
    assert.equal(c.metadataHash, plan.metadataHash);
    assert.equal(createHash("sha256").update(plan.metadataJson).digest("hex"), plan.metadataHash);
    assert.equal(c.photoCount, 3);
    const stages = cause.recurring ? cause.stages!.map(stage => ({ title: stage.title, cents: stage.amountCents })) : [{ title: "One-time payout", cents: cause.goalCents }];
    assert.deepEqual(c.terms.map(term => term.title), stages.map(stage => stage.title));
    assert.deepEqual(c.terms.map(term => term.amountStroops), stages.map(stage => {
      const value = marketUsdToStroops(`${Math.floor(stage.cents / 100)}.${String(stage.cents % 100).padStart(2, "0")}`, quote);
      return value!.toString();
    }));
    if (cause.recurring) assert.ok(c.terms.every(term => BigInt(term.dueDate) > BigInt(c.config.fundingDeadline)));
    else assert.equal(c.terms[0].dueDate, "0");
    const metadata = JSON.parse(plan.metadataJson);
    assert.equal(metadata.story, cause.story, "nothing is appended to the story");
    assert.deepEqual(metadata.beneficiary, { kind: cause.beneficiary.kind, name: cause.beneficiary.name, location: cause.location,
      about: cause.beneficiary.about, links: "", username: "imam", wallet });
    assert.equal(metadata.goal.usdCents, cause.goalCents);
    assert.deepEqual(metadata.beneficiaryProofs, []);
    assert.equal(metadata.media.length, 3);
    assert.deepEqual(metadata.media.map((file: { cover: boolean }) => file.cover), [true, false, false]);
    for (const file of metadata.media) {
      assert.match(file.url, /^https:\/\/fixture\.supabase\.co\/storage\/v1\/object\/public\/cause-campaign-v1-media\/public\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/);
      assert.equal(file.mimeType, "image/jpeg");
      assert.equal(file.width, 1500);
      assert.equal(file.height, 1000);
    }
    assert.equal(plan.imageSource, cause.photos ? "photos" : "covers");
    assert.deepEqual(plan.uploads.map(file => file.type), cause.photos ? ["image/jpeg", "image/jpeg", "image/jpeg"] : ["image/webp", "image/webp", "image/webp"]);
    assert.equal(plan.catalogAccepted, true, `${cause.slug} is a verified catalog publication`);
  }
  assert.deepEqual(runtime.prepared.map(call => call.method), ["create", "create", "create"], "only create() is prepared");
});

test("a dry run can never sign or submit", async () => {
  const runtime = offlineRuntime();
  assert.throws(() => (runtime.stellar.submitPreparedContractCallAs as unknown as () => void)(), /Dry run never calls/);
  assert.throws(() => (runtime.stellar.invokeAs as unknown as () => void)(), /Dry run never calls/);
  const result = await runtime.actions.causeV2ConfirmPublish("00000000-0000-4000-8000-000000000001");
  assert.equal(result.ok, false);
});

test("the catalog check is meaningful: a chain record that differs from the metadata is rejected", async () => {
  const runtime = offlineRuntime();
  const cause = pack.causes[0];
  const plan = await planCause(runtime, organizer, cause, 0);
  const call = runtime.prepared[0];
  const stored = await runtime.drafts.readPublishedCatalogCause(v2, plan.draftId);
  assert.ok(stored);
  const good = runtime.parse.parseCauseV2Campaign(simulatedCampaignRecord(call.args, 1n, now));
  assert.ok(runtime.causeV2.projectCauseV2CatalogCause(good, stored, v2));
  assert.equal(runtime.causeV2.projectCauseV2CatalogCause({ ...good, title: `${good.title}!` }, stored, v2), null);
  assert.equal(runtime.causeV2.projectCauseV2CatalogCause({ ...good, photoCount: 4 }, stored, v2), null);
  assert.equal(runtime.causeV2.projectCauseV2CatalogCause({ ...good, metadataHash: "a".repeat(64) }, stored, v2), null);
  const row = runtime.memory!.memory.rows(DRAFTS_TABLE).find(item => item.draft_id === plan.draftId)!;
  assert.equal(row.status, "published");
  assert.equal(row.creator_wallet, wallet);
  assert.equal(row.beneficiary_wallet, wallet);
});

test("execute is idempotent per title and organizer: published is skipped, submitted is reconciled, unknown chain records stop the run", () => {
  const cause = { title: pack.causes[0].title };
  const row = (status: string, id = "1") => ({ draft_id: `draft-${id}`, status, campaign_id: status === "published" ? "77" : null, transaction_hash: "b".repeat(64), form_data: { title: cause.title } });
  const other = { draft_id: "x", status: "published", campaign_id: "5", transaction_hash: "c".repeat(64), form_data: { title: "Another cause" } };
  const chain = [{ id: "77", title: cause.title, creator: wallet, metadataUri: "" }];
  assert.deepEqual(classifyExisting(cause, [other], [], wallet), { kind: "new" });
  assert.deepEqual(classifyExisting(cause, [row("failed", "2"), row("published")], chain, wallet), { kind: "published", draftId: "draft-1", campaignId: "77", transactionHash: "b".repeat(64) });
  assert.deepEqual(classifyExisting(cause, [row("submitted")], chain, wallet), { kind: "submitted", draftId: "draft-1" });
  assert.deepEqual(classifyExisting(cause, [row("media_uploaded")], [], wallet), { kind: "resume", draftId: "draft-1" });
  assert.deepEqual(classifyExisting(cause, [], chain, wallet), { kind: "conflict", campaignIds: ["77"] });
  assert.deepEqual(classifyExisting(cause, [], [{ ...chain[0], creator: Keypair.random().publicKey() }], wallet), { kind: "new" }, "another organizer's title is not ours");
});

test("a --fresh run re-creates a cause an earlier run published, and still resumes or reconciles only its own drafts", () => {
  const cause = { title: pack.causes[1].title };
  const old = { draft_id: "old", status: "published", campaign_id: "7", transaction_hash: "b".repeat(64), form_data: { title: cause.title } };
  const chain = [{ id: "7", title: cause.title, creator: wallet, metadataUri: "" }];
  assert.equal(classifyExisting(cause, [old], chain, wallet).kind, "published", "without --fresh the first run's campaign is skipped");
  assert.deepEqual(classifyExisting(cause, [old], chain, wallet, new Set()), { kind: "new" }, "with --fresh it is created again");
  const mine = { draft_id: "new", status: "published", campaign_id: "40", transaction_hash: "c".repeat(64), form_data: { title: cause.title } };
  const both = [...chain, { id: "40", title: cause.title, creator: wallet, metadataUri: "" }];
  assert.deepEqual(classifyExisting(cause, [mine, old], both, wallet, new Set(["new"])), { kind: "published", draftId: "new", campaignId: "40", transactionHash: "c".repeat(64) });
  assert.deepEqual(classifyExisting(cause, [{ ...mine, status: "submitted", campaign_id: null }, old], chain, wallet, new Set(["new"])), { kind: "submitted", draftId: "new" });
  assert.deepEqual(classifyExisting(cause, [{ ...old, draft_id: "stale", status: "prepared", campaign_id: null }], [], wallet, new Set()), { kind: "new" },
    "an unfinished draft from another run is not resumed");
  assert.deepEqual(classifyExisting(cause, [{ ...mine, status: "media_uploaded", campaign_id: null }, old], chain, wallet, new Set(["new"])), { kind: "resume", draftId: "new" });
  assert.deepEqual(classifyExisting(cause, [old], both, wallet, new Set()), { kind: "conflict", campaignIds: ["40"] },
    "a same-title campaign no publication row explains still stops the run");
});

test("the dry-run unlist goes through the app's Settings prepare step and builds exactly set_unlisted(id, true)", async () => {
  let record: Record<string, unknown> | null = null;
  process.env.NEXT_PUBLIC_SITE_URL = site;
  const runtime = createSeedRuntime({ mode: "dry-run", organizer, quoteUsdPerXlm: quote, supabaseUrl: "https://fixture.supabase.co",
    signer: async () => { throw new Error("no signing in tests"); },
    offlineChain: (_id, method) => method === "campaign" ? record : ({ version: 2, token: xlmSac, clock: now, resolve: wallet, username_of: "imam",
      payout_attestation_key: new Uint8Array(32).fill(1) } as Record<string, unknown>)[method] });
  await planCause(runtime, organizer, pack.causes[0], 0);
  record = simulatedCampaignRecord(runtime.prepared[0].args, 6n, now) as unknown as Record<string, unknown>;
  const before = runtime.prepared.length;
  const prepared = await runtime.manage().causeV2PrepareManageAction("6", "unlist", true);
  assert.deepEqual(prepared.ok ? "ok" : prepared.error, "ok");
  const call = runtime.prepared[before];
  assert.equal(call.method, "set_unlisted");
  assert.equal(call.source, wallet);
  assert.equal(call.contractId, v2);
  assert.deepEqual(call.args.map(arg => scValToNative(arg)), [6n, true]);
  record = { ...record, config: { ...(record.config as Record<string, unknown>), creator: Keypair.random().publicKey() } };
  const refused = await runtime.manage().causeV2PrepareManageAction("6", "unlist", true);
  assert.equal(refused.ok, false, "another organizer's campaign is refused by the app's own check");
  const confirm = await runtime.manage().causeV2ConfirmManageAction("00000000-0000-4000-8000-000000000001", "unlist");
  assert.equal(confirm.ok, false, "a dry run can never confirm");
});

test("the balance check budgets two times the per-create fee plus the reserve", () => {
  const enough = balanceCheck(1_000_000_000n, 24, []);
  assert.equal(enough.perCreateFeeStroops, "10000000");
  assert.equal(enough.requiredStroops, String(24n * 10_000_000n * 2n + 20_000_000n));
  assert.equal(enough.enough, true);
  assert.equal(balanceCheck(null, 1, []).enough, false);
  assert.equal(balanceCheck(100_000_000n, 24, [3_000_000n, 9_000_000n]).perCreateFeeStroops, "9000000");
  assert.equal(balanceCheck(100_000_000n, 24, [9_000_000n]).enough, false);
});
