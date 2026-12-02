import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCauseV2Campaign, parseCauseV2OwnedCampaignPage } from "../lib/cause-campaign-v2.ts";
import { selectCauseV2PayoutKycMode } from "../lib/cause-v2-kyc-mode.ts";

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

test("explicit Testnet waiver is prepared without Sumsub or an attestor write", async () => {
  let sumsubReads = 0;
  const mode = await selectCauseV2PayoutKycMode({
    waiverOptIn: true,
    waiverEnabled: true,
    readSumsubPass: async () => { sumsubReads += 1; return null; },
    recordSumsubPass: async () => assert.fail("No Sumsub pass was returned."),
  });
  assert.equal(mode, "testnet_waiver");
  assert.equal(sumsubReads, 0);
});

test("an opted-in waiver still fails closed when the Testnet method is disabled", async () => {
  let sumsubReads = 0;
  await assert.rejects(() => selectCauseV2PayoutKycMode({
    waiverOptIn: true,
    waiverEnabled: false,
    readSumsubPass: async () => { sumsubReads += 1; return null; },
    recordSumsubPass: async () => assert.fail("No Sumsub pass was returned."),
  }), /Testnet-only KYC waiver is disabled/);
  assert.equal(sumsubReads, 0);
});

test("Sumsub lookup failures remain fail-closed without an explicit Testnet waiver", async () => {
  await assert.rejects(() => selectCauseV2PayoutKycMode({
    waiverOptIn: false,
    waiverEnabled: true,
    readSumsubPass: async () => { throw new Error("Sumsub approval binding is unavailable."); },
    recordSumsubPass: async () => assert.fail("No Sumsub pass was returned."),
  }), /Sumsub approval binding is unavailable/);
});

test("a durable Sumsub pass is recorded when no waiver is selected", async () => {
  let recordedPass: string | null = null;
  const mode = await selectCauseV2PayoutKycMode({
    waiverOptIn: false,
    waiverEnabled: true,
    readSumsubPass: async () => "approved-at-123",
    recordSumsubPass: async pass => { recordedPass = pass; },
  });
  assert.equal(mode, "sumsub");
  assert.equal(recordedPass, "approved-at-123");
});

test("ordinary create and donation routes use Cause v2 while V1 stays addressable", () => {
  const createPage = source("../app/create/page.tsx");
  const createScreen = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  const causeAlias = source("../app/cause/[id]/page.tsx");
  const manageAlias = source("../app/manage/[id]/[[...parts]]/page.tsx");
  const actions = source("../app/cause-v1-actions.ts");
  assert.match(createPage, /versionValue === "v1" \? 1 : 2/);
  assert.match(createPage, /version === 1 \? causeCampaignV1Id\(\) : causeCampaignV2Id\(\)/);
  assert.match(createScreen, /version === 2 \? causeV2PreparePublish/);
  assert.match(createScreen, /version === 1 \? `\$\{path\}&version=v1` : path/);
  assert.match(causeAlias, /id\.startsWith\("v2-"\)/);
  assert.match(causeAlias, /id\.startsWith\("v1-"\)/);
  assert.match(manageAlias, /id\.startsWith\("v2-"\)/);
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
  assert.match(detail, /const savedId = `v2-\$\{campaign\.id\}`/);
  assert.match(detail, /CauseV1ReportSheet[\s\S]+causeId=\{savedId\}/);
  assert.match(detail, /causeV1SignedInState\(\)/);
  assert.match(detail, /navigator\.share/);
  assert.match(organizer, /reportId: cause\.version === "v2" \? `v2-\$\{cause\.id\}`/);
  assert.match(reports, /publicCauseV2ReportTarget\(campaignId\)/);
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
  assert.match(action, /payoutKycMode\(campaign, index, waiverOptIn\)/);
  assert.match(action, /selectCauseV2PayoutKycMode\(/);
  assert.match(kycMode, /if \(input\.waiverOptIn === true\)/);
  assert.match(action, /method = "release_testnet"/);
  assert.match(kycMode, /if \(lookupFailed\)/);
  assert.match(action, /method: "release_testnet"/);
  assert.match(action, /p\.kycMode !== "sumsub" && p\.kycMode !== "testnet_waiver"/);
  assert.match(action, /p\.testnetWaiverOptIn !== \(p\.kycMode === "testnet_waiver"\)/);
  assert.match(action, /after\.campaign\.stages\[stageIndex\]\?\.released/);
  assert.match(action, /gross_stages\.slice\(campaign\.currentStage\)/);
  assert.match(action, /attestCauseV2KycPass\(pass\)/);
  assert.match(server, /setting === "1" \|\| \(setting === undefined && causeCampaignV2Id\(\) === CONTRACTS\.causeCampaignV2\)/);
  assert.match(server, /attest_testnet_kyc_waiver/);
  assert.match(manager, /Use Testnet-only KYC waiver for this claim/);
  assert.match(manager, /Confirming records the waiver on Testnet and sends this stage payout/);
  assert.match(manager, /checked=\{testnetWaiverOptIn\}/);
  assert.match(manager, /Confirm Testnet transaction/);
  assert.match(source("../.env.example"), /CAUSE_V2_TESTNET_KYC_WAIVER=1/);
  assert.doesNotMatch(action, /mock|simulat/i);
});
