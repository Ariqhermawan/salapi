import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import * as disaster from "../lib/disaster.ts";
import * as money from "../lib/money.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import * as vaultUsdc from "../lib/vault-usdc.ts";
import { DISASTER_VAULT_COPY, disasterVaultCopy } from "../lib/i18n/disaster-vault.ts";
import { pinnedRegistry, pinnedUsdcIds, IDS, source, strict, transpiled, type Registry } from "./usdc-registry-fixture.mts";

// DESIGN.md §2 PR-10: the USDC Disaster Vault becomes current for the viewers the rollout picks, and CB76 becomes the
// archive. Every test runs the real registry with the ids PR-06 pinned. The hard rule: with SALAPI_USDC_ROLLOUT unset,
// /vault and contribute are CB76 in XLM exactly as before, and only preview owners get the USDC vault.

const ownerId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const key = (byte: number) => sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, byte)).publicKey();
const guardians = [4, 5, 6].map(key);
const [partnerOk, partnerNoLine, partnerFrozen, partnerMissing, partnerOk2] = [21, 22, 23, 24, 25].map(key);
const usdcIds = pinnedUsdcIds();
const OWNERS = { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: ownerId };

type Line = { trustline: boolean; authorized: boolean; availableUnits: string };
type Options = {
  env?: Record<string, string | undefined>;
  userId?: string | null;
  harnessPhase?: "default" | null;
  signer?: string;
  usdc?: Line | null;
  freshUsdc?: Line | null;
  xlmAvailable?: string;
  feeStroops?: string;
  prepareError?: string;
  submitError?: string;
  /** Horizon accounts by wallet: a state, `null` (404) or "throw". */
  accounts?: Record<string, "ok" | "none" | "frozen" | null | "throw">;
  proposal?: unknown;
  assignment?: unknown;
  assignmentError?: string;
  receipts?: Map<string, unknown>;
};

const sc = { u64: (value: bigint) => sdk.nativeToScVal(value, { type: "u64" }), u32: (value: number) => sdk.nativeToScVal(value, { type: "u32" }),
  i128: (value: bigint) => sdk.nativeToScVal(value, { type: "i128" }), addr: (value: string) => new sdk.Address(value).toScVal(),
  str: (value: string) => sdk.nativeToScVal(value, { type: "string" }), sym: (value: string) => sdk.nativeToScVal(value, { type: "symbol" }) };

function run(path: string, modules: Record<string, unknown>, env: Record<string, string | undefined>, stellarSdk: unknown = sdk) {
  const exports = {} as Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>>;
  runInNewContext(transpiled(path), { exports, Buffer, Error, URLSearchParams, process: { env }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@stellar/stellar-sdk") return stellarSdk;
    if (!(name in modules)) throw new Error(`Unexpected import ${name} in ${path}`);
    return modules[name];
  } });
  return exports;
}

function horizonAccount(wallet: string, state: "ok" | "none" | "frozen") {
  const balances: Record<string, unknown>[] = [{ asset_type: "native", balance: "100.0000000" }];
  if (state !== "none") balances.push({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    balance: "1.0000000", limit: "922337203685.4775807", is_authorized: state === "ok" });
  return { account_id: wallet, sequence: "1", subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, balances };
}

