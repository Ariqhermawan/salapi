import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Contract, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import {
  CONTRACT_SELF_EXTEND_BELOW, contractTtlKeeperMode, contractTtlSteps, planContractTtl, TTL_ALERT_BELOW, TTL_EXTEND_BELOW, TTL_EXTEND_TO, type TtlEntry,
} from "../lib/contract-ttl-plan.ts";

// Contract TTL keeper policy (docs/operations/contract-ttl.md). Pure: no request leaves the process.
const LATEST = 6_000_000;
const entry = (label: string, left: number | null, required = true): TtlEntry =>
  ({ label, key: label, liveUntil: left === null ? null : left === 0 ? 0 : LATEST + left, required });
const labels = (list: TtlEntry[]) => list.map(item => item.label);

test("a healthy entry needs nothing", () => {
  assert.deepEqual(planContractTtl([entry("router code", 2_500_000)], LATEST), { restore: [], extend: [], alerts: [] });
});

test("below the extend line the keeper extends, quietly until the alert line", () => {
  const plan = planContractTtl([entry("cause code", 1_830_000), entry("vault code", 900_000), entry("campaign 2", 300_000, false)], LATEST);
  assert.deepEqual(labels(plan.extend), ["cause code", "vault code", "campaign 2"]);
  assert.deepEqual(plan.restore, []);
  assert.deepEqual(plan.alerts, ["vault code: 52 d left"]);
});

test("an archived entry is restored, then extended; only an instance or code alerts", () => {
  const plan = planContractTtl([entry("registry code", 0), entry("campaign 1", 0, false), { label: "old", key: "old", liveUntil: LATEST - 5, required: false }], LATEST);
  assert.deepEqual(labels(plan.restore), ["registry code", "campaign 1", "old"]);
  assert.deepEqual(labels(plan.extend), ["registry code", "campaign 1", "old"]);
  assert.deepEqual(plan.alerts, ["registry code: archived, a user write now pays its restore"]);
});

test("a missing instance or code alerts; a missing data entry is skipped", () => {
  const plan = planContractTtl([entry("router instance", null), entry("proposal 9", null, false)], LATEST);
  assert.deepEqual(plan, { restore: [], extend: [], alerts: ["router instance: not found"] });
});

test("the policy stays far above every tracked contract's own self-extend line and under the network maximum", () => {
  for (const contract of ["tip-router", "cause-campaign-v2", "disaster-v4", "donation-campaign", "sprint2-campaign"]) {
    const source = readFileSync(new URL(`../../contracts/${contract}/src/lib.rs`, import.meta.url), "utf8");
    const threshold = Number(/const TTL_THRESHOLD: u32 = ([\d_]+);/.exec(source)?.[1].replaceAll("_", ""));
    assert.equal(threshold, CONTRACT_SELF_EXTEND_BELOW, contract);
  }
  // Cause v5 self-extends its data entries below 150,000 ledgers, still far under the keeper's alert line.
  const v5 = readFileSync(new URL("../../contracts/cause-campaign-v5/src/lib.rs", import.meta.url), "utf8");
  const v5Threshold = Number(/const TTL_THRESHOLD: u32 = ([\d_]+);/.exec(v5)?.[1].replaceAll("_", ""));
  assert.equal(v5Threshold, 150_000);
  assert.ok(v5Threshold < TTL_ALERT_BELOW);
  const keeper = readFileSync(new URL("../lib/server/contractTtl.ts", import.meta.url), "utf8");
  assert.match(keeper, /\{ label: "Cause v5 · USDC", id: CONTRACTS\.causeCampaignV5Usdc, data: "cause" \}/);
  assert.ok(CONTRACT_SELF_EXTEND_BELOW < TTL_ALERT_BELOW && TTL_ALERT_BELOW < TTL_EXTEND_BELOW && TTL_EXTEND_BELOW < TTL_EXTEND_TO);
  assert.ok(TTL_EXTEND_TO < 3_110_400, "Testnet maxEntryTTL is 3,110,400 ledgers");
});

