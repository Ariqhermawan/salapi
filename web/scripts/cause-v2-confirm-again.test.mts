import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import ts from "typescript";
import { CAUSE_ORGANIZER_COPY } from "../lib/i18n/cause-organizer.ts";
import { CAUSE_V42_COPY } from "../lib/i18n/cause-v42.ts";
import { appRequire } from "./app-require.ts";
import { createMemorySupabase } from "./seed/memory-supabase.ts";
import { IDS, loadRegistry } from "./usdc-registry-fixture.mts";

// salapi.app, 20 Dec 2026: a Confirm whose answer was lost and was sent again met its own single-use review and answered
// "already used". The screen then read only pending donations, so a gift already confirmed looked unsent and Donate was
// offered again. A Confirm for a review already used now answers with what that review did, read back from the operation
// saved before its submission (matched by the review's own transaction), and nothing is signed or sent again.

const code = ts.transpileModule(readFileSync(new URL("../app/cause-v2-actions.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const hash = "e".repeat(64);
const spendCheck = appRequire()<typeof import("../lib/spend-check.ts")>("@/lib/spend-check");
const intentId = "00000000-0000-4000-8000-0000000000aa";
const review = { id: intentId, action: "cause_v2_donate", ownerId: "owner-1", walletAddress: "GDONOR", transactionXdr: "reviewed-xdr", payload: {} };
const receipt = { campaignId: "8", title: "Storybooks", action: "donate", amountUsd: "10.00", asset: "USDC", grossStroops: "100000000",
  vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "2000000", netStroops: "96000000",
  transactionHash: hash, transactionLink: `https://stellar.expert/explorer/testnet/tx/${hash}` };

type Setup = { action?: string; consumed?: typeof review | null; rows?: Array<Record<string, unknown>> | "unavailable" };
function load({ action: reviewed = "donate", consumed = review, rows = [] }: Setup) {
  const calls = { signing: 0, submits: 0, saves: 0, filters: [] as Array<[string, unknown]> };
  const inert: unknown = new Proxy(function () { /* any other import: never reached on this path */ }, {
    get: (_target, key) => key === "then" ? undefined : inert, apply: () => inert });
  const query = {
    select: () => query, insert: () => { calls.saves++; return query; },
    eq: (column: string, value: unknown) => { calls.filters.push([column, value]); return query; },
    in: (column: string, value: unknown) => { calls.filters.push([column, value]); return query; },
    limit: async () => rows === "unavailable" ? { data: null, error: { message: "down" } } : { data: rows, error: null },
  };
  const deps: Record<string, unknown> = {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => { assert.equal(table, "cause_campaign_v2_operations"); return query; } }) },
    "@/lib/server/confirmationIntent": {
      consumeConfirmationIntent: async () => { throw new Error("This confirmation expired or was already used. Review the action again."); },
      readConsumedConfirmationIntent: async (id: unknown, action: unknown) => { assert.equal(id, intentId); assert.equal(action, `cause_v2_${reviewed}`); return consumed; },
    },
    "@/lib/spend-check": spendCheck, // the real one: it decides the sentence a failure shows
    "@/lib/server/causeDeployments": { pinnedCauseV2ContractIds: () => ["CV2", "CV3"] },
    "@/lib/server/userWallet": { getConfirmSigning: async () => { calls.signing++; throw new Error("signed"); } },
    "@/lib/server/stellar": { txLink: (value: string) => `https://stellar.expert/explorer/testnet/tx/${value}`,
      submitPreparedContractCallAs: async () => { calls.submits++; throw new Error("sent"); } },
  };
  const sandbox = { exports: {} as Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>> };
  runInNewContext(code, { module: sandbox, exports: sandbox.exports, process: { env: {} }, URL, console, Error,
    require: (name: string) => name in deps ? new Proxy(deps[name] as object, { get: (target, key) => key in target ? (target as Record<string | symbol, unknown>)[key] : inert }) : inert });
  return { api: sandbox.exports, calls };
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("a donation Confirm sent again for a confirmed gift answers with its receipt, as the first Confirm did, and sends nothing", async () => {
  const { api, calls } = load({ rows: [{ status: "confirmed", transaction_hash: hash, receipt }] });
  assert.deepEqual(plain(await api.causeV2ConfirmDonation(intentId, true)),
    { ok: true, ...receipt, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}` });
  assert.deepEqual(calls, { signing: 0, submits: 0, saves: 0, filters: [["owner_id", "owner-1"], ["wallet_address", "GDONOR"],
    ["contract_id", ["CV2", "CV3"]], ["action", "donate"], ["transaction_xdr", "reviewed-xdr"]] });
});

test("a donation still settling answers with its hash to check, and one that failed says nothing moved", async () => {
  for (const status of ["submitting", "pending"]) {
    const { api, calls } = load({ rows: [{ status, transaction_hash: hash, receipt: null }] });
    assert.deepEqual(plain(await api.causeV2ConfirmDonation(intentId)), { ok: false, pending: true, hash,
      link: `https://stellar.expert/explorer/testnet/tx/${hash}`, error: `Donation status is unknown. Do not donate again. Check Testnet hash ${hash}.` }, status);
    assert.equal(calls.signing + calls.submits + calls.saves, 0, status);
  }
  // Confirmed with no receipt of this hash yet: still a hash to check, never a receipt made up here.
  const bare = load({ rows: [{ status: "confirmed", transaction_hash: hash, receipt: null }] });
  assert.equal((await bare.api.causeV2ConfirmDonation(intentId)).pending, true);
  const failed = load({ rows: [{ status: "failed", transaction_hash: hash, receipt: null }] });
  assert.deepEqual(plain(await failed.api.causeV2ConfirmDonation(intentId)), { ok: false, pending: false, hash,
    link: `https://stellar.expert/explorer/testnet/tx/${hash}`, error: "This donation failed. Nothing was sent." });
});

test("nothing saved for the review, or a review never confirmed, keeps the refusal: nothing was submitted for it", async () => {
  for (const setup of [{ rows: [] }, { consumed: null }] as Setup[]) {
    const { api, calls } = load(setup);
    assert.deepEqual(plain(await api.causeV2ConfirmDonation(intentId)),
      { ok: false, error: "This confirmation expired or was already used. Review the action again." });
    assert.equal(calls.signing + calls.submits + calls.saves, 0);
  }
});

test("a review used moments ago with nothing saved yet may still be sending: unresolved until its time is up, then the refusal", async () => {
  const until = (seconds: number) => ({ rows: [], consumed: { ...review, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() } }) as Setup;
  for (const [action, confirm] of [["donate", "causeV2ConfirmDonation"], ...CONFIRMS] as const) {
    const open = load({ action, ...until(60) }), answer = plain(await open.api[confirm](intentId));
    assert.deepEqual([answer.ok, answer.pending, answer.hash], [false, true, null], action);
    assert.equal(open.calls.signing + open.calls.submits + open.calls.saves, 0, action);
    // What the screens read after a lost answer: Donate waits for a status it can read, it is not offered again.
    assert.equal((await open.api.causeV2CheckReview(intentId, action)).ok, false, action);
    assert.equal((await load({ action, ...until(-1) }).api[confirm](intentId)).error, "This confirmation expired or was already used. Review the action again.", action);
  }
  assert.equal((await load(until(60)).api.causeV2CheckDonation(intentId)).ok, false);
});

test("an operation that cannot be read is unresolved, with no hash, so the screen holds Donate instead of offering it", async () => {
  const { api, calls } = load({ rows: "unavailable" });
  assert.deepEqual(plain(await api.causeV2ConfirmDonation(intentId)), { ok: false, pending: true, hash: null, link: null,
    error: "Donation status could not be verified. Check it before trying again." });
  assert.equal(calls.signing + calls.submits + calls.saves, 0);
});

test("the screen's read-back answers the same, and never confirms anything", async () => {
  const { api, calls } = load({ rows: [{ status: "confirmed", transaction_hash: hash, receipt }] });
  assert.deepEqual(plain(await api.causeV2CheckDonation(intentId)),
    { ok: true, donation: { ok: true, ...receipt, hash, link: `https://stellar.expert/explorer/testnet/tx/${hash}` } });
  assert.deepEqual(plain(await load({ rows: [] }).api.causeV2CheckDonation(intentId)), { ok: true, donation: null });
  assert.equal(calls.signing + calls.submits + calls.saves, 0);
});

// ── The organizer's and donor's other money steps ─────────────────────────────

const CONFIRMS = [["release", "causeV2ConfirmRelease"], ["claim_fee", "causeV2ConfirmClaimFee"], ["refund", "causeV2ConfirmRefund"], ["submit_proof", "causeV2ConfirmProof"]] as const;
const shownText = (text: unknown) => assert.ok(Object.hasOwn(CAUSE_ORGANIZER_COPY, String(text)), `said in the user's language: ${text}`);
test("a claim, a refund or a proof confirmed again answers with what its review did, and sends nothing", async () => {
  const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
  for (const [action, confirm] of CONFIRMS) {
    const said = async (setup: Setup) => {
      const { api, calls } = load({ action, ...setup });
      const answer = plain(await api[confirm](intentId));
      assert.equal(calls.signing + calls.submits + calls.saves, 0, action);
      assert.deepEqual(plain(await api.causeV2CheckReview(intentId, action)).operation ?? null, setup.rows === "unavailable" || !setup.rows!.length ? null : answer, "the read-back says the same");
      return answer;
    };
    assert.deepEqual(await said({ rows: [{ status: "confirmed", transaction_hash: hash, receipt: { action, transactionHash: hash } }] }), { ok: true, action, transactionHash: hash, hash, link });
    for (const status of ["submitting", "pending"]) {
      const { error, ...pending } = await said({ rows: [{ status, transaction_hash: hash, receipt: null }] });
      assert.deepEqual(pending, { ok: false, pending: true, hash, link }); shownText(error);
    }
    const failed = await said({ rows: [{ status: "failed", transaction_hash: hash, receipt: null }] });
    assert.deepEqual([failed.ok, failed.pending], [false, false]); shownText(failed.error);
    const unread = await said({ rows: "unavailable" });
    assert.deepEqual([unread.pending, unread.hash], [true, null]);
    assert.equal((await said({ rows: [] })).pending, undefined, "nothing was sent for this review");
  }
  assert.equal((await load({}).api.causeV2CheckReview(intentId, "end")).ok, false);
});

/** One signed-in wallet over the real actions, reviews and status check; the network is `net`, and nothing leaves the process. */
function world() {
  const owner = "11111111-1111-4111-8111-111111111111", key = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)), wallet = key.publicKey();
  const now = Math.floor(Date.now() / 1000), registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault } });
  const stage = { amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "93000000", grossFunded: "100000000", vaultFee: "1000000", salapiFee: "1000000", organizerFee: "5000000",
    proofHash: null, proofUri: "", reviewDeadline: "0", ratingsCount: 3, ratingsSum: 15, approved: true, released: false, approvedAt: String(now - 2 * 86_400) };
  const campaign = { id: "5", title: "Water", config: { creator: wallet, beneficiary: wallet, token: IDS.usdcSac, organizerFeeBps: 500, fundingDeadline: "4102444800", recurring: false },
    state: "Funding", paused: false, unlisted: false, currentStage: 0, stages: [stage], feeClaims: [null] as (string | null)[] };
  /** `landed`: the money moved. `behind`: the node asked next has not seen that ledger yet. */
  const net = { during: async () => {}, signedIn: true, landed: false, behind: false, sent: 0, sequence: 0, now, rpc: "NOT_FOUND", horizon: { status: 404, body: { type: "https://stellar.org/horizon-errors/not_found" } as object, closed: now } };
  const seen = () => net.landed && !net.behind;
  const db = createMemorySupabase();
  class Server {
    async getTransaction() { return { status: net.rpc, latestLedgerCloseTime: net.now, oldestLedgerCloseTime: net.now - 86_400 }; }
  }
  const build = () => new sdk.TransactionBuilder(new sdk.Account(wallet, String(net.sequence++)), { fee: "100", networkPassphrase: sdk.Networks.TESTNET, timebounds: { minTime: 0, maxTime: now + 120 } })
    .addOperation(sdk.Operation.bumpSequence({ bumpTo: "1" })).build().toXDR();
  const hashOf = (xdr: string) => Buffer.from(sdk.TransactionBuilder.fromXDR(xdr, sdk.Networks.TESTNET).hash()).toString("hex");
  const load = appRequire({ stubs: {
    "@stellar/stellar-sdk": { ...sdk, rpc: { ...sdk.rpc, Server } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => db },
    "@/lib/server/accountWallet": { readAccountWallet: async () => net.signedIn ? { ok: true, ownerId: owner, address: wallet, passkey: false } : { ok: false, code: "guest" } },
    // The review is used up and its operation not saved yet: `during` is what else arrives at that moment.
    "@/lib/server/userWallet": { getConfirmSigning: async () => { await net.during(); return { publicKey: wallet, signing: key.secret() }; },
      getAuthenticatedSigner: async () => { await net.during(); return { publicKey: wallet, secret: key.secret(), demo: false }; } },
    "@/lib/server/accountSpending": { readAccountBalances: async () => ({ ok: true, ownerId: owner, usdc: { trustline: true, authorized: true, availableUnits: "500000000" },
      balance: { availableStroops: "1000000000", nativeStroops: "1000000000", reserveStroops: "0", liabilitiesStroops: "0", checkedAt: new Date().toISOString() } }) },
    "@/lib/server/causeUsdcLines": { causeRefundLineRefusal: async () => null, causeReleaseLineRefusal: async () => null, causeClaimFeeLineRefusal: async () => null },
    "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/causeCampaignV2": { causeV2TestnetKycWaiverEnabled: () => true, verifiedCauseDeployment: async (deployment: { contractId: string }) => deployment.contractId,
      readCauseV2Campaign: async (deployment: { contractId: string }) => ({ contractId: deployment.contractId, now: BigInt(now), campaign: seen() ? { ...campaign,
        ...(campaign.state === "Approved" ? { currentStage: 1, stages: [{ ...stage, released: true }] } : campaign.state === "Released" ? { feeClaims: [String(now)] } : {}) } : campaign }) },
    "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/publicCatalogSnapshot": { dropCatalogSnapshots() {} },
    "@/lib/server/stellar": { ...registry.stellar, prewarmSubmission() {}, prepareContractCallAs: async () => ({ transactionXdr: build(), feeStroops: "100" }),
      preparedContractCallHashAs: (_signing: unknown, xdr: string) => hashOf(xdr),
      submitPreparedContractCallAs: async (_signing: unknown, xdr: string) => { net.sent++; net.landed = true; return { ok: true, hash: hashOf(xdr), value: null }; },
      readContract: async (_contract: string, method: string) => method === "contribution" ? { refunded: campaign.state === "Refundable" && seen(), gross_stages: [100_000_000n] } : 1n },
  }, globals: { process: { env: { STELLAR_RPC_URL: "https://isolated.invalid", NEXT_PUBLIC_SITE_URL: "https://salapi.app", ...registry.env } },
    fetch: async (url: string) => new URL(url).pathname === "/" ? Response.json({ history_latest_ledger_closed_at: new Date(net.horizon.closed * 1000).toISOString() })
      : net.horizon.status === 0 ? Promise.reject(new Error("offline")) : Response.json(net.horizon.body, { status: net.horizon.status }) } });
  type Answer = { ok: boolean; pending?: boolean; hash?: string; link?: string; error?: string; intentId?: string; transactionHash?: string };
  return { api: load<Record<string, (...args: unknown[]) => Promise<Answer>>>("@/app/cause-v2-actions"), net, campaign, stage, build, hashOf, owner, wallet,
    operations: () => db.memory.rows("cause_campaign_v2_operations") };
}

