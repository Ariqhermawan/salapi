import test from "node:test";
import assert from "node:assert/strict";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";
import { appRequire } from "./app-require.ts";
import { noControls } from "./cause-deployments-stub.mts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const walletAddress = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";

/** The real actions over stand-ins for the wallet, the saved review, the contract and the operations table. */
function loadActions(overrides: Record<string, unknown> = {}) {
  return appRequire({ stubs: {
    // The campaigns below are already in their parsed shape.
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (value: unknown) => value },
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      consumeConfirmationIntent: async () => ({}), createConfirmationIntent: async () => ({}),
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ demo: false, publicKey: walletAddress, secret: "secret" }) },
    "@/lib/server/causeV1Operations": {
      readPendingCauseV1Donation: async () => null, readPendingCauseV1Operation: async () => null,
    },
    ...overrides,
  }, globals: { process: { env: {} } } })<Record<string, (...args: unknown[]) => Promise<TestActionResult>>>("@/app/cause-v1-actions");
}

type TestActionResult = { ok: boolean; error?: string; ownerId?: string; causes?: Array<{ id: string }>;
  intentId?: string; action?: string; transactionHash?: string };

function campaign(creator = walletAddress, id = "7") {
  return { id, config: { creator, token: "token", organizerFeeBps: 0, fundingDeadline: "1900000000", recurring: false },
    title: "Cause title", state: "Funding", goal: "1000", total: "0", netTotal: "0", escrow: "0",
    paused: false, unlisted: false, stages: [] };
}

test("owner cause list returns only campaigns created by the current wallet", async () => {
  const mine = campaign();
  const other = campaign("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "6");
  let requested: unknown[] = [];
  const api = loadActions({
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value },
      readContract: async (_contract: string, method: string, args: unknown[]) => {
        if (method === "campaigns") { requested = args; return [mine, other]; }
        return method === "version" ? 1 : method === "token" ? "token" : null;
      },
    },
  });
  const result = await api.causeV1ReadOwnedCauses("0");
  assert.deepEqual(result.causes?.map(item => item.id), ["7"]);
  assert.equal(result.ownerId, ownerId);
  assert.equal(requested[0], 0n);
  assert.equal(requested[1], 20);
});

test("settings preparation refuses a non-owner before preparing a transaction", async () => {
  let prepares = 0;
  const api = loadActions({
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, bool: (value: boolean) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : campaign("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"),
      prepareContractCallAs: async () => { prepares++; return { transactionXdr: "xdr", feeStroops: "100" }; },
    },
  });
  const result = await api.causeV1PrepareManageAction("7", "pause", true);
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /verified cause organizer/);
  assert.equal(prepares, 0);
});

test("pause setting is confirmed once and stored for pending recovery", async () => {
  const fixture = campaign();
  const calls: string[] = [];
  const payload = { kind: "cause_v1_manage", contractId, campaignId: "7", creator: walletAddress,
    action: "pause", value: true, before: false,
    snapshot: { id: "7", creator: walletAddress, state: "Funding", paused: false, unlisted: false, goal: "1000", total: "0" } };
  const api = loadActions({
    "@/lib/server/confirmationIntent": {
      getConfirmationWallet: async () => ({ ownerId, address: walletAddress }),
      consumeConfirmationIntent: async (_id: unknown, action: string) => {
        assert.equal(action, "cause_v1_set_paused");
        return { ownerId, walletAddress, payload, transactionXdr: "xdr", feeStroops: "100" };
      },
      createConfirmationIntent: async ({ action }: { action: string }) => ({ id: "intent-1", action, expiresAt: "later" }),
      cancelConfirmationIntent: async () => true,
    },
    "@/lib/server/stellar": {
      causeCampaignV1Id: () => contractId, CONTRACTS: { tokenXlmSac: "token", usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, bool: (value: boolean) => value },
      readContract: async (_contract: string, method: string) => method === "version" ? 1 : method === "token" ? "token" : fixture,
      prepareContractCallAs: async (_address: string, _contract: string, method: string, args: unknown[]) => {
        calls.push(`prepare:${method}:${args.join(",")}`); return { transactionXdr: "xdr", feeStroops: "100" };
      },
      preparedContractCallHashAs: () => "a".repeat(64),
      submitPreparedContractCallAs: async (_secret: string, _xdr: string, input: { method: string }) => {
        calls.push(`submit:${input.method}`); return { ok: true, hash: "a".repeat(64) };
      },
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    },
    "@/lib/server/causeV1Operations": {
      readCauseV1Operation: async () => ({}), readPendingCauseV1Donation: async () => null,
      readPendingCauseV1Operation: async () => null,
      saveCauseV1Operation: async () => { calls.push("save"); return {}; },
      setCauseV1OperationStatus: async (_owner: string, _hash: string, status: string) => { calls.push(`status:${status}`); return {}; },
    },
  });
  const prepared = await api.causeV1PrepareManageAction("7", "pause", true);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.intentId, "intent-1");
  const confirmed = await api.causeV1ConfirmManageAction("intent-1", "pause");
  assert.equal(confirmed.ok, true);
  assert.deepEqual(calls, ["prepare:set_paused:7,true", "save", "submit:set_paused", "status:confirmed"]);
});