test("the Sprint 2 settlement pilot is watched whole, instance, code and every campaign, with no app setting", async () => {
  const evidence = readFileSync(new URL("../../docs/instawards/evidence/sprint-2-week-4-d4-index.json", import.meta.url), "utf8");
  const pilot = /"pilotContract": \{\s*"id": "(C[A-Z2-7]{55})"/.exec(evidence)?.[1];
  assert.ok(pilot, "the deployment evidence names the contract");
  // The pilot's instance as Testnet holds it: two campaigns made, so NextId is 3. No other contract answers here.
  const instance = { type: "contractData", contractData: { val: { type: "scvContractInstance", instance: {
    executable: { type: "contractExecutableWasm", wasmHash: { toBytes: () => Buffer.alloc(32, 7) } },
    storage: [{ key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("NextId")]), val: nativeToScVal(3n, { type: "u64" }) }] } } } };
  const pilotKey = new Contract(pilot).getFootprint().toXDR("base64");
  class Server {
    async getLatestLedger() { return { sequence: LATEST }; }
    async getLedgerEntries(...keys: xdr.LedgerKey[]) {
      return { entries: keys.filter(key => key.toXDR("base64") === pilotKey).map(key => ({ key, val: instance, liveUntilLedgerSeq: LATEST + 2_900_000 })) };
    }
  }
  const { runContractTtlKeeper } = appRequire({ stubs: { "@stellar/stellar-sdk": { rpc: { Server } } }, globals: { process: { env: {} } } })<
    typeof import("../lib/server/contractTtl.ts")>("@/lib/server/contractTtl");
  const watched = (await runContractTtlKeeper({ mode: "report" })).entries.filter(item => item.label.startsWith("Settlement pilot"));
  assert.deepEqual(watched.map(item => [item.label, item.required]), [["Settlement pilot · USDC instance", true], ["Settlement pilot · USDC code", true],
    ["Settlement pilot · USDC campaign 1", false], ["Settlement pilot · USDC campaign 2", false]]);
  assert.equal(watched[0].key, pilotKey);
  // "Usdc" in its name: the fee ledger reads every other pinned contract as moving XLM (XLM_CONTRACTS, lib/server/feeLedger.ts).
  const { CONTRACTS } = appRequire()<{ CONTRACTS: Record<string, string> }>("@/lib/server/stellar");
  assert.match(Object.entries(CONTRACTS).find(([, id]) => id === pilot)![0], /Usdc/);
});

test("a run serves every instance and code before any campaign entry, however many campaigns are due", () => {
  const due = [...Array.from({ length: 1_100 }, (_, n) => entry(`campaign ${n}`, 0, false)), entry("cause code", 1_500_000), entry("router code", 0)];
  const steps = contractTtlSteps(planContractTtl(due, LATEST));
  assert.equal(steps.length, 3);
  assert.deepEqual(steps.slice(0, 2).map(step => [step.restore, labels(step.entries)]), [[true, ["router code"]], [false, ["cause code", "router code"]]]);
  assert.ok(steps[2].restore && steps[2].entries.length === 50 && steps[2].entries.every(item => !item.required));
  // A quiet day still fits one transaction: instances, code and campaigns together.
  const quiet = contractTtlSteps(planContractTtl([entry("campaign 1", 300_000, false), entry("cause code", 1_500_000)], LATEST));
  assert.deepEqual(quiet.map(step => [step.restore, labels(step.entries)]), [[false, ["campaign 1", "cause code"]]]);
});

test("only Production with CONTRACT_TTL_KEEPER_MODE=extend pays rent", () => {
  assert.equal(contractTtlKeeperMode({ VERCEL_ENV: "production", CONTRACT_TTL_KEEPER_MODE: " Extend " }), "extend");
  assert.equal(contractTtlKeeperMode({ VERCEL_ENV: "production" }), "report");
  assert.equal(contractTtlKeeperMode({ VERCEL_ENV: "preview", CONTRACT_TTL_KEEPER_MODE: "extend" }), "report");
  assert.equal(contractTtlKeeperMode({ CONTRACT_TTL_KEEPER_MODE: "extend" }), "report");
});

test("extend pays from a fresh Friendbot keypair per run: no stored secret, no sponsor fallback, nothing logged", () => {
  const source = readFileSync(new URL("../lib/server/contractTtl.ts", import.meta.url), "utf8");
  assert.match(source, /async function friendbotPayer\(server: rpc\.Server\): Promise<Keypair> \{\n  const payer = Keypair\.random\(\);/);
  assert.equal(source.match(/friendbotPayer\(server\)/g)?.length, 1, "one payer per run");
  assert.doesNotMatch(source, /process\.env|SPONSOR|networkFeeSponsor|SALAPI_DEMO|fromSecret|\.secret\(\)|console\./);
  // A Friendbot failure is caught into the run's alert, which goes to Telegram; nothing retries with another account.
  assert.match(source, /failure = `The keeper could not finish: /);
});

test("the daily workflow calls the cron route, which checks the bearer and returns counts only", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/contract-ttl.yml", import.meta.url), "utf8");
  assert.match(workflow, /cron: '20 2 \* \* \*'/);
  assert.match(workflow, /https:\/\/salapi\.app\/api\/cron\/contract-ttl\b/);
  const route = new URL("../app/api/cron/contract-ttl/route.ts", import.meta.url);
  assert.ok(existsSync(route));
  const source = readFileSync(route, "utf8");
  assert.match(source, /timingSafeEqual\(actual, expected\)/);
  assert.match(source, /contractTtlKeeperMode\(process\.env\)/);
  assert.doesNotMatch(source, /Response\.json\(run\b/, "the public log must not get the entry list");
});