test("a claim or a refund that went through while its receipt could not be read yet is pending under its hash, is sent once, and settles", async () => {
  for (const [name, state, route, args] of [["Refund", "Refundable", "v3-5", []], ["Release", "Approved", "v3-5", [true]], ["ClaimFee", "Released", "v4-5", [0]]] as const) {
    const { api, net, campaign, stage, operations } = world();
    campaign.state = state; stage.released = state === "Released";
    const review = await api[`causeV2Prepare${name}`](route, ...args);
    assert.equal(review.ok, true, review.error);
    // Signed out before Confirm: said as it is, and the review stays open for after signing in.
    net.signedIn = false;
    const guest = await api[`causeV2Confirm${name}`](review.intentId);
    assert.deepEqual([guest.pending, guest.error, net.sent], [undefined, "Sign in with your Salapi account before confirming this transaction.", 0], name);
    net.signedIn = true; net.behind = true;
    // The same request once more, before the first one saved what it sends.
    let twin: typeof guest | undefined;
    net.during = async () => { net.during = async () => {}; twin = await api[`causeV2Confirm${name}`](review.intentId); };
    const first = await api[`causeV2Confirm${name}`](review.intentId);
    assert.deepEqual([twin!.ok, twin!.pending, twin!.hash], [false, true, null], name);
    assert.deepEqual([first.ok, first.pending, first.hash], [false, true, operations()[0].transaction_hash], name); assert.ok(first.link!.endsWith(first.hash!));
    const again = await api[`causeV2Confirm${name}`](review.intentId);
    assert.deepEqual([again.ok, again.pending, again.hash, net.sent], [false, true, first.hash, 1], name);
    // The network knows it, the node read after that does not: still to be checked, under the same hash.
    net.rpc = "SUCCESS";
    const early = await api.causeV2CheckOperation(first.hash);
    assert.deepEqual([early.ok, early.pending, early.hash], [false, true, first.hash], name);
    net.behind = false;
    assert.equal((await api.causeV2CheckOperation(first.hash)).ok, true, name);
    const settled = await api[`causeV2Confirm${name}`](review.intentId);
    assert.deepEqual([settled.ok, settled.transactionHash, net.sent], [true, first.hash, 1], name);
    if (name === "Refund") {
      const more = await api.causeV2PrepareRefund(route);
      assert.deepEqual([more.ok, more.error], [false, "Your refund from this cause was already sent to your wallet."]); shownText(more.error);
    }
  }
});

