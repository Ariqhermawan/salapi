import test from "node:test";
import assert from "node:assert/strict";
import { nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { causeV1Struct, parseCauseV1Campaign } from "../lib/cause-campaign-v1.ts";
import { causeV1DonationSplit } from "../lib/cause-v1-money.ts";

const organizer = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const beneficiary = "GDJSOTO3INBXRTFFWGL463DCSB4T2AJBKWXO4CFTO7KQUGHSN6XZIDBO";
const token = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

function campaign(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    config: {
      creator: organizer,
      beneficiary,
      token,
      organizer_fee_bps: 500,
      funding_deadline: 1_900_000_000n,
      recurring: false,
    },
    title: "Community reading room",
    category: "Community",
    summary: "Books, shelves, and lights for children learning after school.",
    metadata_uri: "https://salapi.app/api/public/cause-metadata/00000000-0000-4000-8000-000000000001",
    metadata_hash: Uint8Array.from({ length: 32 }, (_, index) => index + 1),
    photo_count: 3,
    created_at: 1_800_000_000n,
    state: ["Funding"],
    total: 0n,
    net_total: 0n,
    donor_count: 0,
    goal: 100_000_000n,
    escrow: 0n,
    stages: [{
      amount: 100_000_000n,
      due_date: 0n,
      title: "One-time goal",
      funded: 0n,
      gross_funded: 0n,
      vault_fee: 0n,
      salapi_fee: 0n,
      organizer_fee: 0n,
      proof_hash: null,
      proof_uri: "",
      review_deadline: 0n,
      ratings_count: 0,
      ratings_sum: 0,
      approved: false,
      released: false,
    }],
    current_stage: 0,
    funding_closed_at: null,
    last_release_at: null,
    review_deadline: 0n,
    proof_hash: null,
    proof_uri: "",
    ratings_count: 0,
    ratings_sum: 0,
    paused: false,
    unlisted: false,
    ...overrides,
  };
}

test("Cause v1 Soroban structs encode symbol-keyed fields", () => {
  const value = causeV1Struct({ amount: nativeToScVal(12n, { type: "i128" }), title: nativeToScVal("stage", { type: "string" }) });
  assert.deepEqual(scValToNative(value), { amount: 12n, title: "stage" });
});

test("Cause v1 campaign parses into bounded string-valued public DTO", () => {
  const result = parseCauseV1Campaign(campaign());
  assert.equal(result.id, "1");
  assert.equal(result.goal, "100000000");
  assert.equal(result.state, "Funding");
  assert.equal(result.config.recurring, false);
  assert.equal(result.stages[0].dueDate, "0");
  assert.equal(typeof (result as unknown as Record<string, unknown>).total, "string");
});

test("Cause v1 parser rejects changed token, invalid stage totals, and unsafe metadata URI", () => {
  assert.throws(() => parseCauseV1Campaign(campaign({ config: { ...campaign().config as object, token: organizer } })), /token/);
  assert.throws(() => parseCauseV1Campaign(campaign({ goal: 99n })), /campaign state/);
  assert.throws(() => parseCauseV1Campaign(campaign({ metadata_uri: "javascript:alert(1)" })), /metadata URI/);
});

test("Cause v1 parser rejects impossible gross/net fee and rating ledgers", () => {
  const raw = campaign();
  const stages = raw.stages as Record<string, unknown>[];
  assert.throws(() => parseCauseV1Campaign({ ...raw, stages: [{ ...stages[0], gross_funded: 1n }] }), /stage 1/);
  assert.throws(() => parseCauseV1Campaign({ ...raw, ratings_count: 2, ratings_sum: 12 }), /campaign state/);
});

test("Cause v1 donation fees match the contract nearest-stroop split", () => {
  const split = causeV1DonationSplit(100_000_000n, 500);
  assert.deepEqual(split, { gross: 100_000_000n, vault: 1_000_000n, salapi: 1_000_000n,
    organizer: 5_000_000n, net: 93_000_000n });
  for (const fee of [0, 50, 250, 500]) {
    const result = causeV1DonationSplit(123_456_789n, fee);
    assert.equal(result.gross, result.vault + result.salapi + result.organizer + result.net);
  }
  assert.throws(() => causeV1DonationSplit(0n, 0), /supported range/);
});