/** The vault actions, the viewer resolver and the USDC line checks, loaded for real on the pinned registry. */
function harness(options: Options = {}) {
  const registry: Registry = pinnedRegistry({ env: options.env ?? {} });
  const signer = options.signer ?? guardians[0];
  const calls = { reads: [] as Array<[string, string]>, invokes: [] as Array<[string, string]>, prepares: [] as Array<[string, string, bigint]>,
    submits: 0, prices: 0, balances: 0, sessions: 0, horizon: [] as string[] };
  const balance = (xlm: string) => ({ nativeStroops: xlm, reserveStroops: "0", liabilitiesStroops: "0", availableStroops: xlm, checkedAt: "2026-12-05T00:00:00.000Z" });
  const stellar = strict("stellar", {
    sc, RPC_URL: "https://soroban-testnet.stellar.org", disasterId: () => null,
    stroopsToPesos: (value: bigint) => Number(value) / 1e7 * 6.5, fmtPeso: (value: number) => `₱${value}`,
    txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    async readContract(contractId: string, method: string) {
      calls.reads.push([contractId, method]);
      if (method === "version") return 4;
      if (method === "config") return { signers: guardians, cap_bps: 2000, timelock_ledgers: 20,
        token: contractId === usdcIds.usdcVault ? IDS.usdcSac : IDS.xlmSac };
      if (method === "status") return { balance: 80_307_692n, spent_24h: 0n, cap: 16_061_538n, allowance: 16_061_538n, paused: true, epoch: 0n, ledger: 1, next_id: 1n };
      if (method === "partner_assignment") {
        if (options.assignmentError) throw new Error(options.assignmentError);
        return options.assignment ?? null;
      }
      if (method === "was_released") return false;
      if (method === "proposal") { if (options.proposal instanceof Error) throw options.proposal; return options.proposal; }
      throw new Error(`Unexpected read ${method}`);
    },
    async invokeAs(_secret: string, contractId: string, method: string) { calls.invokes.push([contractId, method]); return { ok: true, hash: "b".repeat(64) }; },
    async prepareContractCallAs(_source: string, contractId: string, method: string, args: sdk.xdr.ScVal[]) {
      calls.prepares.push([contractId, method, sdk.scValToNative(args[1]) as bigint]);
      if (options.prepareError) throw new Error(options.prepareError);
      return { transactionXdr: "prepared-xdr", feeStroops: options.feeStroops ?? "120000" };
    },
    async submitPreparedContractCallAs() {
      calls.submits += 1;
      return options.submitError ? { ok: false, error: options.submitError } : { ok: true, hash: "a".repeat(64) };
    },
  });
  const accountSpending = {
    async readAccountBalances() {
      calls.balances += 1;
      const usdc = calls.balances > 1 && options.freshUsdc !== undefined ? options.freshUsdc : options.usdc;
      return { ok: true, ownerId: options.userId ?? ownerId, balance: balance(options.xlmAvailable ?? "100000000"), ...(usdc ? { usdc } : {}) };
    },
  } as Record<string, unknown>;
  accountSpending.readAccountSpending = accountSpending.readAccountBalances;
  const userWallet = {
    async currentUserId() { calls.sessions += 1; return options.userId === undefined ? ownerId : options.userId; },
    async currentWalletPublicKey() { return signer; },
    async getAuthenticatedSigner() { return { demo: false, publicKey: signer, secret: "fixture" }; },
  };
  const shared = { "@/lib/server/stellar": stellar, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/vault-key": registry.vaultKey, "@/lib/server/vaultDeployments": registry.vaults, "@/lib/server/usdcRollout": registry.rollout };
  const pool = run("../lib/server/disasterV4Pool.ts", shared, registry.env);
  const viewer = run("../lib/server/vaultViewer.ts", { ...shared, "@/lib/server/disasterV4Pool": pool, "@/lib/server/userWallet": userWallet,
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => options.harnessPhase ?? null } }, registry.env);
  const lines = run("../lib/server/vaultUsdcLines.ts", { "@/lib/vault-usdc": vaultUsdc, "@/lib/server/vaultDeployments": registry.vaults,
    "@/lib/server/usdcWallet": {
      async readTestnetAccount(wallet: string) {
        calls.horizon.push(wallet);
        const state = options.accounts?.[wallet];
        if (state === "throw") throw new Error("Stellar Testnet account lookup failed");
        if (state === null) return null;
        return horizonAccount(wallet, state ?? "ok");
      },
      testnetUsdcBalance(account: { balances: Array<Record<string, unknown>> }) {
        const line = account.balances.find(entry => entry.asset_code === "USDC");
        return line ? { trustline: true, authorized: line.is_authorized === true } : { trustline: false, authorized: false };
      },
    } }, registry.env);
  const patchedSdk = { ...sdk, rpc: { ...sdk.rpc, Server: class { async getTransaction(hash: string) { return options.receipts?.get(hash) ?? { status: "NOT_FOUND" }; } } } };
  const api = run("../app/disaster-v4-actions.ts", { ...shared, "@/lib/server/disasterV4Pool": pool, "@/lib/server/userWallet": userWallet,
    "@/lib/disaster": disaster, "@/lib/money": money, "@/lib/server/disasterV4Activity": strict("activity", {}),
    "@/lib/server/marketPrices": { async getMarketPrices(input: { forceRefresh?: boolean }) {
      calls.prices += 1;
      assert.equal(input?.forceRefresh, true, "the XLM vault reads a fresh quote");
      return { status: "fresh", assets: { xlm: { prices: { usd: 0.25 } } } };
    } },
    "@/lib/server/accountSpending": accountSpending, "@/lib/spend-check": spendCheck,
    "@/lib/server/causeCampaignV2": strict("causeCampaignV2", {}), "@/lib/server/causeDeployments": registry.causes,
    "@/lib/server/vaultViewer": viewer, "@/lib/server/vaultUsdcLines": lines,
    "@/lib/vault-usdc": vaultUsdc, "@/lib/usdc-money": usdcMoney, "@/lib/usdc-spend-check": usdcSpend }, registry.env, patchedSdk);
  return { api, viewer, pool, lines, calls, registry };
}