test("a landed setting of an earlier cause drops the warm public lists, also one only found later; a gift or a failed one does not", async () => {
  const hash = "c".repeat(64), dropped: string[] = [];
  /** The saved operation, over the real modules that record how it ended. */
  const load = (path: string, action: string, value: boolean | null, stellar: Record<string, unknown> = {}) => {
    dropped.length = 0;
    const row = { operation_id: "op-1", owner_id: ownerId, wallet_address: walletAddress, contract_id: contractId, campaign_id: "7", action, status: "pending",
      transaction_hash: hash, transaction_xdr: "xdr", fee_stroops: "100", amount_stroops: null, payload: { action: ({ set_paused: "pause", set_unlisted: "unlist" } as Record<string, string>)[action] ?? action, value }, receipt: null };
    const query: Record<string, unknown> = { maybeSingle: async () => ({ data: row, error: null }) };
    for (const step of ["select", "eq", "in", "update"]) query[step] = () => query;
    return appRequire({ stubs: {
      "next/cache": { revalidateTag: (tag: string, profile: unknown) => { dropped.push(`${tag} ${JSON.stringify(profile)}`); } },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: () => query }) }, "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
      "@/lib/server/landingStats": { refreshLandingStatsAfter() {} },
      "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId, address: walletAddress }) },
      "@/lib/server/causeDeployments": { pinnedCauseV2ContractIds: () => [contractId], causeV2DeploymentByContract: () => ({ key: "v3", contractId }) },
      "@/lib/server/causeCampaignV2": { verifiedCauseDeployment: async () => contractId,
        readCauseV2Campaign: async () => ({ contractId, campaign: { paused: value, unlisted: value, state: "Ended" } }) },
      "@/lib/server/stellar": { causeCampaignV1Id: () => contractId, txLink: (of: string) => of, submittedTransactionStatus: async () => ({ ok: true, hash, value: null }), ...stellar },
    }, globals: { process: { env: {} } } })<Record<string, (...args: unknown[]) => Promise<TestActionResult>>>(path);
  };
  const v1 = "@/app/cause-v1-actions", v2 = "@/app/cause-v2-actions";
  for (const [action, value] of [["set_paused", true], ["set_unlisted", true], ["set_unlisted", false], ["end", null]] as const) {
    for (const [path, name] of [[v1, "causeV1CheckManageAction"], [v2, "causeV2CheckManageAction"]]) {
      const result = await load(path, action, value)[name](hash);
      assert.equal(result.ok, true, `${name} ${action}: ${result.error}`);
      assert.deepEqual(dropped, ['public-cause-catalog {"expire":1}'], `${name} ${action}`);
      await load(path, action, value, { submittedTransactionStatus: async () => ({ ok: false, pending: false, error: "failed" }) })[name](hash);
      assert.deepEqual(dropped, [], `${name} ${action}: it did not land`);
    }
  }
  const { setCauseV1OperationStatus } = load("@/lib/server/causeV1Operations", "donate", null) as unknown as typeof import("../lib/server/causeV1Operations.ts");
  await setCauseV1OperationStatus(ownerId, hash, "confirmed", { action: "donate" });
  assert.deepEqual(dropped, [], "a gift shows by itself (lib/catalog-fresh.ts)");
});