test("an operation that can no longer land settles as failed and frees the next one, only once Horizon proves it", async () => {
  const pendingGift = () => {
    const w = world(), xdr = w.build(), hash = w.hashOf(xdr);
    w.operations().push({ operation_id: "op", owner_id: w.owner, wallet_address: w.wallet, contract_id: IDS.v3, campaign_id: "5", action: "donate", status: "pending", transaction_hash: hash,
      transaction_xdr: xdr, payload: { amountStroops: "100000000", organizerFeeBps: 500, amountUsd: "10.00", asset: "USDC" }, receipt: null, created_at: new Date().toISOString() });
    // A ledger from after its last valid second (120 s), and five minutes more for Horizon.
    w.net.now += 121; w.net.horizon.closed += 425;
    return { ...w, hash, check: () => w.api.causeV2CheckOperation(hash), status: () => w.operations()[0].status };
  };
  const never = pendingGift();
  assert.equal((await never.api.causeV2PrepareDonation("v3-5", "10.00")).ok, false, "blocked while it is unknown");
  const gone = await never.check();
  assert.deepEqual([gone.ok, !!gone.pending, never.status()], [false, false, "failed"]);
  for (const copy of [CAUSE_V42_COPY, CAUSE_ORGANIZER_COPY]) assert.ok(Object.hasOwn(copy, gone.error!), "said in the user's language");
  assert.equal((await never.api.causeV2PrepareDonation("v3-5", "10.00")).ok, true, "the donor can give again");
  // The same for an organizer's setting.
  const setting = pendingGift();
  Object.assign(setting.operations()[0], { action: "set_paused", payload: { action: "pause", value: true } });
  assert.equal((await setting.api.causeV2CheckManageAction(setting.hash)).pending, undefined); assert.equal(setting.status(), "failed");
  // Horizon still has one the RPC forgot.
  const kept = pendingGift(); Object.assign(kept.net.horizon, { status: 200, body: { successful: true } });
  assert.equal((await kept.check()).ok, true); assert.equal(kept.status(), "confirmed");
  // Salapi paid its fee: Horizon answers the saved hash with the fee bump that carried it.
  const carried = pendingGift(), outer = "f".repeat(64); Object.assign(carried.net.horizon, { status: 200, body: { successful: true, fee_bump_transaction: { hash: outer } } });
  const landed = await carried.check();
  assert.deepEqual([landed.ok, landed.hash, carried.status()], [true, outer, "confirmed"]);
  const refused = pendingGift(); Object.assign(refused.net.horizon, { status: 200, body: { successful: false } });
  assert.equal(!!(await refused.check()).pending, false); assert.equal(refused.status(), "failed");
  // Nobody can say so yet: still pending, never guessed.
  for (const [why, change] of [["it may still land", w => { w.net.now -= 1; }], ["Horizon is behind", w => { w.net.horizon.closed -= 60; }], ["the 404 is not Horizon's", w => { w.net.horizon.body = { error: "no such route" }; }], ["Horizon can't be asked", w => { w.net.horizon.status = 0; }],
    ["Horizon is down", w => { w.net.horizon.status = 503; }]] as Array<[string, (w: ReturnType<typeof pendingGift>) => void]>) {
    const w = pendingGift(); change(w);
    assert.equal((await w.check()).pending, true, why); assert.equal(w.status(), "pending", why);
  }
});