const line = (availableUnits = "100000000", trustline = true, authorized = true): Line => ({ trustline, authorized, availableUnits });
/** Objects built inside the isolated module context have that context's prototypes: compare their plain data. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("registry: the current vault is CB76 for everyone while off, the USDC vault only for preview owners (and everyone in default)", () => {
  for (const env of [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "nonsense" }, { SALAPI_USDC_ROLLOUT: "preview", VERCEL_ENV: "production" }]) {
    const { vaults } = pinnedRegistry({ env });
    for (const user of [ownerId, otherId, null]) assert.equal(vaults.currentVaultKey(user), "legacy-v4", JSON.stringify(env));
    assert.equal(vaults.publicVaultKey(), "legacy-v4");
  }
  const preview = pinnedRegistry({ env: OWNERS }).vaults;
  assert.equal(preview.currentVaultKey(ownerId), "usdc-v4");
  assert.equal(preview.currentVaultKey(otherId), "legacy-v4");
  assert.equal(preview.currentVaultKey(null), "legacy-v4");
  assert.equal(preview.publicVaultKey(), "legacy-v4", "[C8] a preview owner's Home tile still shows CB76");
  const flipped = pinnedRegistry({ env: { SALAPI_USDC_ROLLOUT: "default" } }).vaults;
  assert.equal(flipped.currentVaultKey(null), "usdc-v4");
  assert.equal(flipped.publicVaultKey(), "usdc-v4");
  // The dev/CI harness phase reaches the same rule [C21].
  assert.equal(pinnedRegistry().vaults.currentVaultKey(null, "default"), "usdc-v4");
  // The client-safe facts the screens format from match the registry.
  for (const entry of pinnedRegistry().vaults.pinnedVaultDeployments()) {
    assert.deepEqual(plain(pinnedRegistry().vaultKey.VAULT_FACTS[entry.key]), { asset: entry.asset, causeKey: entry.causeKey }, entry.key);
  }
  const { vaultPartnerPath } = pinnedRegistry().vaultKey;
  assert.equal(vaultPartnerPath("legacy-v4", false), "/vault?partner=", "CB76 keeps today's acceptance link while it is current");
  assert.equal(vaultPartnerPath("legacy-v4", true), "/vault/legacy-v4?partner=");
  assert.equal(vaultPartnerPath("usdc-v4", false), "/vault?vault=usdc-v4&partner=");
});

test("the viewer's vault reads the session only in preview; [C30] the explicit key opens a vault only to its guardians", async () => {
  const off = harness();
  assert.equal(await off.viewer.viewerVaultKey(), "legacy-v4");
  assert.equal(off.calls.sessions, 0, "while off no session is read for the vault");
  const owner = harness({ env: OWNERS, userId: ownerId });
  assert.equal(await owner.viewer.viewerVaultKey(), "usdc-v4");
  assert.equal(owner.calls.sessions, 1);
  assert.equal(await harness({ env: OWNERS, userId: otherId }).viewer.viewerVaultKey(), "legacy-v4");
  assert.equal(await harness({ env: OWNERS, userId: null }).viewer.viewerVaultKey(), "legacy-v4");
  const flipped = harness({ env: { SALAPI_USDC_ROLLOUT: "default" } });
  assert.equal(await flipped.viewer.viewerVaultKey(), "usdc-v4");
  assert.equal(flipped.calls.sessions, 0);
  const cookie = harness({ harnessPhase: "default" });
  assert.equal(await cookie.viewer.viewerRolloutPhase(), "default");
  assert.equal(await cookie.viewer.viewerVaultKey(), "usdc-v4");
  // Guardians of the USDC vault (the three CB76 signers) open it in every phase; nobody else does.
  assert.equal(await harness({ signer: guardians[1] }).viewer.viewerGuardsVault("usdc-v4"), true);
  assert.equal(await harness({ signer: partnerOk }).viewer.viewerGuardsVault("usdc-v4"), false);
  assert.equal(await harness().viewer.viewerGuardsVault("bogus"), false);
  assert.equal(await harness().viewer.viewerGuardsVault(usdcIds.usdcVault), false, "a contract id is not a vault key");
});

test("HARD RULE: with the rollout off, contribute is CB76 in XLM exactly as before, and the USDC vault is refused before any read", async () => {
  const { api, calls } = harness({ usdc: line(), xlmAvailable: "1000000000" });
  const result = await api.disasterV4Contribute({ amountUsd: "5", vaultKey: "legacy-v4" });
  // $5 at $0.25 per XLM = 20 XLM, from a fresh quote, checked against the XLM balance.
  assert.deepEqual(plain(result), { ok: true, hash: "a".repeat(64), link: `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`,
    amountStroops: "200000000", amountUsd: "5" });
  assert.equal(calls.prices, 1);
  assert.deepEqual(calls.prepares, [[IDS.legacyVault, "contribute", 200_000_000n]]);
  assert.equal(calls.sessions, 0);
  const state = await api.disasterV4State("legacy-v4");
  assert.equal(state.asset, "XLM");
  assert.equal(typeof state.pesos, "number", "the XLM vault keeps its peso figure");
  assert.equal(typeof state.pesoLabel, "string");

  const usdc = harness({ usdc: line() });
  assert.deepEqual(plain(await usdc.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" })), { ok: false, error: vaultUsdc.VAULT_CHANGED });
  assert.deepEqual([usdc.calls.reads, usdc.calls.prepares, usdc.calls.prices, usdc.calls.balances], [[], [], 0, 0], "nothing read, nothing prepared");
});

test("[C9] contribute refuses a vault key that is not the viewer's current vault, in either direction, before any read", async () => {
  const owner = harness({ env: OWNERS, userId: ownerId, usdc: line() });
  assert.equal((await owner.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "legacy-v4" })).error, vaultUsdc.VAULT_CHANGED);
  const other = harness({ env: OWNERS, userId: otherId, usdc: line() });
  assert.equal((await other.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" })).error, vaultUsdc.VAULT_CHANGED);
  for (const h of [owner, other]) assert.deepEqual([h.calls.reads, h.calls.prepares, h.calls.balances], [[], [], 0]);
  // A missing key is still the [C3] refusal, never "current".
  assert.match(String((await owner.api.disasterV4Contribute({ amountUsd: "5" })).error), /Choose which Disaster Vault to use/);
});

test("a preview owner contributes exact USDC units with no quote, and the USDC pool carries no peso figure", async () => {
  const { api, calls } = harness({ env: OWNERS, userId: ownerId, usdc: line("100000000") });
  const result = await api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" });
  assert.deepEqual(plain(result), { ok: true, asset: "USDC", hash: "a".repeat(64), link: `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`,
    amountUnits: "50000000", amountUsd: "5" });
  assert.equal(calls.prices, 0, "no CoinGecko quote for a USDC amount");
  assert.deepEqual(calls.prepares, [[usdcIds.usdcVault, "contribute", 50_000_000n]]);
  assert.equal(calls.submits, 1);
  const cents = harness({ env: OWNERS, userId: ownerId, usdc: line("1000000000") });
  assert.equal((await cents.api.disasterV4Contribute({ amountUsd: "12.34", vaultKey: "usdc-v4" })).amountUnits, "123400000");
  const state = await api.disasterV4State("usdc-v4");
  assert.equal(state.asset, "USDC");
  assert.equal(state.contractId, usdcIds.usdcVault);
  assert.equal("pesos" in state || "pesoLabel" in state, false, "peso fields are dropped for USDC");
  // The largest contribution is MAX_CONTRIBUTION_CENTS × 100,000 units, exactly; a cent more is refused.
  const max = harness({ env: OWNERS, userId: ownerId, usdc: line("9000000000000000") });
  assert.equal((await max.api.disasterV4Contribute({ amountUsd: "100000000", vaultKey: "usdc-v4" })).amountUnits, vaultUsdc.MAX_USDC_CONTRIBUTION_UNITS.toString());
  assert.equal(vaultUsdc.MAX_USDC_CONTRIBUTION_UNITS, 1_000_000_000_000_000n);
  assert.equal((await max.api.disasterV4Contribute({ amountUsd: "100000000.01", vaultKey: "usdc-v4" })).error, "Enter $1 or more.");
  assert.equal((await max.api.disasterV4Contribute({ amountUsd: "0.99", vaultKey: "usdc-v4" })).error, "Enter $1 or more.");
});

test("the USDC contribution applies the two-balance rule: the line and the amount on USDC, the exact fee on XLM", async () => {
  const contribute = async (options: Options, amountUsd = "5") => {
    const h = harness({ env: OWNERS, userId: ownerId, ...options });
    return { result: await h.api.disasterV4Contribute({ amountUsd, vaultKey: "usdc-v4" }), calls: h.calls };
  };
  for (const [usdc, reason] of [[line("0", false, false), "no_trustline"], [line("0", true, false), "unauthorized"], [line("100000000"), "balance"]] as const) {
    const { result, calls } = await contribute({ usdc }, "20");
    assert.equal(result.code, "usdc_shortfall", reason);
    assert.equal(result.reason, reason);
    assert.deepEqual(calls.prepares, [], `${reason}: nothing is prepared`);
  }
  const fee = await contribute({ usdc: line(), xlmAvailable: "100000", feeStroops: "120000" });
  assert.equal(fee.result.reason, "fee", "the prepared fee is more than the XLM available");
  assert.match(String(fee.result.error), /Add XLM to continue\./);
  assert.equal(fee.calls.submits, 0, "nothing is signed");
  const unreadable = await contribute({ usdc: null });
  assert.equal(unreadable.result.code, "usdc_balance_unavailable");
  assert.deepEqual(unreadable.calls.prepares, []);
});

test("[R5] a USDC contribution's failure never reaches the guardian copy: SAC codes nested in the vault are not decoded", async () => {
  const guardianCopy = new Set(Object.values(disaster.DISASTER_ERRORS));
  for (const code of ["#10", "#11", "#13"]) {
    const prepared = harness({ env: OWNERS, userId: ownerId, usdc: line(), prepareError: `HostError: Error(Contract, ${code})` });
    const result = await prepared.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" });
    assert.equal(result.error, spendCheck.BALANCE_MESSAGES.rejected, `simulation ${code}`);
    assert.equal(guardianCopy.has(String(result.error)), false);
    const submitted = harness({ env: OWNERS, userId: ownerId, usdc: line(), submitError: `Error(Contract, ${code})` });
    const failed = await submitted.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" });
    assert.equal(guardianCopy.has(String(failed.error)), false, `submission ${code}`);
  }
  // Both lines are read again: a trustline removed in between is the answer, in the design's words.
  const removed = harness({ env: OWNERS, userId: ownerId, usdc: line(), freshUsdc: line("0", false, false), prepareError: "Error(Contract, #13)" });
  const answer = await removed.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" });
  assert.deepEqual([answer.code, answer.reason], ["usdc_shortfall", "no_trustline"]);
  // Transaction-level codes name the asset that was short, never the XLM one-balance answer.
  const feeShort = harness({ env: OWNERS, userId: ownerId, usdc: line(), submitError: "tx_insufficient_balance" });
  const refused = await feeShort.api.disasterV4Contribute({ amountUsd: "5", vaultKey: "usdc-v4" });
  assert.deepEqual([refused.code, refused.reason], ["usdc_balance_refused", "fee"]);
  assert.equal(vaultUsdc.vaultUsdcFailure("op_underfunded", { amountUnits: 1n, feeStroops: 0n, usdc: null, xlm: null }).error, spendCheck.BALANCE_MESSAGES.usdcBalance);
  assert.equal(vaultUsdc.vaultUsdcFailure("A sentence for people.", { amountUnits: 1n, feeStroops: 0n, usdc: null, xlm: null }).error, "A sentence for people.");
  // The XLM vault's contribute is untouched (the hard rule): it still reads its failures as before.
  assert.match(source("../app/disaster-v4-actions.ts"), /return \{ ok: false as const, error: \/Error\\\(Contract,\/\.test\(message\) \? disasterError\(message\) : stellarFailure\(message\)\.error \};/);
});

test("[C19] guardian proposals and execute pre-check both partner lines on the USDC vault; the XLM vault reads none", async () => {
  const accounts = { [partnerNoLine]: "none", [partnerFrozen]: "frozen", [partnerMissing]: null } as const;
  const assign = async (first: string, second: string, vaultKey: string, extra: Options = {}) => {
    const h = harness({ accounts, ...extra });
    return { result: await h.api.disasterV4ProposeAssignment("storm-2026", first, second, vaultKey), calls: h.calls };
  };
  const missingLine = await assign(partnerOk, partnerNoLine, "usdc-v4");
  assert.deepEqual([missingLine.result.code, missingLine.result.reason, missingLine.result.wallet], ["usdc_partner_line", "no_trustline", partnerNoLine]);
  assert.match(String(missingLine.result.error), /^This partner wallet can't receive USDC yet: /);
  assert.deepEqual(missingLine.calls.invokes, [], "nothing is signed");
  assert.equal((await assign(partnerOk, partnerFrozen, "usdc-v4")).result.reason, "unauthorized");
  assert.equal((await assign(partnerMissing, partnerOk, "usdc-v4")).result.reason, "no_trustline", "[C26] an account that never existed");
  const unreadable = await assign(partnerOk, partnerOk2, "usdc-v4", { accounts: { [partnerOk2]: "throw" } });
  assert.equal(unreadable.result.error, vaultUsdc.VAULT_USDC_LINE_MESSAGES.partnerUnavailable);
  const fine = await assign(partnerOk, partnerOk2, "usdc-v4");
  assert.deepEqual(fine.calls.invokes, [[usdcIds.usdcVault, "propose"]]);
  // CB76 pays native XLM: no Horizon read, exactly as before.
  const legacy = await assign(partnerOk, partnerNoLine, "legacy-v4");
  assert.deepEqual(legacy.calls.invokes, [[IDS.legacyVault, "propose"]]);
  assert.deepEqual(legacy.calls.horizon, []);

  const release = harness({ accounts, assignment: { first: partnerOk, second: partnerNoLine, first_accepted: true, second_accepted: true } });
  assert.equal((await release.api.disasterV4ProposeRelease("storm-2026", "usdc-v4")).reason, "no_trustline");
  assert.deepEqual(release.calls.invokes, []);
  const unassigned = harness({ assignmentError: "HostError: Error(Contract, #19)" });
  await unassigned.api.disasterV4ProposeRelease("storm-2026", "usdc-v4");
  assert.deepEqual(unassigned.calls.invokes, [[usdcIds.usdcVault, "propose_release"]], "no assignment: the contract answers #19 itself");

  const releaseAction = ["Release", "storm-2026", partnerOk, 5n, partnerNoLine, 5n];
  const execute = harness({ accounts, proposal: { action: releaseAction } });
  assert.equal((await execute.api.disasterV4Execute("3", "usdc-v4")).reason, "no_trustline");
  assert.deepEqual(execute.calls.invokes, []);
  const readFails = harness({ proposal: new Error("rpc down") });
  assert.equal((await readFails.api.disasterV4Execute("3", "usdc-v4")).error, vaultUsdc.VAULT_USDC_LINE_MESSAGES.partnerUnavailable);
  assert.deepEqual(readFails.calls.invokes, []);
  const control = harness({ accounts, proposal: { action: ["Unpause"] } });
  await control.api.disasterV4Execute("1", "usdc-v4");
  assert.deepEqual(control.calls.invokes, [[usdcIds.usdcVault, "execute"]], "a control proposal pays nobody");
  const paid = harness({ proposal: { action: ["Release", "storm-2026", partnerOk, 5n, partnerOk2, 5n] } });
  await paid.api.disasterV4Execute("3", "usdc-v4");
  assert.deepEqual(paid.calls.invokes, [[usdcIds.usdcVault, "execute"]]);
  assert.equal((await harness().api.disasterV4Execute("x", "usdc-v4")).error, "Invalid proposal ID");

  // The accepting partner's own line, and the assignment read that tells the acceptance screen to offer Enable USDC.
  const accept = harness({ signer: partnerNoLine, accounts });
  assert.equal((await accept.api.disasterV4AcceptPartner("storm-2026", "usdc-v4")).error, vaultUsdc.VAULT_USDC_LINE_MESSAGES.self);
  assert.deepEqual(accept.calls.invokes, []);
  const acceptLegacy = harness({ signer: partnerNoLine, accounts });
  await acceptLegacy.api.disasterV4AcceptPartner("storm-2026", "legacy-v4");
  assert.deepEqual([acceptLegacy.calls.invokes, acceptLegacy.calls.horizon], [[[IDS.legacyVault, "accept_partner"]], []]);
  const assignment = { first: partnerOk, second: partnerNoLine, first_accepted: false, second_accepted: false };
  const read = harness({ signer: partnerNoLine, accounts, assignment });
  assert.equal((await read.api.disasterV4PartnerAssignment("storm-2026", "usdc-v4")).viewerLine, "no_trustline");
  assert.equal("viewerLine" in await harness({ signer: partnerNoLine, accounts, assignment }).api.disasterV4PartnerAssignment("storm-2026", "legacy-v4"), false);
  assert.equal("viewerLine" in await harness({ signer: guardians[0], accounts, assignment }).api.disasterV4PartnerAssignment("storm-2026", "usdc-v4"), false,
    "only an assigned partner's own line is read");
});

test("[C3] CB76's guardians still approve and execute while the USDC vault is current, with no USDC line check", async () => {
  const flipped = { SALAPI_USDC_ROLLOUT: "default" };
  const approve = harness({ env: flipped });
  assert.equal((await approve.api.disasterV4Approve("1", "legacy-v4")).ok, true);
  const execute = harness({ env: flipped, accounts: { [partnerNoLine]: "none" }, proposal: { action: ["Release", "storm-2026", partnerOk, 5n, partnerNoLine, 5n] } });
  assert.equal((await execute.api.disasterV4Execute("2", "legacy-v4")).ok, true);
  assert.deepEqual([...approve.calls.invokes, ...execute.calls.invokes], [[IDS.legacyVault, "approve"], [IDS.legacyVault, "execute"]]);
  assert.deepEqual(execute.calls.horizon, []);
});

test("[C3] an XLM receipt link still resolves after the flip, and a USDC receipt shows the USDC vault", async () => {
  const contributor = key(31);
  const envelope = (contractId: string, method = "contribute") => {
    const tx = new sdk.TransactionBuilder(new sdk.Account(contributor, "1"), { fee: "100", networkPassphrase: sdk.Networks.TESTNET })
      .addOperation(sdk.Operation.invokeContractFunction({ contract: contractId, function: method, args: [sc.addr(contributor), sc.i128(50_000_000n)] }))
      .setTimeout(0).build();
    // The hash the action recomputes from the decoded envelope (as the RPC's txHash names it).
    const hash = Buffer.from(sdk.TransactionBuilder.fromXDR(tx.toEnvelope().toXDR("base64"), sdk.Networks.TESTNET).hash()).toString("hex");
    return [hash, { status: "SUCCESS", txHash: hash, envelopeXdr: tx.toEnvelope(), ledger: 9, createdAt: 1_800_000_000 }] as const;
  };
  const [xlmHash, xlmTx] = envelope(IDS.legacyVault);
  const [usdcHash, usdcTx] = envelope(usdcIds.usdcVault);
  const [otherHash, otherTx] = envelope(sdk.StrKey.encodeContract(Buffer.alloc(32, 99)));
  const receipts = new Map<string, unknown>([[xlmHash, xlmTx], [usdcHash, usdcTx], [otherHash, otherTx]]);
  const { api } = harness({ env: { SALAPI_USDC_ROLLOUT: "default" }, signer: contributor, receipts });
  const xlm = await api.disasterV4ContributionReceipt(xlmHash, vaultUsdcAny());
  assert.deepEqual([xlm.ok, xlm.vaultKey, xlm.asset, xlm.amountStroops], [true, "legacy-v4", "XLM", "50000000"]);
  const usdc = await api.disasterV4ContributionReceipt(usdcHash, vaultUsdcAny());
  assert.deepEqual([usdc.ok, usdc.vaultKey, usdc.asset], [true, "usdc-v4", "USDC"]);
  assert.equal((await api.disasterV4ContributionReceipt(otherHash, vaultUsdcAny())).code, "not-found", "an unpinned contract is no receipt");
  assert.equal((await api.disasterV4ContributionReceipt(xlmHash, "usdc-v4")).code, "not-found", "a named vault matches only itself");
  assert.equal((await api.disasterV4ContributionReceipt(xlmHash, "legacy-v4")).vaultKey, "legacy-v4");
  assert.equal((await api.disasterV4ContributionReceipt(xlmHash)).code, "unavailable", "a missing key is still refused [C3]");
});
function vaultUsdcAny() { return pinnedRegistry().vaultKey.ANY_PINNED_VAULT; }

test("[C3] NGO payouts are read from both vaults and tagged with their asset; one vault's failure hides no payout", async () => {
  const wallet = partnerOk;
  const release = (id: string, first: string, second: string) => ({ id, kind: "Release", executed: true, releaseId: `ref-${id}`, first, second,
    firstAmount: "10000000", secondAmount: "10000001" });
  const load = (byVault: Record<string, unknown>, accounts: Record<string, "ok" | "none"> = {}) => {
    const registry = pinnedRegistry();
    const horizon: string[] = [];
    const api = run("../app/ngo-actions.ts", {
      "@/app/disaster-v4-actions": { async disasterV4Proposals(_before: string, vaultKey: string) { return byVault[vaultKey]; } },
      "@/lib/server/vaultDeployments": registry.vaults,
      "@/lib/server/userWallet": { async currentWalletPublicKey() { return wallet; } },
      "@/lib/server/vaultUsdcLines": { async usdcLineState(address: string) { horizon.push(address); return accounts[address] === "none" ? "no_trustline" : "ok"; } },
    }, registry.env);
    return { api, horizon };
  };
  const both = load({
    "legacy-v4": { ok: true, proposals: [release("2", wallet, partnerOk2)] },
    "usdc-v4": { ok: true, proposals: [release("1", partnerOk2, wallet), { id: "0", kind: "AssignPartners", executed: true, first: partnerOk2, second: wallet }] },
  }, { [wallet]: "none" });
  const result = await both.api.ngoVaultPayouts(wallet);
  assert.equal(result.ok, true);
  assert.deepEqual(plain((result.payouts as Array<Record<string, string>>).map(payout => [payout.vaultKey, payout.asset, payout.amount])),
    [["legacy-v4", "XLM", "10000000"], ["usdc-v4", "USDC", "10000001"]]);
  assert.equal(result.usdcLine, "no_trustline", "a USDC partner without a line is told to enable USDC");
  assert.equal(result.viewerIsWallet, true);
  const xlmOnly = load({ "legacy-v4": { ok: true, proposals: [release("2", wallet, partnerOk2)] }, "usdc-v4": { ok: true, proposals: [] } });
  const today = await xlmOnly.api.ngoVaultPayouts(wallet);
  assert.equal(today.usdcLine, null);
  assert.deepEqual(xlmOnly.horizon, [], "no USDC assignment, no Horizon read");
  const usdcDown = load({ "legacy-v4": { ok: true, proposals: [release("2", wallet, partnerOk2)] }, "usdc-v4": { ok: false, error: "Proposals unavailable" } });
  const partial = await usdcDown.api.ngoVaultPayouts(wallet);
  assert.equal(partial.ok, false);
  assert.equal((partial.payouts as unknown[]).length, 1, "CB76's payouts stay listed");
  assert.equal((await load({}).api.ngoVaultPayouts("nope")).error, "Invalid wallet.");
});

test("[C8] Home's Disaster Vault tile reads the vault by phase only, with its asset", async () => {
  for (const [env, phase, contractId, asset] of [[{}, undefined, IDS.legacyVault, "XLM"], [OWNERS, undefined, IDS.legacyVault, "XLM"],
    [{ SALAPI_USDC_ROLLOUT: "default" }, undefined, usdcIds.usdcVault, "USDC"], [{}, "default", usdcIds.usdcVault, "USDC"]] as const) {
    const { pool, calls } = harness({ env });
    const result = await pool.readDisasterV4PublicBalance(phase);
    assert.deepEqual(plain(result), { ok: true, balance: "80307692", asset }, JSON.stringify(env));
    assert.ok(calls.reads.every(([id]) => id === contractId));
  }
  const route = source("../app/api/public/disaster-vault/route.ts");
  assert.match(route, /readDisasterV4PublicBalance\(harness \?\? undefined\)/);
  assert.match(route, /headers: result\.ok && !harness \? edge : headers/, "a harness answer is never kept at the edge");
  const pool = source("../lib/server/disasterV4Pool.ts");
  assert.match(pool, /vaultDeployment\(publicVaultKey\(phase\)\)/);
  assert.doesNotMatch(pool, /vaultViewer|currentVaultKey/);
});

test("the vault pages: the viewer's vault, the guardian/partner key [C30], the archive, any-vault receipts and the deferred label", () => {
  const vault = source("../app/vault/page.tsx");
  assert.match(vault, /export const dynamic = "force-dynamic";/);
  assert.match(vault, /const current = await viewerVaultKey\(phase\);/);
  assert.match(vault, /query\.vault === "usdc-v4" && current !== "usdc-v4" && \(partner \|\| await viewerGuardsVault\("usdc-v4"\)\) \? "usdc-v4" : current/);
  assert.match(vault, /contribute=\{vaultKey === current\} plainCauseLabel=\{phase !== "off" \|\| vaultKey === "usdc-v4"\}/);
  assert.match(source("../app/vault/contribute/page.tsx"), /const vaultKey = await viewerVaultKey\(\);\n[\s\S]*<TransparencyScreen vaultKey=\{vaultKey\} initialPhase="amount"/);
  const legacy = source("../app/vault/legacy-v4/page.tsx");
  assert.match(legacy, /if \(await viewerVaultKey\(phase\) === "legacy-v4"\) \{[\s\S]*redirect\(`\/vault/);
  assert.match(legacy, /<TransparencyScreen vaultKey="legacy-v4" archive contribute=\{false\}/);
  assert.match(source("../app/vault/success/[id]/page.tsx"), /disasterV4ContributionReceipt\(id, ANY_PINNED_VAULT\)/);
  // #209 → PR-10: "Cause #N" only under the rollout; "Cause v2 #N" stays the off-path literal.
  const controls = source("../components/DisasterControls.tsx");
  assert.match(controls, /causeFee \? \(plainCauseLabel \? t\("Cause #\{id\}", \{ id: event\.causeId as string \}\) : `Cause v2 #\$\{event\.causeId\}`\)/);
  assert.match(controls, /plainCauseLabel = false,/);
  assert.match(controls, /const causeLink = causeFee \? `\/cause\/\$\{causeKey\}-\$\{event\.causeId\}` : null;/);
  const screen = source("../components/screens/TransparencyScreen.tsx");
  assert.match(screen, /contribute: contributeOffered = true, plainCauseLabel = false/);
  // The USDC contribute has no quote gate, no XLM estimate, and its fee line is XLM.
  assert.match(screen, /\{!usdc && !short && quote\.status === "unavailable" \?/);
  assert.match(screen, /\{!usdc && amountStroops !== null \?/);
  assert.match(screen, /try \{ return usdcSpendCheck\(\{ amountUnits, usdc: usdcLine, xlm: spendable, feeStroops: usdcFee \}\); \} catch \{ return null; \}/);
  assert.match(source("../lib/featured-disaster.ts"), /fetch\(`\/api\/public\/cause-campaign-\$\{causeKey\}\/featured-disaster`/);
});

test("every new Disaster Vault line ships in tl, id and vi", () => {
  const keys = [vaultUsdc.VAULT_CHANGED, ...Object.values(vaultUsdc.VAULT_USDC_LINE_MESSAGES),
    "Network fee up to {fee} XLM, paid from your XLM balance.", "Enable USDC", "Earlier Disaster Vault", "Earlier Disaster Vault · Testnet XLM",
    "Its pool, proposals, partner payouts and history stay on the Testnet XLM contract. Nothing moves to the USDC vault.",
    "Review the earlier XLM vault, its proposals and guardian controls", "Separate pool · Testnet XLM · archived",
    "This vault ran on Testnet XLM. New contributions go to the current Disaster Vault; its guardians can still settle proposals and pay partners here.",
    "Testnet USDC sent to the assigned partner wallets", "Direct deposits and cause fees", "Testnet USDC",
    "Proposal #{id}: release {amount} for {reference} to {first} and {second}.", "Partner {n} · {wallet} · {amount}", "Cause #{id}",
    "Cause donations include a 1% Vault fee in the entered total; it stays refundable in Cause escrow until an approved stage is released.",
    "Amounts are Testnet USDC, shown in dollars (1 USDC = $1). Testnet USDC has no cash value.",
    "Latest pool estimate at ledger {ledger}: total {total} (20%). The contract fixes the final amount when you submit the proposal.",
    "Any odd unit (0.0000001 USDC) goes to the second wallet.", "Also {amount} from the earlier XLM vault",
    "Enable USDC for this wallet so Disaster Vault payouts can reach it.", "This partner wallet can't receive USDC payouts from the Disaster Vault yet."];
  for (const phrase of keys) {
    const row = (DISASTER_VAULT_COPY as Record<string, readonly string[]>)[phrase];
    assert.ok(row, phrase);
    assert.equal(row.length, 3);
    for (const [index, text] of row.entries()) {
      assert.ok(text.trim(), `${phrase} [${index}]`);
      for (const variable of phrase.match(/\{\w+\}/g) ?? []) assert.ok(text.includes(variable), `${phrase} [${index}] keeps ${variable}`);
    }
  }
  // A typed refusal reads in the viewer's language, with the wallet filled in.
  const refusal = vaultUsdc.vaultUsdcLineRefusal("partner", "no_trustline", partnerNoLine);
  assert.equal(vaultUsdc.vaultUsdcLineText(disasterVaultCopy("id"), refusal), `Wallet mitra ini belum bisa menerima USDC: ${partnerNoLine.slice(0, 6)}…${partnerNoLine.slice(-4)}.`);
  assert.equal(vaultUsdc.isVaultUsdcLineRefusal(refusal), true);
  assert.equal(vaultUsdc.isVaultUsdcLineRefusal({ ok: false, error: "x" }), false);
});