// ── Your causes: one list over every contract (lib/owned-causes.ts) ──────────────────────────────────────────────────

type Reads = Parameters<typeof import("../lib/owned-causes.ts").addOwnedCauses>[1];
const NONE = { ok: true as const, causes: [], nextBefore: null }, NO_V5 = { ok: true as const, rows: [] };
const GUEST = { ok: false as const, error: "Sign in to see your causes.", guest: true }, DOWN = { ok: false as const, error: "Cause history is unavailable.", guest: false };
const earlier = (id: number, change: Record<string, unknown> = {}) => ({ id: String(id), title: `Earlier ${id}`, category: "Health", state: "Funding", paused: false, unlisted: false,
  createdAt: String(1_800_000_000 + id), netTotal: "50000000", total: "60000000", goal: "1000000000", donorCount: 2, escrow: "50000000", currentStage: 0, stages: [], ...change });
const v5Row = (id: number, change: Record<string, unknown> = {}) => ({ routeId: `v5-${id}`, title: `Cause ${id}`, photoUrl: null, state: "Open", organizerFeeBps: 300, category: "Education",
  createdAt: (1_800_000_100 + id) * 1000, donorCount: 3, unlisted: false, donatedUnits: "250000000", goalUnits: "1000000000", poolUnits: "250000000", withdrawableUnits: "250000000", withdrawnUnits: "0", onProfile: true, unsettled: null,
  money: { toWithdrawUnits: "237500000", firstUnits: "150000000", reachedUnits: "0", unprovenUnits: "0", lockedUnits: "0", lockedFeeUnits: "0", openUnits: "0", movedUnits: "0" }, ...change });
const reads = (change: Record<string, unknown> = {}) => ({ v1: NONE, v2: NONE, v3: NONE, v4: NONE, v5: NO_V5, photos: {}, reported: [], ...change }) as unknown as Reads;

/** The real list rules over an action that answers `answers` one by one and keeps what it was asked for. */
function ownedList(...answers: unknown[]) {
  const asked: unknown[][] = [];
  const list = appRequire({ stubs: { "@/app/owned-causes-actions": { readOwnedCausePages: async (...cursors: unknown[]) => {
    asked.push(cursors);
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  } } } })<typeof import("../lib/owned-causes.ts")>("@/lib/owned-causes");
  return { ...list, asked };
}

test("Your causes names all six states of a Cause v5, with the tone its chip wears", () => {
  const { addOwnedCauses } = ownedList();
  const standing = (change: Record<string, unknown>) => {
    const [cause] = addOwnedCauses(null, reads({ v5: { ok: true, rows: [v5Row(7, change)] } })).causes;
    return [cause.status, cause.tone];
  };
  assert.deepEqual(standing({ state: "Open" }), ["Live", "live"]);
  assert.deepEqual(standing({ state: "Open", unlisted: true }), ["Hidden from search", "quiet"]);
  assert.deepEqual(standing({ state: "Paused" }), ["Paused", "quiet"]);
  assert.deepEqual(standing({ state: "Ended" }), ["Ended", "quiet"]);
  assert.deepEqual(standing({ state: "Refunding" }), ["Refunds open", "refund"]);
  assert.deepEqual(standing({ state: "Refunding", poolUnits: "0" }), ["Closed", "quiet"], "everything was withdrawn: there is nothing to refund");
  assert.deepEqual(standing({ state: "Closed" }), ["Closed", "quiet"]);
  assert.deepEqual(standing({ state: "Frozen" }), ["Stopped", "refund"]);
});

