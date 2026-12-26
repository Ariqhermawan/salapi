import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { causeFeeClaimStatus, causeHeldFeeStroops, parseCauseFeeClaims, parseCauseV2Campaign, parseCauseV2OwnedCampaignPage } from "../lib/cause-campaign-v2.ts";
import { selectCauseV2PayoutKycMode } from "../lib/cause-v2-kyc-mode.ts";
import { causeV2ManageApplied, causeV2ManageSnapshot, CAUSE_V2_MANAGE_METHODS, CAUSE_V2_MANAGE_OPERATION,
  checkCauseV2ManageAction, parseCauseV2ManageAction, type CauseV2ManageCampaign,
  causeKycFromStatuses, furthestIdentityCheck, readCauseKyc, readIdentityCheck, CAUSE_KYC_LABEL, CAUSE_KYC_ACTION, causeV2Proof, causeV2ProofOpen, causeV2Claimable,
  causeV2StageViews, causeV2ClaimMissing, causeV2Turn, type CauseV2PayoutCampaign,
  causeKycSoon, causeKycSoonNote, CAUSE_KYC_NOTE, CAUSE_KYC_SOON_MANAGE_NOTE, CAUSE_KYC_SOON_NOTE, CAUSE_KYC_SOON_WAIVER_NOTE } from "../lib/cause-v2-manage.ts";
import { causeV2ProofDue, causeV2RefundsOpenedAt } from "../lib/cause-v2-view.ts";
import { CAUSE_ORGANIZER_COPY } from "../lib/i18n/cause-organizer.ts";
import { checkedCauseV2UpdateText } from "../lib/cause-v2-updates.ts";
import { CAUSE_V2_EDIT_METHODS, causeV2EditSecondsLeft, causeV2EditSnapshot, causeV2GoalCents, checkCauseV2EditAllowed,
  type CauseV2EditCampaign } from "../lib/cause-v2-edit.ts";
import { appRequire } from "./app-require.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const ownerWallet = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const otherWallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";

function v2Campaign(id: number, creator: string, metadataUri = "https://salapi.app/api/public/cause-campaign-v2/metadata/test") {
  return {
    id: BigInt(id), config: { creator, beneficiary: otherWallet,
      token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      organizer_fee_bps: 0, funding_deadline: 1_900_000_000n, recurring: false },
    title: "Community meals", category: "Community",
    summary: "Meals for neighbors who need support during a difficult month.", metadata_uri: metadataUri,
    metadata_hash: new Uint8Array(32).fill(1), photo_count: 3, created_at: 1_800_000_000n,
    state: ["Funding"], total: 0n, net_total: 0n, donor_count: 0, goal: 1_000n, escrow: 0n,
    stages: [{ amount: 1_000n, due_date: 0n, title: "One-time payout", funded: 0n, gross_funded: 0n,
      vault_fee: 0n, salapi_fee: 0n, organizer_fee: 0n, proof_hash: null, proof_uri: "",
      review_deadline: 0n, ratings_count: 0, ratings_sum: 0, approved: false, released: false, approved_at: null }],
    current_stage: 0, funding_closed_at: null, last_release_at: null, review_deadline: 0n,
    proof_hash: null, proof_uri: "", ratings_count: 0, ratings_sum: 0, paused: false, unlisted: false,
    refund_started: false,
  };
}

test("Cause v2 owner history skips malformed legacy rows owned by another wallet", () => {
  const owned = v2Campaign(4, ownerWallet);
  const legacy = v2Campaign(3, otherWallet, "legacy://old-test-campaign");
  assert.throws(() => parseCauseV2Campaign(legacy), /metadata URI/);
  const page = parseCauseV2OwnedCampaignPage([owned, legacy], ownerWallet, "0");
  assert.deepEqual(page.causes.map(cause => cause.id), ["4"]);
  assert.equal(page.nextBefore, null);
});

test("Cause v2 owner history keeps the on-chain cursor and rejects invalid ordering", () => {
  const rows = Array.from({ length: 20 }, (_, index) => v2Campaign(20 - index,
    index === 0 ? ownerWallet : otherWallet, index === 0 ? undefined : "legacy://old-test-campaign"));
  const page = parseCauseV2OwnedCampaignPage(rows, ownerWallet, "21");
  assert.deepEqual(page.causes.map(cause => cause.id), ["20"]);
  assert.equal(page.nextBefore, "1");
  assert.throws(() => parseCauseV2OwnedCampaignPage([v2Campaign(2, ownerWallet), v2Campaign(3, otherWallet)], ownerWallet, "0"),
    /history could not be verified/);
});

test("Cause v2 owner history skips causes created by a contract (smart wallet) and keeps their cursor", () => {
  // The USDC deployment's causes #17/#18 were created by a Soroban smart wallet: creator and beneficiary are `C…`.
  const smartWallet = "CD6GFAOH4NXBZOKEGJI5Q3DL3JL7AGJWU4YNF2TT4ZVQ3AB4H2RDWUO6";
  const contractRow = (id: number) => {
    const row = v2Campaign(id, smartWallet);
    return { ...row, config: { ...row.config, beneficiary: smartWallet }, unlisted: true };
  };
  assert.throws(() => parseCauseV2Campaign(contractRow(18)), /organizer/);
  const page = parseCauseV2OwnedCampaignPage([contractRow(18), contractRow(17), v2Campaign(16, ownerWallet),
    v2Campaign(15, otherWallet)], ownerWallet, "0");
  assert.deepEqual(page.causes.map(cause => cause.id), ["16"]);
  assert.equal(page.nextBefore, null);

  // A full page that ends on a contract-created row still hands its id on as the cursor.
  const full = Array.from({ length: 20 }, (_, index) => index === 19 ? contractRow(1) : v2Campaign(20 - index,
    index % 2 ? ownerWallet : otherWallet));
  assert.equal(parseCauseV2OwnedCampaignPage(full, ownerWallet, "0").nextBefore, "1");
  // Contract-created rows still take part in the ordering check.
  assert.throws(() => parseCauseV2OwnedCampaignPage([v2Campaign(2, ownerWallet), contractRow(3)], ownerWallet, "0"),
    /history could not be verified/);
});

test("Cause v2 owner history still rejects a malformed creator", () => {
  for (const creator of ["", "not-an-address", ownerWallet.toLowerCase(), "M" + ownerWallet.slice(1), 7])
    assert.throws(() => parseCauseV2OwnedCampaignPage([v2Campaign(2, ownerWallet), v2Campaign(1, creator as string)],
      ownerWallet, "0"), /Invalid Cause v2 owner history/);
});

test("explicit Testnet waiver is prepared without an identity check or an attestor write", async () => {
  let reads = 0;
  const mode = await selectCauseV2PayoutKycMode({
    waiverOptIn: true,
    waiverEnabled: true,
    readPass: async () => { reads += 1; return null; },
    recordPass: async () => assert.fail("No pass was returned."),
  });
  assert.equal(mode, "testnet_waiver");
  assert.equal(reads, 0);
});

test("an opted-in waiver still fails closed when the Testnet method is disabled", async () => {
  let reads = 0;
  await assert.rejects(() => selectCauseV2PayoutKycMode({
    waiverOptIn: true,
    waiverEnabled: false,
    readPass: async () => { reads += 1; return null; },
    recordPass: async () => assert.fail("No pass was returned."),
  }), /Testnet-only KYC waiver is disabled/);
  assert.equal(reads, 0);
});

