import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";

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

// ── Your causes: one list over every contract (lib/owned-causes.ts) ──────────────────────────────────────────────────

type Reads = Parameters<typeof import("../lib/owned-causes.ts").addOwnedCauses>[1];
const NONE = { ok: true as const, causes: [], nextBefore: null }, NO_V5 = { ok: true as const, rows: [] };
const GUEST = { ok: false as const, error: "Sign in to see your causes.", guest: true }, DOWN = { ok: false as const, error: "Cause history is unavailable.", guest: false };
const earlier = (id: number, change: Record<string, unknown> = {}) => ({ id: String(id), title: `Earlier ${id}`, category: "Health", state: "Funding", paused: false, unlisted: false,
  createdAt: String(1_800_000_000 + id), netTotal: "50000000", total: "60000000", goal: "1000000000", donorCount: 2, ...change });
const v5Row = (id: number, change: Record<string, unknown> = {}) => ({ routeId: `v5-${id}`, title: `Cause ${id}`, photoUrl: null, state: "Open", organizerFeeBps: 300, category: "Education",
  createdAt: (1_800_000_100 + id) * 1000, donorCount: 3, unlisted: false, donatedUnits: "250000000", goalUnits: "1000000000", poolUnits: "250000000", withdrawableUnits: "250000000", withdrawnUnits: "0", ...change });
const reads = (change: Record<string, unknown> = {}) => ({ v1: NONE, v2: NONE, v3: NONE, v4: NONE, v5: NO_V5, ...change }) as unknown as Reads;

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

test("Your causes lists every Cause v5 beside the earlier ones, newest first, each figure in its own money", async () => {
  const { loadOwnedCauses } = ownedList(reads({ v2: { ...NONE, causes: [earlier(3)] }, v4: { ...NONE, causes: [earlier(300)] },
    v5: { ok: true, rows: [5, 4, 3, 2, 1].map(id => v5Row(id, { donatedUnits: String(id * 10_000_000) })) } }));
  const { causes, problem, signedOut } = await loadOwnedCauses(null);
  assert.deepEqual(causes.map(cause => cause.routeId), ["v4-300", "v5-5", "v5-4", "v5-3", "v5-2", "v5-1", "v2-3"]);
  assert.deepEqual([problem, signedOut], ["", false]);
  const [v4, v5] = causes, xlm = causes.at(-1)!;
  // What donors gave a v5 cause is whole: its fees come off when it is withdrawn. The earlier kinds show what is left after theirs.
  assert.deepEqual([v5.asset, v5.raisedUnits, v5.goalUnits, v5.donorCount, v5.category, v5.withdrawableUnits], ["USDC", "50000000", "1000000000", 3, "Education", "250000000"]);
  assert.deepEqual([v4.asset, v4.raisedUnits, v4.withdrawableUnits, xlm.asset, xlm.status], ["USDC", "50000000", null, "XLM", "Live"]);
});

test("a history that could not be read is said, never drawn as no causes, and it is asked again", async () => {
  // Its money may be in the one that failed.
  const alone = ownedList(reads({ v5: { ok: false, code: "unavailable" } }), reads({ v1: null, v2: null, v3: null, v4: null, v5: { ok: true, rows: [v5Row(1)] } }));
  const first = await alone.loadOwnedCauses(null);
  assert.deepEqual([first.causes, first.signedOut, first.problem], [[], false, "Some cause history could not be loaded. Try again."]);
  const again = await alone.loadOwnedCauses(first);
  assert.deepEqual(alone.asked, [["0", "0", "0", "0", "0"], [null, null, null, null, "0"]], "only what is missing is read again");
  assert.deepEqual([again.causes.map(cause => cause.routeId), again.problem], [["v5-1"], ""]);

  const beside = await ownedList(reads({ v3: { ...NONE, causes: [earlier(1)] }, v5: { ok: false, code: "unavailable" } })).loadOwnedCauses(null);
  assert.deepEqual([beside.causes.length, beside.problem], [1, "Some cause history could not be loaded. Try again."]);
  // Nothing could be read: the server's reason when it is one the reader's language has, never a raw error; and an answer that never came is a problem too.
  const refused = async (error: string) => (await ownedList(reads(Object.fromEntries(["v1", "v2", "v3", "v4"].map(key => [key, { ...DOWN, error }])))).loadOwnedCauses(null)).problem;
  const noWallet = "Your personal Testnet wallet is not ready. Set it up before confirming a transaction.";
  assert.deepEqual([await refused(noWallet), await refused("fetch failed")], [noWallet, "Cause history is unavailable. Refresh and try again."]);
  const lost = await ownedList(new Error("offline")).loadOwnedCauses(null);
  assert.deepEqual([lost.causes, lost.signedOut, lost.problem], [[], false, "Cause history is unavailable. Refresh and try again."]);
});

test("a guest is asked to sign in, whether the Cause v5 switch is on or off", () => {
  const { addOwnedCauses } = ownedList(), guests = { v1: GUEST, v2: GUEST, v3: GUEST, v4: GUEST };
  assert.equal(addOwnedCauses(null, reads(guests)).signedOut, true, "off: v5 answers none without asking who reads");
  assert.equal(addOwnedCauses(null, reads({ ...guests, v5: { ok: false, code: "signed_out" } })).signedOut, true);
  assert.equal(addOwnedCauses(null, reads({ ...guests, v2: DOWN })).signedOut, false);
  assert.equal(addOwnedCauses(null, reads()).signedOut, false, "signed in, with no cause yet");
});

test("older pages are added once, Cause v5 is not read again, and a failed page keeps its place", async () => {
  const list = ownedList(reads({ v3: { ok: true, causes: [earlier(40)], nextBefore: "21" }, v5: { ok: true, rows: [v5Row(1)] } }),
    reads({ v1: null, v2: null, v3: DOWN, v4: null, v5: null }), reads({ v1: null, v2: null, v3: { ok: true, causes: [earlier(20)], nextBefore: null }, v4: null, v5: null }));
  const first = await list.loadOwnedCauses(null);
  assert.equal(list.hasOlderCauses(first), true);
  const failed = await list.loadOwnedCauses(first);
  assert.deepEqual([failed.causes.length, failed.problem, list.hasOlderCauses(failed)], [2, "Some older causes could not be loaded. Try again.", true]);
  const done = await list.loadOwnedCauses(failed);
  assert.deepEqual(list.asked.slice(1), [[null, null, "21", null, null], [null, null, "21", null, null]]);
  assert.deepEqual([done.causes.map(cause => cause.routeId), done.problem, list.hasOlderCauses(done)], [["v5-1", "v3-40", "v3-20"], "", false]);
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