test("Your causes says the goal is met and the cause still open only while it takes gifts", () => {
  const { addOwnedCauses } = ownedList(), now = 1_800_000_000_000, config = { fundingDeadline: "1800086400" };
  const met = (row: Record<string, unknown>, controls?: Record<string, unknown>) => addOwnedCauses(null, reads({ ...row, controls }), now).causes[0].goalMet;
  // 101 given of 100, 98.98 after the fee: the contract still takes a gift.
  const v3 = (change: Record<string, unknown> = {}) => ({ v3: { ...NONE, causes: [earlier(9, { config, state: "Funding", total: "1010000000", netTotal: "989800000", ...change })] } });
  assert.equal(met(v3()), true);
  for (const change of [{ total: "999999999", netTotal: "980000000" }, { netTotal: "1000000000" }, { paused: true }, { state: "AwaitingProof" }, { config: { fundingDeadline: "1800000000" } }])
    assert.equal(met(v3(change)), false, JSON.stringify(change));
  assert.equal(met(v3(), { held: ["v3-9"], hidden: [] }), false, "an admin holds it");
  const v5 = (change: Record<string, unknown> = {}) => ({ v5: { ok: true, rows: [v5Row(7, { donatedUnits: "1000000000", ...change })] } });
  assert.equal(met(v5()), true);
  for (const change of [{ donatedUnits: "999999999" }, { state: "Ended" }, { state: "Paused" }, { held: { withdraw: false, proof: false, paused: true } }]) assert.equal(met(v5(change)), false, JSON.stringify(change));
});

test("Your causes lists every Cause v5 beside the earlier ones, newest first, each figure in its own money", async () => {
  const { loadOwnedCauses } = ownedList(reads({ v2: { ...NONE, causes: [earlier(3)] }, v4: { ...NONE, causes: [earlier(300)] },
    v5: { ok: true, rows: [5, 4, 3, 2, 1].map(id => v5Row(id, { donatedUnits: String(id * 10_000_000) })) } }));
  const { causes, problem } = await loadOwnedCauses(null);
  assert.deepEqual(causes.map(cause => cause.routeId), ["v4-300", "v5-5", "v5-4", "v5-3", "v5-2", "v5-1", "v2-3"]);
  assert.equal(problem, false);
  const [v4, v5] = causes, xlm = causes.at(-1)!;
  // What donors gave a v5 cause is whole: its fees come off when it is withdrawn. The earlier kinds say raised the same way (owner, 26 Dec 2026).
  assert.deepEqual([v5.asset, v5.raisedUnits, v5.goalUnits, v5.donorCount, v5.category, v5.money?.feePercent], ["USDC", "50000000", "1000000000", 3, "Education", 3]);
  assert.deepEqual([v4.asset, v4.raisedUnits, v4.money, xlm.asset, xlm.status], ["USDC", "60000000", null, "XLM", "Live"]);
});

test("every cause but a Cause v1 has a history, and the list says which hold something yet", () => {
  const { addOwnedCauses } = ownedList(), one = (key: string, stages: unknown[]) => addOwnedCauses(null, reads({ [key]: { ...NONE, causes: [earlier(3, { stages })] } })).causes[0].past;
  const waits = { released: false, proofHash: null, organizerFee: "0" };
  for (const key of ["v2", "v3", "v4"]) assert.deepEqual([one(key, [waits]), one(key, [waits, { ...waits, proofHash: "ab" }]), one(key, [{ ...waits, released: true }])], [false, true, true], key);
  assert.equal(one("v1", [{ ...waits, released: true }]), null, "its own page tells it");
  const v5 = (withdrawnUnits: string) => addOwnedCauses(null, reads({ v5: { ok: true, rows: [v5Row(7, { withdrawnUnits })] } })).causes[0].past;
  assert.deepEqual([v5("0"), v5("150000000")], [false, true]);
});

test("an illustrated disaster shows the cover that goes with its title, any other cause its own (24 Dec 2026)", () => {
  const { addOwnedCauses } = ownedList(), own = "https://store.example/own.jpg";
  const covers = (title?: string) => addOwnedCauses(null, reads({ photos: { "v3-5": own, "v3-6": own, "v4-2": own, "v4-7": own },
    ...Object.fromEntries(["v3", "v4"].map(key => [key, { ...NONE, causes: DISASTER_SHOWCASES.filter(item => item.routeId.startsWith(key))
      .map(item => earlier(Number(item.routeId.slice(3)), { title: title ?? item.chainTitle })).concat(key === "v4" ? [earlier(7)] : []) }])) }))
    .causes.map(cause => [cause.routeId, cause.photoUrl]).sort();
  const cover = (routeId: string) => DISASTER_SHOWCASES.find(item => item.routeId === routeId)!.photos[0].src;
  assert.deepEqual(covers(), [["v3-5", cover("v3-5")], ["v3-6", cover("v3-6")], ["v4-2", cover("v4-2")], ["v4-3", cover("v4-3")], ["v4-7", own]]);
  assert.deepEqual(covers("Another title"), [["v3-5", own], ["v3-6", own], ["v4-2", own], ["v4-3", null], ["v4-7", own]], "the id alone is not enough");
});