test("Identity check lookup failures remain fail-closed without an explicit Testnet waiver", async () => {
  await assert.rejects(() => selectCauseV2PayoutKycMode({
    waiverOptIn: false,
    waiverEnabled: true,
    readPass: async () => { throw new Error("The approval is unavailable."); },
    recordPass: async () => assert.fail("No pass was returned."),
  }), /The approval is unavailable/);
});

test("a passed identity check is recorded when no waiver is selected", async () => {
  let recordedPass: string | null = null;
  const mode = await selectCauseV2PayoutKycMode({
    waiverOptIn: false,
    waiverEnabled: true,
    readPass: async () => "approved-at-123",
    recordPass: async pass => { recordedPass = pass; },
  });
  assert.equal(mode, "identity");
  assert.equal(recordedPass, "approved-at-123");
});

test("ordinary create and donation routes use Cause v2 while V1 stays addressable", () => {
  const createPage = source("../app/create/page.tsx");
  const createScreen = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  const causeAlias = source("../app/cause/[id]/page.tsx");
  const manageAlias = source("../app/manage/[id]/[[...parts]]/page.tsx");
  const actions = source("../app/cause-v1-actions.ts");
  // New v1 causes are closed with new v1 donations: the legacy v1 wizard link opens the Cause v2 wizard.
  assert.match(createPage, /if \(versionValue === "v1"\) \{[\s\S]*?redirect\(kept \? `\/create\?\$\{kept\}` : "\/create"\);/);
  // PR-08: Create opens on the deployment this account creates on (Cause v2 while the USDC rollout is off).
  assert.match(createPage, /deployment = currentCauseDeployment\(ownerId\);/);
  assert.match(createPage, /const contractId = deployment\?\.contractId \?\? null;/);
  assert.doesNotMatch(createPage, /causeCampaignV1Id/);
  assert.match(createScreen, /version === 2 \? \(ownerId: unknown, draftId: unknown\) => causeV2PreparePublish\(ownerId, draftId, v2Contract\)/);
  assert.match(createScreen, /version === 1 \? `\$\{path\}&version=v1` : path/);
  // [C2] `v2-N` and `v3-N` name their deployment (lib/cause-deployment.ts); `v1-N` stays Cause v1.
  assert.match(causeAlias, /const route = causeV2RouteId\(id\);/);
  assert.match(causeAlias, /id\.startsWith\("v1-"\)/);
  assert.match(manageAlias, /if \(\/\^v\[234\]-\/\.test\(id\)\) \{\n[\s\S]*?const route = causeV2Route\(id\);\n\s+if \(!route\) notFound\(\);/);
  assert.match(manageAlias, /id\.startsWith\("v1-"\)/);
  for (const action of ["donate", "submit_proof", "rate", "release", "refund"])
    assert.match(actions + source("../app/cause-v2-actions.ts"), new RegExp(`cause_v2_${action}`));
});

test("Cause v2 stays pinned to its verified Testnet payout deployment", () => {
  const stellar = source("../lib/server/stellar.ts");
  assert.match(stellar, /causeCampaignV2: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z"/);
  assert.match(stellar, /const id = CONTRACTS\.causeCampaignV2/);
  assert.doesNotMatch(stellar, /CAUSE_CAMPAIGN_V2_CONTRACT_ID/);
  assert.match(stellar, /StrKey\.isValidContract\(id\) && id !== causeCampaignV1Id\(\)/);
  // Every reader takes Cause v2 from the registry, which takes it from this pinned id. Still no environment id: the
  // USDC rollout switch only selects among pinned ids (runtime checks in cause-deployments.test.mts).
  const registry = source("../lib/server/causeDeployments.ts");
  assert.match(registry, /key: "v2", contractId: causeCampaignV2Id\(\)/);
  // PR-06 pinned the USDC deployment to a read-back-verified constant (usdc-pins.test.mts), never an environment value.
  assert.match(registry, /key: "v3", contractId: CONTRACTS\.causeCampaignV3Usdc,/);
  assert.match(stellar, /causeCampaignV3Usdc: "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH"/);
  assert.doesNotMatch(registry, /process\.env/);
});

test("Cause v2 ratings encode the optional comment hash as Soroban None", () => {
  const action = source("../app/cause-v2-actions.ts");
  assert.equal((action.match(/xdr\.ScVal\.scvVoid\(\)/g) ?? []).length, 2);
  assert.doesNotMatch(action, /xdr\.ScVal\.scvVec\(\[\]\)/);
});

test("Cause v2 detail and profiles reuse verified story and signed-in reporting", () => {
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  const organizer = source("../components/screens/OrganizerProfileScreen.tsx");
  const server = source("../lib/server/causeCampaignV2.ts");
  const reports = source("../lib/server/causeReports.ts");
  const v1Detail = source("../components/screens/CauseV1DetailScreen.tsx");
  const v2Alias = source("../app/cause-v2/[id]/page.tsx");
  const causeAlias = source("../app/cause/[id]/page.tsx");
  assert.match(server, /story: typeof publication\.metadata\.story === "string" \? publication\.metadata\.story : campaign\.summary/);
  assert.match(server, /publicCauseV2ReportTarget/);
  // [C2] The saved id is the full route id (`v2-5`, `v3-5`), the same id the route page passes down.
  assert.match(detail, /const routeId = causeV2LinkId\(routeIdProp\);[\s\S]*?const savedId = routeId;/);
  assert.match(detail, /CauseV1ReportSheet[\s\S]+causeId=\{savedId\}/);
  assert.match(detail, /causeV1SignedInState\(\)/);
  // Share opens the generated poster sheet (prototype PosterSheet): Download, Share and Copy link.
  const posterSheet = source("../components/cause/CausePosterSheet.tsx");
  assert.match(detail, /<CausePosterSheet open=\{sharing\}/);
  assert.match(posterSheet, /shareCausePoster\(blob\.current, fileName, text\)/);
  assert.match(source("../lib/cause-poster.ts"), /navigator\.share/);
  // v2 and v3 report their own route id (`v2-5`, `v3-5`), Cause v1 its bare id [C11].
  assert.match(organizer, /const id = cause\.version === "v1" \? cause\.id : `\$\{cause\.version\}-\$\{cause\.id\}`;[\s\S]*?reportId: id,/);
  assert.match(reports, /publicCauseV2ReportTarget\(campaignId, causeDeployment\(causeReportDeployment\(causeId\)\)\)/);
  assert.match(reports, /publicCauseV1PublishedDetail\(campaignId\)/);
  assert.match(v1Detail, /export function CauseV1Sheet/);
  assert.match(v2Alias, /query\.report === "1"/);
  assert.match(causeAlias, /initialReport=\{report === "1"\}/);
});

test("V2 proof stays private until the exact hash and image are verified against Stellar", () => {
  const migration = source("../supabase/migrations/20261130140000_cause_campaign_v2.sql");
  const server = source("../lib/server/causeCampaignV2.ts");
  const action = source("../app/cause-v2-actions.ts");
  const proofRoute = source("../app/api/public/cause-campaign-v2/[id]/proof/[stage]/route.ts");
  const imageRoute = source("../app/api/public/cause-campaign-v2/[id]/proof/[stage]/image/route.ts");
  assert.match(migration, /values \('cause-campaign-v2-proof', 'cause-campaign-v2-proof', false/);
  assert.match(migration, /bucket_id <> 'cause-campaign-v2-proof'/);
  assert.match(server, /!stage\?\.proofHash \|\| stage\.proofUri !== expectedUri/);
  assert.match(server, /\.eq\("proof_hash", stage\.proofHash\).*\.eq\("proof_uri", expectedUri\).*\.eq\("status", "confirmed"\)/);
  assert.match(server, /createHash\("sha256"\)\.update\(data\.metadata_json\)/);
  assert.match(server, /storage\.download\(data\.storage_path\)/);
  assert.match(server, /fileHash !== image\.sha256/);
  assert.doesNotMatch(server, /getPublicUrl\(/);
  assert.match(action, /status: "prepared"/);
  assert.match(action, /stage\?\.proofHash !== p\.proofHash \|\| stage\.proofUri !== p\.proofUri/);
  assert.match(proofRoute, /Cache-Control.*no-store/);
  assert.match(imageRoute, /publicCauseV2ProofImage/);
});

test("claim and refund actions preserve donor approval, exact KYC cutoff, and chain-only results", () => {
  const contract = source("../../contracts/cause-campaign-v2/src/lib.rs");
  const action = source("../app/cause-v2-actions.ts");
  const manager = source("../components/screens/CauseV2ManageScreen.tsx");
  const campaignTypes = source("../lib/cause-campaign-v2.ts");
  const kycMode = source("../lib/cause-v2-kyc-mode.ts");
  const server = source("../lib/server/causeCampaignV2.ts");
  assert.match(contract, /KYC_RELEASE_WINDOW_SECONDS: u64 = 30 \* 24 \* 60 \* 60/);
  assert.match(contract, /real_pass_on_time[\s\S]*waiver_on_time[\s\S]*now >= kyc_deadline && !real_pass_on_time && !waiver_on_time/);
  assert.match(contract, /campaign\.refund_started/);
  assert.match(contract, /TestnetKycWaived\(u64, u32, Address\)/);
  assert.match(contract, /TESTNET_KYC_WAIVER_DOMAIN: &str = "salapi:cause:v2:testnet-kyc-waiver:1"/);
  assert.match(contract, /env\.ledger\(\)\.network_id\(\) != testnet_id/);
  assert.match(contract, /State::TestnetWaived/);
  assert.match(campaignTypes, /state: CauseV1Campaign\["state"\] \| "TestnetWaived"/);
  assert.match(contract, /refundable = refundable[\s\S]*paid\.gross_stages/);
  assert.match(action, /contribution\.stages\[campaign\.currentStage\].*<= 0n/);
  assert.match(action, /rating !== null/);
  assert.match(action, /payoutKycMode\(campaign, index, waiverOptIn, deployment\)/);
  assert.match(action, /selectCauseV2PayoutKycMode\(/);
  assert.match(kycMode, /if \(input\.waiverOptIn === true\)/);
  assert.match(action, /method = "release_testnet"/);
  assert.match(kycMode, /if \(lookupFailed\)/);
  assert.match(action, /method: "release_testnet"/);
  assert.match(action, /p\.kycMode !== "identity" && p\.kycMode !== "testnet_waiver"/);
  assert.match(action, /p\.testnetWaiverOptIn !== \(p\.kycMode === "testnet_waiver"\)/);
  assert.match(action, /after\.campaign\.stages\[stageIndex\]\?\.released/);
  assert.match(action, /gross_stages\.slice\(campaign\.currentStage\)/);
  assert.match(action, /attestCauseV2KycPass\(pass, deployment\)/);
  // The waiver defaults on only for a pinned deployment whose registry entry says so (Cause v2 today).
  assert.match(server, /setting === "1" \|\| \(setting === undefined && !!deployment\?\.contractId && deployment\.testnetKycWaiverDefault\)/);
  assert.match(server, /attest_testnet_kyc_waiver/);
  assert.match(manager, /Use Testnet-only KYC waiver for this claim/);
  assert.match(manager, /Confirming records the waiver on Testnet and sends this stage payout/);
  assert.match(manager, /checked=\{testnetWaiverOptIn\}/);
  assert.match(manager, /Confirm Testnet transaction/);
  assert.match(source("../.env.example"), /CAUSE_V2_TESTNET_KYC_WAIVER=1/);
  assert.doesNotMatch(action, /mock|simulat/i);
});

function manageCampaign(overrides: Partial<CauseV2ManageCampaign> = {}): CauseV2ManageCampaign {
  return { id: "4", config: { creator: ownerWallet }, state: "Funding",
    paused: false, unlisted: false, goal: "10000000000", total: "0", ...overrides };
}

test("Cause v2 settings refuse every wallet but the on-chain organizer", () => {
  for (const action of ["pause", "unlist", "end"] as const)
    assert.throws(() => checkCauseV2ManageAction(manageCampaign(), otherWallet, action, action === "end" ? null : true),
      /verified cause organizer/);
  assert.deepEqual(checkCauseV2ManageAction(manageCampaign(), ownerWallet, "unlist", true), { value: true, before: false });
});

test("Cause v2 settings follow the contract's own state guards, including a non-boolean value", () => {
  // set_paused and end need an open funding state; set_unlisted stays open until the cause is finished.
  assert.throws(() => checkCauseV2ManageAction(manageCampaign({ state: "AwaitingProof" }), ownerWallet, "pause", true),
    /paused while funding is open/);
  assert.throws(() => checkCauseV2ManageAction(manageCampaign({ state: "InReview" }), ownerWallet, "end", null),
    /Only an open cause can be ended/);
  assert.throws(() => checkCauseV2ManageAction(manageCampaign({ state: "Released" }), ownerWallet, "unlist", true),
    /no longer be changed/);
  assert.throws(() => checkCauseV2ManageAction(manageCampaign({ state: "Closed" }), ownerWallet, "unlist", false),
    /no longer be changed/);
  assert.throws(() => checkCauseV2ManageAction(manageCampaign(), ownerWallet, "pause", "true"), /paused while funding is open/);
  assert.throws(() => checkCauseV2ManageAction(manageCampaign(), ownerWallet, "end", false), /Only an open cause can be ended/);
  assert.deepEqual(checkCauseV2ManageAction(manageCampaign({ state: "AwaitingProof" }), ownerWallet, "unlist", true),
    { value: true, before: false });
  assert.deepEqual(checkCauseV2ManageAction(manageCampaign(), ownerWallet, "end", null), { value: null, before: null });
  for (const value of ["pause", "unlist", "end"]) assert.equal(parseCauseV2ManageAction(value), value);
  for (const value of ["set_paused", "", null, 1]) assert.throws(() => parseCauseV2ManageAction(value), /setting is unavailable/);
});

test("a Cause v2 setting review is void once the campaign state it was prepared against moves", () => {
  const prepared = causeV2ManageSnapshot(manageCampaign());
  assert.deepEqual(prepared, { id: "4", creator: ownerWallet, state: "Funding",
    paused: false, unlisted: false, goal: "10000000000", total: "0" });
  assert.deepEqual(causeV2ManageSnapshot(manageCampaign({ paused: true })), { ...prepared, paused: true });
  assert.deepEqual(causeV2ManageSnapshot(manageCampaign({ total: "500000000" })), { ...prepared, total: "500000000" });
  // The toggle's own "before" value is what the confirm step compares, so a flip in between is refused.
  assert.equal(checkCauseV2ManageAction(manageCampaign({ unlisted: true }), ownerWallet, "unlist", false).before, true);
});

test("a Cause v2 setting is only confirmed once the ledger shows the new value", () => {
  assert.equal(causeV2ManageApplied(manageCampaign({ unlisted: true }), "unlist", true), true);
  assert.equal(causeV2ManageApplied(manageCampaign({ unlisted: false }), "unlist", true), false);
  assert.equal(causeV2ManageApplied(manageCampaign({ paused: true }), "pause", true), true);
  assert.equal(causeV2ManageApplied(manageCampaign({ paused: true }), "pause", false), false);
  assert.equal(causeV2ManageApplied(manageCampaign(), "end", null), false);
  assert.equal(causeV2ManageApplied(manageCampaign({ state: "AwaitingProof" }), "end", null), true);
  assert.deepEqual(Object.values(CAUSE_V2_MANAGE_OPERATION).map(operation => operation.method), CAUSE_V2_MANAGE_METHODS);
});

test("Cause v2 settings reuse the v1 intent flow and stay recoverable from a saved transaction hash", () => {
  const action = source("../app/cause-v2-actions.ts");
  const intents = source("../lib/confirmation-intent.ts");
  const migration = source("../supabase/migrations/20261202150000_cause_v2_manage_settings.sql");
  const contract = source("../../contracts/cause-campaign-v2/src/lib.rs");
  for (const method of ["set_paused", "set_unlisted", "end"])
    assert.match(contract, new RegExp(`pub fn ${method}\\(`));
  for (const intent of ["cause_v2_set_paused", "cause_v2_set_unlisted", "cause_v2_end"]) {
    assert.match(intents, new RegExp(`"${intent}"`));
    assert.match(migration, new RegExp(`'${intent}'`));
  }
  assert.match(migration, /'set_paused', 'set_unlisted', 'end'/);
  // Prepare -> Confirm -> Reconcile: the hash is saved before submission and never resubmitted.
  assert.match(action, /saveOperation\(\{[\s\S]*?action: operation\.action,[\s\S]*?transactionHash: hash/);
  assert.match(action, /preparedContractCallHashAs\(signer\.secret, intent\.transactionXdr, expected\)[\s\S]*?await saveOperation\(/);
  assert.match(action, /A cause setting is still being confirmed\. Check its transaction before changing settings again\./);
  assert.match(action, /export async function causeV2CheckManageAction/);
  assert.doesNotMatch(action, /causeV2CheckManageAction[\s\S]*?submitPreparedContractCallAs/);
});

test("Cause v2 manage routes resolve one screen each and 404 on anything else", () => {
  const page = source("../app/manage/[id]/[[...parts]]/page.tsx");
  const manager = source("../components/screens/CauseV2ManageScreen.tsx");
  assert.match(page, /payout: "payout", proof: "proof", claim: "claim", release: "claim", refund: "refund", settings: "settings"/);
  assert.match(page, /parts\.length === 0 \? "hub" : parts\.length === 1 \? CAUSE_V2_SECTIONS\[parts\[0\]\] : updateForm \? "update-form" as const : undefined/);
  assert.match(page, /parts\.length === 2 && parts\[0\] === "updates" && \(parts\[1\] === "new" \|\| UPDATE_ID\.test\(parts\[1\]\)\)/);
  assert.match(page, /if \(!section\) notFound\(\);/);
  assert.doesNotMatch(page, /: "payout";/);
  // Every source row has a working screen behind it: Edit cause, Updates, Donations, Payout and Settings.
  assert.match(page, /edit: "edit", goal: "goal", updates: "updates", donations: "donations"/);
  for (const path of ["edit", "updates", "donations", "payout", "settings"]) assert.match(manager, new RegExp(`path: "${path}"`));
  assert.match(manager, /role="switch" aria-checked=\{!campaign\.paused\}/);
  assert.match(manager, /role="switch" aria-checked=\{!campaign\.unlisted\}/);
  assert.match(manager, /campaign\.state === "Released" \|\| campaign\.state === "Closed"/);
  assert.match(manager, /!view\?\.owner \|\| !!busyAction \|\| !!pendingHash \|\| campaign\.state !== "Funding"/);
  assert.match(manager, /Appear in search/);
  assert.match(manager, /Accept donations/);
});


test("the organizer identity check reads both applicant types and stays sandbox-honest", async () => {
  assert.equal(causeKycFromStatuses(["not_started", "not_started"]), "none");
  assert.equal(causeKycFromStatuses(["rejected", "pending"]), "pending");
  assert.equal(causeKycFromStatuses(["retry", "approved"]), "approved");
  assert.equal(causeKycFromStatuses(["approved", "bogus"]), null);
  assert.equal(causeKycFromStatuses([]), null);
  // Verify identity opens on the check these screens show: the furthest one, else the one begun, else the person's own.
  const starts = (person: Parameters<typeof furthestIdentityCheck>[0][number], company: typeof person) => furthestIdentityCheck([person, company]) === company ? "company" : "individual";
  for (const status of ["rejected", "retry", "pending", "approved"] as const) assert.equal(starts({ status: "not_started" }, { status }), "company", status);
  assert.equal(starts({ status: "approved" }, { status: "pending", canContinue: true }), "individual");
  assert.equal(starts({ status: "pending" }, { status: "pending" }), "individual");
  assert.equal(starts({ status: "not_started" }, { status: "not_started", canContinue: true }), "company");
  assert.equal(furthestIdentityCheck([{ status: "approved" }, { status: "unavailable" }]).status, "unavailable", "nothing is known to be further");
  assert.equal(CAUSE_KYC_LABEL.approved, "Sandbox check passed");
  assert.deepEqual([CAUSE_KYC_ACTION.none, CAUSE_KYC_ACTION.pending, CAUSE_KYC_ACTION.retry, CAUSE_KYC_ACTION.rejected],
    ["Verify", "View", "Try again", "View"]);
  const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));
  const urls: string[] = [];
  const both = (individual: string, company: string) => ((url: string) => {
    urls.push(url);
    return reply(200, { ok: true, status: url.includes("company") ? company : individual });
  }) as unknown as typeof fetch;
  assert.equal(await readCauseKyc(both("pending", "approved")), "approved");
  assert.deepEqual(urls, ["/api/verification/didit/status?applicantType=individual", "/api/verification/didit/status?applicantType=company"]);
  assert.equal(await readCauseKyc((() => reply(401, { ok: false })) as unknown as typeof fetch), "guest");
  // Salapi's own record first (it answers at once), and one type on its own with "goes on with the same link".
  urls.length = 0;
  assert.equal(await readCauseKyc(both("not_started", "retry"), undefined, true), "retry");
  assert.ok(urls.every(url => url.endsWith("&saved=1")));
  const one = (body: unknown) => readIdentityCheck("individual", { fetcher: (() => reply(200, body)) as unknown as typeof fetch });
  assert.deepEqual(await one({ ok: true, status: "not_started", canContinue: true }), { status: "not_started", canContinue: true });
  assert.deepEqual(await one({ ok: true, status: "pending" }), { status: "pending", canContinue: false });
  assert.deepEqual(await one({ ok: true, status: "In Review" }), { status: "unavailable" }, "a provider's own word is never shown");
  assert.equal(await readCauseKyc((() => reply(503, { ok: false })) as unknown as typeof fetch), "unavailable");
  assert.equal(await readCauseKyc((() => Promise.reject(new Error("offline"))) as unknown as typeof fetch), "unavailable");
});

function payoutCampaign(overrides: Partial<CauseV2PayoutCampaign> = {}, stage: Partial<CauseV2PayoutCampaign["stages"][number]> = {}): CauseV2PayoutCampaign {
  const base = { amount: "1000", dueDate: "0", title: "One-time payout", grossFunded: "1000", proofHash: null,
    ratingsCount: 0, approved: false, released: false };
  return { state: "AwaitingProof", escrow: "1000", currentStage: 0, total: "1000", config: { recurring: false },
    stages: [{ ...base, ...stage }], ...overrides };
}

test("the payout screen maps every Cause v2 state onto the source proof steps and its one missing line", () => {
  const funding = payoutCampaign({ state: "Funding" });
  assert.equal(causeV2Proof(funding), "none");
  assert.equal(causeV2ProofOpen(funding), false);
  assert.deepEqual(causeV2ClaimMissing(funding, true), { key: "Proof opens after the goal is reached or the deadline passes." });
  assert.deepEqual(causeV2ClaimMissing(payoutCampaign({ state: "Funding", escrow: "0", total: "0" }), true),
    { key: "Nothing is in escrow yet. Donations land there first." });

  const awaiting = payoutCampaign();
  assert.equal(causeV2ProofOpen(awaiting), true);
  assert.equal(causeV2Claimable(awaiting), false);
  assert.deepEqual(causeV2ClaimMissing(awaiting, true), { key: "Upload your proof of delivery first." });

  const review = payoutCampaign({ state: "InReview" }, { proofHash: "a".repeat(64), ratingsCount: 2 });
  assert.equal(causeV2Proof(review), "review");
  assert.equal(causeV2ProofOpen(review), false);
  assert.deepEqual(causeV2ClaimMissing(review, true), { key: "Waiting for donor ratings: {rated} of {needed}.", rated: 2 });

  const approved = payoutCampaign({ state: "Approved" }, { proofHash: "a".repeat(64), ratingsCount: 3, approved: true });
  assert.equal(causeV2Proof(approved), "approved");
  assert.equal(causeV2Claimable(approved), true);
  assert.deepEqual(causeV2ClaimMissing(approved, false), { key: "Pass the identity check to claim." });
  assert.equal(causeV2ClaimMissing(approved, true), null);
  assert.equal(causeV2Claimable(payoutCampaign({ state: "TestnetWaived" }, { proofHash: "a".repeat(64), ratingsCount: 3, approved: true })), true);

  const refundable = payoutCampaign({ state: "Refundable" }, { proofHash: "a".repeat(64), ratingsCount: 3, approved: true });
  assert.equal(causeV2Claimable(refundable), false);
  assert.deepEqual(causeV2ClaimMissing(refundable, true), { key: "Refunds are open. Donors can claim back what is still in escrow." });

  const released = payoutCampaign({ state: "Released", escrow: "0" }, { released: true, approved: true, ratingsCount: 3 });
  assert.equal(causeV2Proof(released), "released");
  assert.equal(causeV2Turn(released), -1);
  assert.equal(causeV2ClaimMissing(released, true), null);
});

test("the proof deadline and the day refunds opened follow the contract's own clock", () => {
  const DAY = 86_400n, stage = { proofHash: null, reviewDeadline: "0", approvedAt: null, dueDate: "0" };
  const base = { state: "AwaitingProof", escrow: "5", currentStage: 0, fundingClosedAt: "1000000", lastReleaseAt: null, stages: [stage],
    config: { fundingDeadline: "2000000", recurring: false } } as unknown as Parameters<typeof causeV2ProofDue>[0];
  const at = (seconds: bigint) => seconds.toString();
  assert.equal(causeV2ProofDue(base), at(1_000_000n + 7n * DAY));
  assert.equal(causeV2ProofDue({ ...base, fundingClosedAt: null }), at(2_000_000n + 7n * DAY), "no early close: the funding deadline");
  const dated = [{ ...stage, dueDate: "3000000" }, { ...stage, dueDate: "4000000" }] as typeof base.stages;
  assert.equal(causeV2ProofDue({ ...base, stages: dated, config: { ...base.config, recurring: true } }), at(3_000_000n + 7n * DAY));
  assert.equal(causeV2ProofDue({ ...base, currentStage: 1, stages: dated, lastReleaseAt: "5000000" }), at(5_000_000n + 7n * DAY), "a late payout moves the next stage's start");
  for (const quiet of [{ escrow: "0" }, { state: "Scheduled" }, { state: "InReview" }]) assert.equal(causeV2ProofDue({ ...base, ...quiet } as typeof base), null);
  const refundable = { ...base, state: "Refundable" } as typeof base;
  const only = (extra: object) => ({ ...refundable, stages: [{ ...stage, ...extra }] as typeof base.stages });
  assert.equal(causeV2RefundsOpenedAt(base), null);
  assert.equal(causeV2RefundsOpenedAt(refundable), at(1_000_000n + 7n * DAY));
  assert.equal(causeV2RefundsOpenedAt(only({ proofHash: "a", reviewDeadline: "1500000" })), "1500000");
  assert.equal(causeV2RefundsOpenedAt(only({ proofHash: "a", reviewDeadline: "1500000", approvedAt: "1400000" })), at(1_400_000n + 30n * DAY));
});

test("recurring stages read Paid, the stage in turn, and Waiting, with a dated note while scheduled", () => {
  const stage = (title: string, extra: Partial<CauseV2PayoutCampaign["stages"][number]> = {}) => ({ amount: "500", dueDate: "1900000000",
    title, grossFunded: "500", proofHash: null, ratingsCount: 0, approved: false, released: false, ...extra });
  const campaign: CauseV2PayoutCampaign = { state: "InReview", escrow: "1000", currentStage: 1, total: "1500", config: { recurring: true },
    stages: [stage("Shelves", { released: true }), stage("Books", { proofHash: "b".repeat(64), ratingsCount: 1 }), stage("Lights")] };
  assert.deepEqual(causeV2StageViews(campaign).map(view => [view.state, view.current]),
    [["Paid", false], ["In review", true], ["Waiting", false]]);
  assert.equal(causeV2StageViews(campaign)[1].ratings, 1);
  const scheduled = { ...campaign, state: "Scheduled" as const, stages: [campaign.stages[0], stage("Books"), stage("Lights")] };
  assert.deepEqual(causeV2ClaimMissing(scheduled, true), { key: "Proof for stage {n} opens on {date}.", stage: 2, due: "1900000000" });
  assert.deepEqual(causeV2StageViews({ ...scheduled, state: "AwaitingProof" }).map(view => view.state), ["Paid", "Awaiting proof", "Waiting"]);
});

test("organizer copy has every phrase in Tagalog, Indonesian and Vietnamese with the same placeholders", () => {
  for (const [english, translations] of Object.entries(CAUSE_ORGANIZER_COPY)) {
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(",");
    assert.equal(translations.length, 3, english);
    for (const text of translations) {
      assert.ok(text.trim().length > 0, `${english} has an empty translation`);
      assert.equal(vars(text), vars(english), `${english} keeps its placeholders`);
      assert.doesNotMatch(text, /\bQA\b/);
    }
  }
});

test("Create, the old list of causes and Manage are signed-in screens and the launched screen never opens a D4 cause", () => {
  const createPage = source("../app/create/page.tsx");
  const livePage = source("../app/create/live/[id]/page.tsx");
  const listPage = source("../app/manage/page.tsx");
  const manageAlias = source("../app/manage/[id]/[[...parts]]/page.tsx");
  const guard = source("../app/manage/_lib/organizer-server.ts");
  const missing = source("../app/manage/[id]/not-found.tsx");
  const createScreen = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  const feeStory = source("../components/screens/PrototypeFeeStory.tsx");
  assert.match(guard, /wallet\.code === "guest"\) redirect\(`\/signin\?\$\{new URLSearchParams\(\{ next \}\)\}`\)/);
  assert.match(createPage, /await requireOrganizerSession\(next \? `\/create\?\$\{next\}` : "\/create"\)/);
  // The list is a tab of the profile: a guest signs in first, then /manage leads there.
  assert.match(listPage, /await requireOrganizerSession\("\/manage"\);\n {2}redirect\(YOUR_CAUSES_PATH\);/);
  assert.equal((manageAlias.match(/await requireOrganizerSession\(/g) ?? []).length, 2);
  assert.doesNotMatch(livePage, /campaigns/);
  assert.match(livePage, /wallet\.address !== result\.campaign\.config\.creator\) redirect\("\/create"\)/);
  assert.match(createScreen, /if \(version === 2\) \{ router\.replace\(routeId \? `\/create\/live\/\$\{encodeURIComponent\(routeId\)\}` : causeV2LivePath\(campaignId, launchedKey\)\); return; \}/);
  assert.match(missing, /This cause doesn't exist/);
  // The organizer fee story matches Cause v2 terms: 0–5% organizer share and Salapi's 2%, half of it for disaster aid.
  assert.match(feeStory, /Up to 5% is your share, and Salapi's fee is 2%\./);
  assert.match(feeStory, /half of Salapi's 2% goes to a shared emergency fund/);
  assert.doesNotMatch(feeStory.slice(feeStory.indexOf("ORGANIZER_SLIDES"), feeStory.indexOf("export function organizerFeeStory")), /D4|two of the three|0–10%/);
});

function editCampaign(overrides: Omit<Partial<CauseV2EditCampaign>, "config"> & { config?: Partial<CauseV2EditCampaign["config"]> } = {}): CauseV2EditCampaign {
  const { config, ...rest } = overrides;
  return { id: "4", state: "Funding", paused: false, unlisted: false, goal: "1000", total: "0", netTotal: "0",
    createdAt: "1800000000", fundingClosedAt: null, title: "Community meals", category: "Community",
    summary: "Meals for neighbors who need support during a difficult month.",
    metadataUri: "https://salapi.app/api/public/cause-campaign-v2/metadata/test", metadataHash: "a".repeat(64), photoCount: 3,
    ...rest, config: { creator: ownerWallet, recurring: false, fundingDeadline: "1900000000", ...config } };
}

test("Cause v2 edits stay open for 15 minutes after launch, on the ledger clock, while funding is open", () => {
  const launched = 1_800_000_000n;
  assert.equal(causeV2EditSecondsLeft(editCampaign(), launched), 900);
  assert.equal(causeV2EditSecondsLeft(editCampaign(), launched + 899n), 1);
  assert.equal(causeV2EditSecondsLeft(editCampaign(), launched + 900n), 0);
  // Funding that closed early, met its goal or ended leaves nothing to edit.
  assert.equal(causeV2EditSecondsLeft(editCampaign({ fundingClosedAt: "1800000010" }), launched + 20n), 0);
  assert.equal(causeV2EditSecondsLeft(editCampaign({ total: "1000", netTotal: "1000" }), launched + 20n), 0);
  assert.equal(causeV2EditSecondsLeft(editCampaign({ state: "AwaitingProof" }), launched + 20n), 0);
  assert.doesNotThrow(() => checkCauseV2EditAllowed(editCampaign(), ownerWallet, launched + 60n, "edit_metadata"));
  assert.doesNotThrow(() => checkCauseV2EditAllowed(editCampaign(), ownerWallet, launched + 60n, "update_goal"));
  assert.throws(() => checkCauseV2EditAllowed(editCampaign(), otherWallet, launched + 60n, "edit_metadata"), /Only the verified cause organizer/);
  assert.throws(() => checkCauseV2EditAllowed(editCampaign(), ownerWallet, launched + 900n, "edit_metadata"), /15 minutes after launch/);
  assert.throws(() => checkCauseV2EditAllowed(editCampaign({ config: { recurring: true } }), ownerWallet, launched + 60n, "update_goal"),
    /recurring cause's goal is fixed/);
  assert.throws(() => checkCauseV2EditAllowed(editCampaign({ state: "Closed" }), ownerWallet, launched + 60n, "edit_metadata"), /no longer be edited/);
  // The review is voided by any change to the fields it was prepared against.
  assert.notDeepEqual(causeV2EditSnapshot(editCampaign()), causeV2EditSnapshot(editCampaign({ metadataHash: "b".repeat(64) })));
  assert.notDeepEqual(causeV2EditSnapshot(editCampaign()), causeV2EditSnapshot(editCampaign({ goal: "2000" })));
});

test("a Cause v2 goal is typed in whole USD cents, never through a float", () => {
  assert.equal(causeV2GoalCents("600"), 60_000);
  assert.equal(causeV2GoalCents("600.5"), 60_050);
  assert.equal(causeV2GoalCents("1.00"), 100);
  assert.throws(() => causeV2GoalCents("0.99"), /at least \$1/);
  assert.throws(() => causeV2GoalCents("12.345"), /valid goal amount/);
  assert.throws(() => causeV2GoalCents("-5"), /valid goal amount/);
});

test("Cause v2 Edit cause and Edit goal use the contract's own calls through Prepare -> Confirm -> Reconcile", () => {
  const action = source("../app/cause-v2-edit-actions.ts");
  const intents = source("../lib/confirmation-intent.ts");
  const migration = source("../supabase/migrations/20261203120000_cause_v2_edit_cause.sql");
  const contract = source("../../contracts/cause-campaign-v2/src/lib.rs");
  for (const method of CAUSE_V2_EDIT_METHODS) {
    assert.match(contract, new RegExp(`pub fn ${method}\\(`));
    assert.match(migration, new RegExp(`'${method}'`));
  }
  for (const intent of ["cause_v2_edit_metadata", "cause_v2_update_goal"]) {
    assert.match(intents, new RegExp(`"${intent}"`));
    assert.match(migration, new RegExp(`'${intent}'`));
  }
  // The widened lists keep every action the previous migration allowed.
  for (const kept of ["'cause_v2_set_paused'", "'cause_v2_set_unlisted'", "'cause_v2_end'", "'set_paused', 'set_unlisted', 'end'"])
    assert.ok(migration.includes(kept), `the migration keeps ${kept}`);
  // The edit window and organizer check run before preparing and again before signing.
  // Cover ticket, edit cause, edit goal on XLM, and edit goal on USDC (PR-08, exact with no quote).
  assert.equal(action.match(/checkCauseV2EditAllowed\(campaign, wallet\.address, now, /g)?.length, 4);
  assert.equal(action.match(/checkCauseV2EditAllowed\(campaign, signer\.publicKey, now, /g)?.length, 2);
  // The hash is saved before submission, and reconciliation never resubmits.
  assert.match(action, /preparedContractCallHashAs\(signer\.secret, intent\.transactionXdr, expected\);\s*await saveEditOperation\(/);
  assert.match(action, /preparedContractCallsHashAs\(signer\.secret, intent\.transactionXdr, expected\);\s*await saveEditOperation\(/);
  const check = action.slice(action.indexOf("export async function causeV2CheckEdit"));
  assert.doesNotMatch(check, /submitPrepared/);
  // Public metadata switches only after the ledger shows the new hash.
  assert.match(action, /campaign\.metadataHash !== payload\.metadataHash[\s\S]*?saveEditedPublishedCauseV1Metadata\(/);
});

test("Edit cause is translated and its Settings tab is part of the same screen", () => {
  const editor = source("../components/screens/CauseV2EditScreen.tsx");
  const manager = source("../components/screens/CauseV2ManageScreen.tsx");
  for (const phrase of ["Details", "Terms", "Edit goal", "Edit title", "Edit story", "Cover photo updated",
    "Donors see the new goal right away. Money already given stays in escrow.", "This cause can only be edited for 15 minutes after launch."])
    assert.ok(Object.hasOwn(CAUSE_ORGANIZER_COPY, phrase), `${phrase} has TL/ID/VI copy`);
  assert.match(editor, /<CauseV2EditTabs hubPath=\{hubPath\} active="details"/);
  assert.match(manager, /<CauseV2EditTabs hubPath=\{hubPath\} active="settings"/);
  assert.match(manager, /section === "settings" \? c\("Edit cause"\)/);
});

test("organizer Updates are checked to the source limits and written only by the cause's on-chain creator", () => {
  assert.deepEqual(checkedCauseV2UpdateText("  Week one  ", " Bought the first books. "), { title: "Week one", body: "Bought the first books." });
  assert.throws(() => checkedCauseV2UpdateText("", "Body"), /Add a title and your update/);
  assert.throws(() => checkedCauseV2UpdateText("x".repeat(61), "Body"), /60 characters or fewer/);
  assert.throws(() => checkedCauseV2UpdateText("Title", "x".repeat(501)), /500 characters or fewer/);
  const action = source("../app/cause-v2-updates-actions.ts");
  // The creator is read from Stellar at the moment of every write, then pinned in the row and in each later match.
  assert.match(action, /campaign\.config\.creator !== wallet\.address\) throw new Error\("Only this cause's organizer can post updates\."\)/);
  // Save, remove, and the two photo actions (prepare uploads, discard unsaved uploads) all check the creator first.
  assert.equal(action.match(/await organizerOf\(routeIdValue\)/g)?.length, 4);
  // Save reads the edited row's photos, then writes it; remove writes it: each pinned to this owner and wallet.
  assert.equal(action.match(/\.eq\("owner_id", wallet\.ownerId\)\.eq\("author_wallet", wallet\.address\)/g)?.length, 3);
  assert.match(action, /author_wallet: wallet\.address/);
  // Removing marks the row; nothing is deleted.
  assert.match(action, /status: "removed"/);
  assert.doesNotMatch(action, /\.delete\(/);
});

test("the organizer's Donations list reads the confirmed donations with the Anonymous default", () => {
  const page = source("../app/manage/[id]/[[...parts]]/page.tsx");
  const screen = source("../components/screens/CauseV2ActivityManageScreen.tsx");
  assert.match(page, /publicCauseV2Donations\(result\.contractId, result\.campaign\.id\)/);
  assert.match(screen, /row\.donor \?\? c\("Anonymous"\)/);
  // USD from the confirmed receipt is read from its text, never through a float.
  assert.doesNotMatch(screen, /Number\(row\.amountUsd\)/);
  for (const phrase of ["No donations yet", "Share your cause to get the first one.", "Donations are off. Turn them on to take the first one.",
    "This cause ended before anyone gave.", "No updates yet", "Post update", "Delete this update?"])
    assert.ok(Object.hasOwn(CAUSE_ORGANIZER_COPY, phrase), `${phrase} has TL/ID/VI copy`);
});

test("KYC before a cause starts: step 2 and the launch lock only once the identity check is connected (owner, 13 Dec 2026)", async () => {
  const asked: unknown[] = [];
  const load = (ready: boolean, statuses: Record<string, unknown>) => appRequire({ stubs: {
    "@/lib/server/circlesSignup": { resolveCirclesSignupIdentity: async () => ({ status: "verified", ownerId: "owner" }) },
    "@/lib/server/diditKyc": { diditKycReady: () => ready, readApprovedDiditPassForWallet: async () => null,
      readDiditKycStatus: async ({ applicantType }: { applicantType: string }, { ask }: { ask?: string } = {}) => {
        asked.push(ask);
        return statuses[applicantType] === null ? { ok: false, error: "down" } : { ok: true, status: statuses[applicantType] };
      } },
  } })<typeof import("../lib/server/causeKyc.ts")>("@/lib/server/causeKyc");
  const wallet = { ownerId: "owner", address: ownerWallet };
  const refused = (ready: boolean, individual: unknown, company: unknown = "not_started") =>
    load(ready, { individual, company }).refuseLaunchWithoutKyc(wallet).then(() => false, (error: Error) => error.message);
  const message = load(true, {}).KYC_BEFORE_LAUNCH;
  // Not connected: Create stays open, whatever the account holds.
  assert.equal(await refused(false, "not_started"), false);
  assert.equal(await refused(false, null), false);
  // Connected: only an approved check (either applicant type) launches; pending, retry, rejected or unreadable is refused.
  assert.equal(await refused(true, "approved"), false);
  assert.equal(await refused(true, "not_started", "approved"), false);
  for (const status of ["not_started", "pending", "retry", "rejected", null]) assert.equal(await refused(true, status), message);
  // The launch has Didit asked, about an approval too; Create's first paint reads Salapi's own row and waits for nobody.
  assert.deepEqual([...new Set(asked)], ["confirm"]);
  asked.length = 0;
  assert.equal(await load(true, { individual: "pending", company: "not_started" }).readCauseKycOnServer(wallet), "pending");
  assert.deepEqual(asked, ["saved", "saved"]);

  // The launch checks it before anything is read or prepared, for every Cause v2-WASM deployment.
  const actions = source("../app/cause-v1-actions.ts");
  assert.match(actions, /refuseCreateElsewhere\(deployment, wallet\.ownerId\);\n    if \(deployment\) await refuseLaunchWithoutKyc\(wallet\);\n[\s\S]*?readCauseV1PublishDraft/);
  // Step 2: the page passes whether the check is connected; Continue waits for an approved check only when it is connected.
  assert.match(source("../app/create/page.tsx"), /kycRequired=\{kycReady\(\)\}/);
  const screen = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.match(screen, /step === 2 && kycRequired && kyc !== "approved" && "beneficiary-kyc"/);
  assert.match(screen, /gate=\{!live \? undefined : kycRequired \? "required" : "soon"\}/);
  assert.match(screen, /disabled=\{busy \|\| kyc === "loading" \|\| soon\}/);
  for (const phrase of ["Identity checks open soon. You can continue for now.",
    "Required to start a cause. Continue opens once it is approved. It takes a few minutes.", message]) {
    assert.ok(screen.includes(phrase) || actions.includes("refuseLaunchWithoutKyc"), phrase);
    const row = CAUSE_ORGANIZER_COPY[phrase as keyof typeof CAUSE_ORGANIZER_COPY];
    assert.equal(row?.length, 3, phrase);
    assert.ok(row.every(text => text.trim() && text !== phrase), phrase);
  }
});

test("Manage says what Create says about the identity check until the provider is connected (tester #21, 19 Dec 2026)", () => {
  // The one rule: before the provider is connected, a check that has not started, must restart or is unreadable waits.
  for (const kyc of ["none", "retry", "unavailable"] as const) {
    assert.equal(causeKycSoon(kyc, false), true, kyc);
    assert.equal(causeKycSoon(kyc, true), false, kyc);
  }
  for (const kyc of ["pending", "approved", "rejected", "loading"] as const) assert.equal(causeKycSoon(kyc, false), false, kyc);
  // Both pages pass the server's kycReady(), and both screens apply the same helper.
  assert.match(source("../app/manage/[id]/[[...parts]]/page.tsx"), /kycReady=\{kycReady\(\)\}/);
  assert.match(source("../components/screens/PrototypeCreateCauseScreen.tsx"), /const soon = !!gate && causeKycSoon\(kyc, gate === "required"\);/);
  const manager = source("../components/screens/CauseV2ManageScreen.tsx");
  assert.match(manager, /const kycSoon = !view\?\.kycApproved && causeKycSoon\(kyc, kycReady\);/);
  // The note Manage shows while no check can start: Checking… until the payout read answers, then whether the Testnet
  // waiver opens the claim. Manage never borrows Create's "You can continue for now" (no waiver, or not the organizer).
  assert.equal(causeKycSoonNote(null, false), CAUSE_KYC_NOTE.loading);
  assert.equal(causeKycSoonNote(null, true), CAUSE_KYC_SOON_MANAGE_NOTE);
  assert.equal(causeKycSoonNote({ testnetKycWaiverEnabled: true }, true), CAUSE_KYC_SOON_WAIVER_NOTE);
  assert.equal(causeKycSoonNote({ testnetKycWaiverEnabled: false }, true), CAUSE_KYC_SOON_MANAGE_NOTE);
  assert.match(manager, /kycSoon \? causeKycSoonNote\(view, viewLoaded\) : CAUSE_KYC_NOTE\[kyc\]/);
  // Payout shows it in the KYC row; Claim shows it in place of "Finish the identity check to claim", which cannot start yet.
  // Neither Verify sends anyone to a check that cannot start.
  assert.match(manager, /<span className=\{styles\.kycNote\}>\{c\(kycNote\)\}<\/span>/);
  assert.match(manager, /\(kycSoon \? <p className=\{styles\.hint\}>\{c\(kycNote\)\}<\/p>\s*: !view\.testnetKycWaiverEnabled && <p className=\{styles\.hint\}>\{c\("The Testnet-only waiver is disabled\./);
  assert.match(manager, /disabled=\{kyc === "loading" \|\| kycSoon\} onClick=\{verify\}/);
  assert.match(manager, /disabled=\{kycSoon\} onClick=\{verify\}/);
  for (const phrase of [CAUSE_KYC_SOON_NOTE, CAUSE_KYC_SOON_WAIVER_NOTE, CAUSE_KYC_SOON_MANAGE_NOTE] as const) {
    const row: readonly string[] = CAUSE_ORGANIZER_COPY[phrase];
    assert.equal(row.length, 3, phrase);
    assert.ok(row.every(text => text.trim() && text !== phrase && !/[\u2013\u2014]/.test(text)), phrase);
  }
});

test("K14: fee_claims parses one entry per stage and donors read whether the organizer took the fee, and when", () => {
  assert.deepEqual(parseCauseFeeClaims([null, 1_800_000_000n], 2), [null, "1800000000"]);
  for (const bad of [[null], [0n, null], [-1n, null], [2n ** 64n, null], ["1", null], "x"])
    assert.throws(() => parseCauseFeeClaims(bad, 2), /Invalid organizer fee claim/);
  const stage = (released: boolean, organizerFee: string) => ({ released, organizerFee }) as never;
  // Earlier contracts pay the fee inside release: nothing to show.
  assert.equal(causeFeeClaimStatus({ stages: [stage(true, "10")] }), null);
  // Nothing released yet, or a released stage with no fee: nothing is due.
  assert.equal(causeFeeClaimStatus({ stages: [stage(false, "10")], feeClaims: [null] }), null);
  assert.equal(causeFeeClaimStatus({ stages: [stage(true, "0")], feeClaims: [null] }), null);
  assert.deepEqual(causeFeeClaimStatus({ stages: [stage(true, "10"), stage(false, "10")], feeClaims: [null, null] }), { claimedAt: null });
  assert.deepEqual(causeFeeClaimStatus({ stages: [stage(true, "10"), stage(true, "10")], feeClaims: ["5", null] }), { claimedAt: null });
  assert.deepEqual(causeFeeClaimStatus({ stages: [stage(true, "10"), stage(true, "10")], feeClaims: ["5", "9"] }), { claimedAt: "9" });
});

test("K14: an unclaimed organizer fee still counts as held in escrow, and Manage never names XLM on a USDC cause", () => {
  const stage = (released: boolean, organizerFee: string) => ({ released, organizerFee }) as never;
  // Earlier contracts pay the fee inside release, so nothing is held after it.
  assert.equal(causeHeldFeeStroops({ stages: [stage(true, "27000000")] }), 0n);
  // The K14 contract drops the fee from `escrow` at release but keeps it until claim_fee.
  assert.equal(causeHeldFeeStroops({ stages: [stage(true, "27000000")], feeClaims: [null] }), 27000000n);
  assert.equal(causeHeldFeeStroops({ stages: [stage(true, "27000000")], feeClaims: ["1797747951"] }), 0n);
  assert.equal(causeHeldFeeStroops({ stages: [stage(false, "27000000")], feeClaims: [null] }), 0n);
  assert.equal(causeHeldFeeStroops({ stages: [stage(true, "10"), stage(true, "5"), stage(false, "7")], feeClaims: ["9", null, null] }), 5n);
  const manager = source("../components/screens/CauseV2ManageScreen.tsx");
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  // The release review names the cause's own asset through exactAmount, like every other figure on the screen.
  assert.match(manager, /toYou: exactAmount\(toYouStroops\), to: payTo, service: exactAmount\(serviceStroops\)/);
  assert.doesNotMatch(manager, /\$\{formatStroops\(toYouStroops\)\} XLM|\$\{formatStroops\(serviceStroops\)\} XLM/);
  // Released and escrow move the held fee back; Benefit claimed waits for claim_fee.
  assert.match(manager, /const heldFee = causeHeldFeeStroops\(campaign\);/);
  assert.match(manager, /BigInt\(stage\.grossFunded\) : 0n\), 0n\) - heldFee;/);
  assert.match(manager, /const inEscrow = amount\(\(BigInt\(campaign\.escrow\) \+ heldFee\)\.toString\(\)\);/);
  assert.match(manager, /index === 2 && proofState === "released" && feeStage >= 0 \? "Waiting"/);
  assert.match(detail, /const escrow = \(BigInt\(campaign\.escrow\) \+ causeHeldFeeStroops\(campaign\)\)\.toString\(\);/);
});
