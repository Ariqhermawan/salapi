import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// salapi.app, 20 Dec 2026: a Confirm whose answer was lost and was sent again met its own single-use review and answered
// "already used". The screen then read only pending donations, so a gift already confirmed looked unsent and Donate was
// offered again. A Confirm for a review already used now answers with what that review did, read back from the operation
// saved before its submission (matched by the review's own transaction), and nothing is signed or sent again.

const code = ts.transpileModule(readFileSync(new URL("../app/cause-v2-actions.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const hash = "e".repeat(64);
const intentId = "00000000-0000-4000-8000-0000000000aa";
const review = { id: intentId, action: "cause_v2_donate", ownerId: "owner-1", walletAddress: "GDONOR", transactionXdr: "reviewed-xdr", payload: {} };
const receipt = { campaignId: "8", title: "Storybooks", action: "donate", amountUsd: "10.00", asset: "USDC", grossStroops: "100000000",
  vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "2000000", netStroops: "96000000",
  transactionHash: hash, transactionLink: `https://stellar.expert/explorer/testnet/tx/${hash}` };

type Setup = { consumed?: typeof review | null; rows?: Array<Record<string, unknown>> | "unavailable" };
function load({ consumed = review, rows = [] }: Setup) {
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
      readConsumedConfirmationIntent: async (id: unknown, action: unknown) => { assert.equal(id, intentId); assert.equal(action, "cause_v2_donate"); return consumed; },
    },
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