test("a history that could not be read is said, never drawn as no causes, and it is asked again", async () => {
  // Its money may be in the one that failed.
  const alone = ownedList(reads({ v5: { ok: false, code: "unavailable" } }), reads({ v1: null, v2: null, v3: null, v4: null, v5: { ok: true, rows: [v5Row(1)] } }));
  const first = await alone.loadOwnedCauses(null);
  assert.deepEqual([first.causes, first.problem], [[], true]);
  const again = await alone.loadOwnedCauses(first);
  assert.deepEqual(alone.asked, [["0", "0", "0", "0", "0"], [null, null, null, null, "0"]], "only what is missing is read again");
  assert.deepEqual([again.causes.map(cause => cause.routeId), again.problem], [["v5-1"], false]);

  const beside = await ownedList(reads({ v3: { ...NONE, causes: [earlier(1)] }, v5: { ok: false, code: "unavailable" } })).loadOwnedCauses(null);
  assert.deepEqual([beside.causes.length, beside.problem], [1, true]);
  // An answer that never came is a problem too, and a signed-out answer is never "no causes yet".
  const lost = await ownedList(new Error("offline")).loadOwnedCauses(null);
  assert.deepEqual([lost.causes, lost.problem, lost.next.v5], [[], true, "0"]);
  assert.equal((await ownedList(reads({ v1: GUEST, v2: GUEST, v3: GUEST, v4: GUEST })).loadOwnedCauses(null)).problem, true);
});

test("the server reads on until the list holds every cause the account launched, and no further", async () => {
  const none = ownedList();
  assert.deepEqual([(await none.loadEveryOwnedCause(0)).causes, none.asked], [[], []], "no launched cause: nothing is read");
  const page = (id: number | null, nextBefore: string | null) => reads({ v3: { ok: true, causes: id === null ? [] : [earlier(id)], nextBefore } });
  const list = ownedList(page(40, "21"), page(null, "11"), page(7, "3"));
  const whole = await list.loadEveryOwnedCause(2);
  assert.deepEqual(whole.causes.map(cause => cause.routeId), ["v3-40", "v3-7"]);
  assert.deepEqual(list.asked.map(cursors => cursors[2]), ["0", "21", "11"]);
  // Page 3 is left, and it is other people's: nothing offers to load it.
  assert.equal(list.hasOlderCauses(whole), false);
  const short = await ownedList(page(40, "21"), page(null, null)).loadEveryOwnedCause(2);
  assert.deepEqual([short.causes.length, short.problem], [1, false], "one launch is not on its contract any more: the list ends where the contract does");
  const once = ownedList(page(40, "21"));
  assert.equal((await once.loadEveryOwnedCause(null)).causes.length, 1, "how many it launched is unknown: one page, then Load older causes");
  assert.equal(once.asked.length, 1);
});

test("Load older causes reads on until one more is found, the list is whole, or a read fails", async () => {
  const page = (id: number | null, nextBefore: string | null) => reads({ v3: { ok: true, causes: id === null ? [] : [earlier(id)], nextBefore } });
  // The first page held none of this account's: that is a list not finished, and the next press finds the cause two pages on.
  const deep = ownedList(page(null, "61"), page(null, "41"), page(12, "21"));
  const first = await deep.loadOwnedCauses(null);
  assert.deepEqual([first.causes, first.problem, deep.hasOlderCauses(first)], [[], false, true]);
  const found = await deep.loadMoreOwnedCauses(first, null);
  assert.deepEqual([found.causes.map(cause => cause.routeId), deep.hasOlderCauses(found)], [["v3-12"], true], "how many there are is unknown: older pages stay on offer");
  const ends = ownedList(page(null, "61"), page(null, null)), none = await ends.loadMoreOwnedCauses(null, null);
  assert.deepEqual([none.causes, ends.hasOlderCauses(none), ends.asked.length], [[], false, 2]);
  const broken = ownedList(page(null, "61"), new Error("offline")), lost = await broken.loadMoreOwnedCauses(null, 1);
  assert.deepEqual([lost.problem, lost.next.v3, broken.asked.length], [true, "61", 2], "what failed is asked again on the next press");
  const far = ownedList(...Array.from({ length: 20 }, (_, index) => page(null, String(900 - index))));
  await far.loadMoreOwnedCauses(null, 1);
  assert.equal(far.asked.length, 12, "one press never reads without end");
});

test("an earlier cause that nobody gave to is over, on its chip as in its sentence", () => {
  const { addOwnedCauses } = ownedList();
  const shown = (change: Record<string, unknown>) => { const [cause] = addOwnedCauses(null, reads({ v4: { ...NONE, causes: [earlier(9, change)] } })).causes; return [cause.status, cause.tone, cause.step.done]; };
  for (const state of ["AwaitingProof", "Refundable"]) assert.deepEqual(shown({ state, total: "0", netTotal: "0", escrow: "0", donorCount: 0 }), ["Ended", "quiet", true], state);
  assert.deepEqual(shown({ state: "Released", escrow: "0" }), ["Released", "quiet", true]);
  assert.deepEqual(shown({ state: "Refundable" }), ["Refunds open", "refund", false]);
});

test("Your causes holds a claim while a report is open, and never says the money is ready when that could not be read", async () => {
  const at = (days: number) => String(Math.floor(Date.now() / 1000) - days * 86_400);
  const ready = (id: number) => earlier(id, { state: "Approved", stages: [{ proofHash: "a", approved: true, approvedAt: at(2), released: false, grossFunded: "60000000", organizerFee: "0" }] });
  const asked: unknown[][] = [];
  const read = async (answer: { data: unknown; error: unknown }, causes = [ready(9), ready(8), earlier(7)]) => {
    asked.length = 0;
    const query = { select: () => query, in: (...args: unknown[]) => { asked.push(args); return query; }, limit: () => query, abortSignal: async () => answer };
    const { readOwnedCausePages } = appRequire({ stubs: {
      "@/app/cause-v1-actions": { causeV1ReadOwnedCauses: async () => NONE }, "@/app/cause-v5-actions": { causeV5OwnedCauses: async () => NO_V5 },
      "@/app/cause-v2-actions": { causeV2ReadOwnedCauses: async (_before: string, key: string) => key === "v3" ? { ...NONE, causes } : NONE },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => { assert.equal(table, "cause_reports"); return query; } }) }, "@/lib/server/causeControls": noControls,
    } })<typeof import("../app/owned-causes-actions.ts")>("@/app/owned-causes-actions");
    const { addOwnedCauses } = ownedList();
    return addOwnedCauses(null, await readOwnedCausePages("0", "0", "0", "0", "0")).causes.map(cause => cause.step.why);
  };
  const update = "Tell your donors how it is going.", open = "Donors checked your proof. The money is ready to claim.";
  assert.deepEqual(await read({ data: [{ cause_id: "v3-8" }], error: null }), [open, "Salapi is checking a report about this cause. The payout opens by {date}.", update]);
  assert.deepEqual(asked, [["cause_id", ["v3-9", "v3-8"]], ["status", ["received", "under_review"]]], "only what can be claimed is asked about");
  assert.deepEqual(await read({ data: null, error: { message: "down" } }), ["Donors checked your proof.", "Donors checked your proof.", update]);
  await read({ data: [], error: null }, [earlier(7)]);
  assert.deepEqual(asked, [], "nothing to claim: no read");
});

test("what waits for the organizer comes first, then what goes on, then what is over", () => {
  const { addOwnedCauses, byNextStep } = ownedList();
  const { causes } = addOwnedCauses(null, reads({ v4: { ...NONE, causes: [earlier(900, { state: "Released", escrow: "0" }), earlier(800, { donorCount: 0 })] },
    v5: { ok: true, rows: [v5Row(2), v5Row(1, { state: "Closed", poolUnits: "0", money: { ...v5Row(1).money, toWithdrawUnits: "0" } })] } }));
  assert.deepEqual(byNextStep(causes).map(cause => [cause.routeId, cause.step.need, cause.step.done]),
    [["v5-2", true, false], ["v4-800", false, false], ["v4-900", false, true], ["v5-1", false, true]]);
  assert.deepEqual(causes.map(cause => cause.routeId), ["v4-900", "v4-800", "v5-2", "v5-1"], "the list itself keeps its order");
  // Released is at rest: the green of Live is only for a cause that still takes gifts.
  assert.deepEqual([causes[0].status, causes[0].tone], ["Released", "quiet"]);
});

test("a cause says whether the organizer's public profile lists it, and wears its photo when there is one", () => {
  const { addOwnedCauses } = ownedList();
  const page = { v4: { ...NONE, causes: [earlier(9), earlier(8, { unlisted: true }), earlier(7, { state: "Closed", total: "0" }), earlier(6, { state: "Closed" })] },
    v5: { ok: true as const, rows: [v5Row(1, { onProfile: false })] }, photos: { "v4-9": "/a.png" } };
  const { causes } = addOwnedCauses(null, reads({ ...page, controls: { held: [], hidden: [] } }));
  assert.deepEqual(Object.fromEntries(causes.map(cause => [cause.routeId, [cause.onProfile, cause.photoUrl]])),
    { "v4-9": [true, "/a.png"], "v4-8": [false, null], "v4-7": [false, null], "v4-6": [true, null], "v5-1": [false, null] });
  // Whether an admin hid it could not be read: only what is known either way is said.
  assert.deepEqual(addOwnedCauses(null, reads(page)).causes.map(cause => [cause.routeId, cause.onProfile]),
    [["v5-1", false], ["v4-9", null], ["v4-8", false], ["v4-7", false], ["v4-6", null]]);
});

test("older pages are added once, Cause v5 is not read again, and a failed page keeps its place", async () => {
  const list = ownedList(reads({ v3: { ok: true, causes: [earlier(40)], nextBefore: "21" }, v5: { ok: true, rows: [v5Row(1)] } }),
    reads({ v1: null, v2: null, v3: DOWN, v4: null, v5: null }), reads({ v1: null, v2: null, v3: { ok: true, causes: [earlier(20)], nextBefore: null }, v4: null, v5: null }));
  const first = await list.loadOwnedCauses(null);
  assert.equal(list.hasOlderCauses(first), true);
  const failed = await list.loadOwnedCauses(first);
  assert.deepEqual([failed.causes.length, failed.problem, list.hasOlderCauses(failed)], [2, true, true]);
  const done = await list.loadOwnedCauses(failed);
  assert.deepEqual(list.asked.slice(1), [[null, null, "21", null, null], [null, null, "21", null, null]]);
  assert.deepEqual([done.causes.map(cause => cause.routeId), done.problem, list.hasOlderCauses(done)], [["v5-1", "v3-40", "v3-20"], false, false]);
});

test("the one read behind Your causes asks Cause v5 only when it is told to", async () => {
  const calls: string[] = [];
  const { readOwnedCausePages } = appRequire({ stubs: {
    "@/app/cause-v1-actions": { causeV1ReadOwnedCauses: async (before: string) => { calls.push(`v1:${before}`); return NONE; } },
    "@/app/cause-v2-actions": { causeV2ReadOwnedCauses: async (before: string, key = "v2") => { calls.push(`${key}:${before}`); return NONE; } },
    "@/app/cause-v5-actions": { causeV5OwnedCauses: async () => { calls.push("v5"); return NO_V5; } },
  } })<typeof import("../app/owned-causes-actions.ts")>("@/app/owned-causes-actions");
  assert.deepEqual((await readOwnedCausePages("0", "0", "0", "0", "0")).v5, NO_V5);
  assert.deepEqual(calls.splice(0).sort(), ["v1:0", "v2:0", "v3:0", "v4:0", "v5"]);
  // Older pages, and a tab opened before this list had v5 (it sends four values).
  assert.equal((await readOwnedCausePages(null, null, "21", null)).v5, null);
  assert.deepEqual(calls, ["v3:21"]);
});
