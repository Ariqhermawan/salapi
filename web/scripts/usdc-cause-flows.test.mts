import test from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as sdk from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import * as causeV1Money from "../lib/cause-v1-money.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as usdcLines from "../lib/cause-usdc-lines.ts";
import { CAUSE_ORGANIZER_COPY } from "../lib/i18n/cause-organizer.ts";
import { CAUSE_V42_COPY } from "../lib/i18n/cause-v42.ts";
import { IDS, loadRegistry, source, type Registry } from "./usdc-registry-fixture.mts";
import { CAUSE_HELD, CAUSE_HOLD_UNREAD } from "../lib/cause-controls.ts";
import { causeV2ClaimHold, causeV2ReportHoldDays } from "../lib/cause-v2-manage.ts";

// DESIGN.md PR-08 (create and edit on the current deployment) and PR-09 (donate in USDC, trustline pre-checks for
// release and refund), with the critique items they reference ([C1] [C2] [C10] [C23] [C26]). Each flow runs the real
// action module with the real registry; the Stellar, Supabase and Horizon edges are stubbed, so nothing is signed or sent.

const ownerId = "11111111-1111-4111-8111-111111111111";
const otherOwner = "22222222-2222-4222-8222-222222222222";
const wallet = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
const beneficiary = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
const salapiReceiver = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const off = () => loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault } });
const preview = () => loadRegistry({ pin: { v3: IDS.v3, usdcVault: IDS.usdcVault },
  env: { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: ownerId } });

/** A copy as plain data, for deep comparisons. */
const plain = <T,>(value: T): T => structuredClone(value);

function load(path: string, stubs: Record<string, unknown>, env: Record<string, string | undefined> = {}) {
  return appRequire({ stubs, globals: { process: { env: { NEXT_PUBLIC_SITE_URL: "https://salapi.app", ...env } } } })<
    Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>> & Record<string, unknown>>(path);
}

/** A Supabase admin client whose queries resolve with `list` (awaited) or `row` (single/maybeSingle), recording each call.
 *  `hold`: what an admin did about the cause last, or a table that cannot be read. */
function supabase(options: { list?: unknown[]; row?: unknown; listError?: boolean; hold?: Hold; thenHold?: Hold } = {}, log: Array<[string, ...unknown[]]> = []) {
  let asked = 0;
  /** `thenHold`: what stands from the second time it is asked on. */
  const now = () => asked++ && options.thenHold || options.hold;
  const chain: Record<string, unknown> = new Proxy({}, {
    get(_target, key) {
      if (key === "then") return (resolve: (value: unknown) => void) => resolve(options.listError ? { data: null, error: { message: "unreachable" } } : { data: options.list ?? [], error: null });
      if (key === "single" || key === "maybeSingle") return async () => ({ data: options.row ?? { operation_id: "op-1" }, error: null });
      return (...args: unknown[]) => { log.push([String(key), ...args]); return chain; };
    },
  });
  const controls: Record<string, unknown> = new Proxy({}, { get: (_target, key) => key === "then" ? undefined : () => key !== "abortSignal" ? controls
    : Promise.resolve(now()).then(hold => hold === "unread" ? { data: null, error: { message: "unreachable" } } : { data: [{ action: hold }], error: null }) });
  return { createSupabaseAdmin: () => ({ from(table: string) { log.push(["from", table]); return options.hold && table === "cause_controls" ? controls : chain; } }) };
}
type Hold = "hold" | "release" | "unread";

function campaignFixture(overrides: Record<string, unknown> = {}) {
  const stage = { amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "0", grossFunded: "0", vaultFee: "0", salapiFee: "0",
    organizerFee: "0", proofHash: null, proofUri: "", reviewDeadline: "0", ratingsCount: 0, ratingsSum: 0, approved: false, released: false, approvedAt: null };
  return { id: "5", title: "Water for Leyte", category: "Community", summary: "Clean water for families after the storm, delivered by volunteers.",
    config: { creator: wallet, beneficiary: wallet, token: IDS.usdcSac, organizerFeeBps: 500, fundingDeadline: "4102444800", recurring: false },
    metadataUri: "https://salapi.app/api/public/cause-campaign-v3/metadata/x", metadataHash: "0".repeat(64), photoCount: 3, createdAt: "1796079291",
    state: "Funding", total: "0", netTotal: "0", donorCount: 0, goal: "1000000000", escrow: "0", stages: [stage], currentStage: 0,
    fundingClosedAt: null, lastReleaseAt: null, paused: false, unlisted: false, refundStarted: false, ...overrides };
}

const xlm = (available: string) => ({ availableStroops: available, nativeStroops: available, reserveStroops: "0", liabilitiesStroops: "0",
  checkedAt: "2026-12-04T00:00:00.000Z" });
const line = (availableUnits: string, trustline = true, authorized = true) => ({ trustline, authorized, availableUnits });

type ActionOptions = { unreadableCause?: string;
  registry?: Registry;
  campaign?: Record<string, unknown>;
  balances?: unknown[];
  intent?: Record<string, unknown> | null;
  prepare?: (contractId: string, method: string, args: unknown[]) => Promise<{ transactionXdr: string; feeStroops: string }>;
  submit?: () => Promise<Record<string, unknown>>;
  lines?: Record<string, unknown>;
  pending?: unknown[];
  unreadable?: boolean;
  hold?: Hold; thenHold?: Hold;
};

/** app/cause-v2-actions.ts with its edges stubbed: a campaign of the named deployment, scripted balances and lines. */
function causeV2Actions(options: ActionOptions = {}) {
  const registry = options.registry ?? off();
  const calls = { reads: [] as string[], prepares: [] as Array<{ contractId: string; method: string; args: unknown[] }>, intents: [] as Array<Record<string, unknown>>,
    balances: 0, prices: 0, submits: 0, prewarms: 0, kyc: 0, queries: [] as Array<[string, ...unknown[]]>, failures: [] as Array<[string, unknown]> };
  const balances = [...(options.balances ?? [])];
  const modules: Record<string, unknown> = {
    "@/lib/cause-v2-kyc-mode": { selectCauseV2PayoutKycMode: async () => { calls.kyc += 1; return "testnet_waiver"; } },
    "@/lib/supabase/admin": supabase({ list: options.pending ?? [], listError: options.unreadable, hold: options.hold, thenHold: options.thenHold }, calls.queries),
    "@/lib/server/confirmationIntent": {
      async getConfirmationWallet() { return { ownerId, address: wallet }; },
      async createConfirmationIntent(input: Record<string, unknown>) { calls.intents.push(input); return { id: "intent-1", feeStroops: input.feeStroops, expiresAt: "2026-12-05T00:00:00.000Z" }; },
      async consumeConfirmationIntent() { if (!options.intent) throw new Error("No intent."); return options.intent; },
    },
    "@/lib/server/marketPrices": { async getMarketPrices() { calls.prices += 1; return { status: "fresh", assets: { xlm: { prices: { usd: 0.25 }, updatedAt: 1 } } }; } },
    "@/lib/server/accountSpending": {
      async readAccountBalances() { calls.balances += 1; return balances.length > 1 ? balances.shift() : balances[0] ?? { ok: false }; },
      async readAccountSpending() { calls.balances += 1; return balances.length > 1 ? balances.shift() : balances[0] ?? { ok: false }; },
    },
    "@/lib/server/causeUsdcLines": { causeReleaseLineRefusal: async () => null, causeRefundLineRefusal: async () => null, causeClaimFeeLineRefusal: async () => null, ...options.lines },
    "@/lib/server/causeV2Activity": { recordCauseV2DonorDisplay: async () => undefined },
    "@/lib/server/userWallet": { async getAuthenticatedSigner() { return { demo: false, publicKey: wallet, secret: "fixture" }; },
      async getConfirmSigning() { return { publicKey: wallet, signing: "fixture" }; } },
    "@/lib/server/causeCampaignV2": {
      causeV2TestnetKycWaiverEnabled: () => true, attestCauseV2KycPass: async () => ({ ok: true }),
      async verifiedCauseDeployment(deployment: { contractId: string } | null) { if (!deployment) throw new Error("Cause v2 is not configured."); return deployment.contractId; },
      async readCauseV2Campaign(deployment: { key: string; contractId: string; tokenSac: string } | null) {
        if (!deployment) throw new Error("Cause v2 is not configured.");
        calls.reads.push(deployment.key);
        if (options.unreadableCause) throw new Error(options.unreadableCause);
        const campaign = { ...campaignFixture({ config: { ...campaignFixture().config, token: deployment.tokenSac } }), ...options.campaign };
        return { contractId: deployment.contractId, campaign, now: 1_800_000_000n };
      },
    },
    "@/lib/server/actionErrors": { noteActionFailure(action: string, error: unknown) { calls.failures.push([action, error]); } }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { readApprovedKycPassForWallet: async () => null, async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": {
      ...registry.stellar,
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, i128: (value: bigint) => value, addr: (value: string) => value,
        str: (value: string) => value, bytes: (value: Uint8Array) => value, bool: (value: boolean) => value },
      async readContract(_contract: string, method: string) {
        if (method === "contribution") return { refunded: false, gross_stages: [100_000_000n], stages: [100_000_000n] };
        return null;
      },
      async prepareContractCallAs(_source: string, contractId: string, method: string, args: unknown[]) {
        calls.prepares.push({ contractId, method, args });
        return options.prepare ? options.prepare(contractId, method, args) : { transactionXdr: "AAAA", feeStroops: "100000" };
      },
      preparedContractCallHashAs: () => "a".repeat(64),
      prewarmSubmission() { calls.prewarms += 1; },
      async submitPreparedContractCallAs() { calls.submits += 1; return options.submit ? options.submit() : { ok: true, hash: "b".repeat(64), value: null }; },
      submittedTransactionStatus: async (hash: string) => ({ ok: true, hash, value: null }),
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    },
  };
  return { api: load("../app/cause-v2-actions.ts", modules, registry.env), calls };
}

const funded = { ok: true, ownerId, balance: xlm("1000000000"), usdc: line("500000000") };

test("PR-09: a USDC gift is the typed dollars exactly, reads no quote, and is checked on its USDC line with the fee on XLM", async () => {
  for (const [typed, units] of [["10.00", "100000000"], ["12.34", "123400000"], ["1", "10000000"]] as const) {
    const { api, calls } = causeV2Actions({ balances: [funded] });
    const result = await api.causeV2PrepareDonation("v3-5", typed);
    assert.equal(result.ok, true, typed);
    assert.equal(result.asset, "USDC");
    assert.equal(result.amountStroops, units, `${typed} is ${units} USDC units, exactly`);
    assert.equal(result.routeId, "v3-5");
    assert.equal(result.contractId, IDS.v3);
    assert.equal(calls.prices, 0, "no CoinGecko quote is read for a USDC gift");
    assert.deepEqual(calls.reads, ["v3"]);
    assert.deepEqual(plain(calls.prepares.map(call => [call.contractId, call.method, call.args])), [[IDS.v3, "donate", [5n, wallet, BigInt(units)]]]);
    const payload = calls.intents[0].payload as Record<string, unknown>;
    assert.equal(payload.asset, "USDC");
    assert.equal(payload.token, IDS.usdcSac, "token checked at prepare against the deployment's USDC SAC");
    assert.equal(payload.amountStroops, units);
    assert.ok(!("quoteUsdPerXlm" in payload) && !("quoteAt" in payload), "the review keeps no quote");
    // The split is the contract's own: 1% vault, 1% Salapi, 5% organizer, on the exact units.
    const split = payload.split as Record<string, string>;
    assert.equal(BigInt(split.gross), BigInt(units));
    assert.equal(BigInt(split.vault) + BigInt(split.salapi) + BigInt(split.organizer) + BigInt(split.net), BigInt(units));
  }
});

test("PR-09: each USDC shortfall is typed and nothing is prepared (no line, frozen, the USDC amount, the XLM fee, unreadable)", async () => {
  const cases: Array<[string, unknown, string]> = [
    ["no trustline", { ...funded, usdc: line("0", false, false) }, "no_trustline"],
    ["frozen line", { ...funded, usdc: line("0", true, false) }, "unauthorized"],
    ["USDC short", { ...funded, usdc: line("50000000") }, "balance"],
    // The XLM fee ceiling (0.1 XLM) does not fit, however small the USDC amount.
    ["XLM short", { ...funded, balance: xlm("500000") }, "fee"],
  ];
  for (const [label, balances, reason] of cases) {
    const { api, calls } = causeV2Actions({ balances: [balances] });
    const result = await api.causeV2PrepareDonation("v3-5", "10.00");
    assert.equal(result.code, "usdc_shortfall", label);
    assert.equal(result.asset, "USDC", label);
    assert.equal(result.reason, reason, label);
    // [B1] The read-only prepared call may run beside the balance read, but nothing is kept: no intent, no review.
    assert.ok(calls.prepares.length <= 1, `${label}: at most the one read-only call`);
    assert.deepEqual(calls.intents, [], `${label}: nothing prepared`);
    assert.equal(result.intentId, undefined, label);
  }
  const unread = causeV2Actions({ balances: [{ ok: true, ownerId, balance: xlm("1000000000") }] });
  const unreadable = await unread.api.causeV2PrepareDonation("v3-5", "10.00");
  assert.equal(unreadable.code, "usdc_balance_unavailable");
  // The team sees a balance Horizon did not answer (lib/action-errors.ts), never whose it was; a shortfall is not one.
  assert.deepEqual(unread.calls.failures, [["donate.prepare", "Wallet balance read failed: no USDC line"]]);
  assert.deepEqual(unread.calls.intents, []);
  // The prepared transaction's own fee is checked too: 0.2 XLM with 0.15 XLM available.
  const fee = causeV2Actions({ balances: [{ ...funded, balance: xlm("1500000") }], prepare: async () => ({ transactionXdr: "AAAA", feeStroops: "2000000" }) });
  const afterFee = await fee.api.causeV2PrepareDonation("v3-5", "10.00");
  assert.equal(afterFee.reason, "fee");
  assert.equal(afterFee.feeStroops, "2000000");
  assert.deepEqual(fee.calls.intents, []);
});

test("[B1] prepare runs the pending check, both balances and the read-only prepared call together, and answers in the old order", async () => {
  const refused = async () => { throw new Error("HostError: Error(Contract, #13)"); };
  // A donation still confirming wins over a missing line and a failing prepared call; nothing is kept, nothing left unhandled.
  const blocked = causeV2Actions({ pending: [{ transaction_hash: "c".repeat(64) }], balances: [{ ...funded, usdc: line("0", false, false) }], prepare: refused });
  assert.match(String((await blocked.api.causeV2PrepareDonation("v3-5", "10.00")).error), /A previous donation is still being confirmed/);
  assert.deepEqual(blocked.calls.intents, []);
  // A short USDC line wins over a failing prepared call.
  const short = causeV2Actions({ balances: [{ ...funded, usdc: line("50000000") }], prepare: refused });
  assert.equal((await short.api.causeV2PrepareDonation("v3-5", "10.00")).reason, "balance");
  assert.deepEqual(short.calls.intents, []);
  // Together: the prepared call is under way while the balance read is still out; the intent waits for every check.
  let answer!: (value: unknown) => void;
  const together = causeV2Actions({ balances: [new Promise(resolve => { answer = resolve; })] });
  const result = together.api.causeV2PrepareDonation("v3-5", "10.00");
  for (let n = 0; n < 10; n++) await Promise.resolve();
  assert.equal(together.calls.prepares.length, 1, "started before the balance answered");
  assert.equal(together.calls.balances, 1);
  assert.deepEqual(together.calls.intents, []);
  answer(funded);
  assert.equal((await result).ok, true);
  assert.equal(together.calls.intents.length, 1, "the intent is made last, once");
});

test("PR-09: a nested SAC #13 inside the cause contract is never decoded (it is the contract's BelowThreshold); both lines are read again", async () => {
  const nested = "HostError: Error(Contract, #13) Event log (newest first): ... Error(Contract, #13)";
  const fitting = causeV2Actions({ balances: [funded, funded], prepare: async () => { throw new Error(nested); } });
  const result = await fitting.api.causeV2PrepareDonation("v3-5", "10.00");
  assert.equal(fitting.calls.balances, 2, "the failure re-reads both balances");
  assert.equal(result.error, spendCheck.BALANCE_MESSAGES.rejected);
  assert.notEqual(result.code, "usdc_trustline_refused");
  assert.doesNotMatch(String(result.error), /rating|trustline|Error\(Contract/i);
  // When the re-read explains it (the USDC line went away meanwhile), that is the answer.
  const gone = causeV2Actions({ balances: [funded, { ...funded, usdc: line("0", false, false) }], prepare: async () => { throw new Error(nested); } });
  assert.equal((await gone.api.causeV2PrepareDonation("v3-5", "10.00")).reason, "no_trustline");
});

// 25 Dec 2026: a donor whose connection failed before anything was sent was told to look for the gift in Activity, or read
// "Account not found: G…" (what Stellar's SDK says for any account read that failed) with their own address in it.
test("a USDC gift whose connection failed says nothing was sent while preparing, and to check Activity after Confirm", async () => {
  for (const text of ["Request failed with status code 503", `Account not found: ${wallet}`]) {
    const early = causeV2Actions({ balances: [funded, funded], prepare: async () => { throw new Error(text); } });
    assert.equal((await early.api.causeV2PrepareDonation("v3-5", "10.00")).error, spendCheck.BALANCE_MESSAGES.connection, text);
    assert.deepEqual([early.calls.intents.length, early.calls.submits], [0, 0]);
    const late = causeV2Actions({ intent: donateIntent(IDS.v3, IDS.usdcSac, { asset: "USDC" }), balances: [funded],
      submit: async () => ({ ok: false, pending: false, hash: "c".repeat(64), error: text }) });
    assert.equal((await late.api.causeV2ConfirmDonation("intent-1", false)).error, spendCheck.BALANCE_MESSAGES.connectionLost, text);
    // The cause itself could not be read: after Confirm, on the way to a review, and when the page looks for an open gift.
    const dark = causeV2Actions({ intent: donateIntent(IDS.v3, IDS.usdcSac, { asset: "USDC" }), balances: [funded], unreadableCause: text });
    assert.equal((await dark.api.causeV2ConfirmDonation("intent-1", false)).error, spendCheck.BALANCE_MESSAGES.connectionLost, text);
    assert.equal((await dark.api.causeV2ReadPendingOperation("v3-5", "donate")).error, spendCheck.BALANCE_MESSAGES.connectionLost, text);
    assert.equal((await dark.api.causeV2PrepareRefund("v3-5")).error, spendCheck.BALANCE_MESSAGES.connection, text);
    assert.equal(dark.calls.submits, 0);
  }
});

test("PR-09: a Cause v2 (XLM) gift is exactly as before: the forced fresh quote, the XLM spend rule, no asset on the review", async () => {
  const { api, calls } = causeV2Actions({ balances: [{ ok: true, ownerId, balance: xlm("100000000000") }] });
  const result = await api.causeV2PrepareDonation("v2-5", "10.00");
  assert.equal(result.ok, true);
  assert.equal(calls.prices, 1);
  assert.equal(result.amountStroops, "400000000");
  assert.ok(!("asset" in result));
  const payload = calls.intents[0].payload as Record<string, unknown>;
  assert.equal(payload.token, IDS.xlmSac);
  assert.equal(payload.quoteUsdPerXlm, 0.25);
  assert.ok(!("asset" in payload));
});

const donateIntent = (contractId: string, token: string, extra: Record<string, unknown> = {}) => {
  const split = causeV1Money.causeV1DonationSplit(100_000_000n, 500);
  return { ownerId, walletAddress: wallet, transactionXdr: "AAAA", feeStroops: "100000", payload: { kind: "cause_v2_donate", contractId,
    campaignId: "5", donor: wallet, token, amountUsd: "10.00", amountStroops: "100000000", organizerFeeBps: 500,
    split: { gross: split.gross.toString(), vault: split.vault.toString(), salapi: split.salapi.toString(), organizer: split.organizer.toString(), net: split.net.toString() },
    ...extra } };
};

test("PR-09 [C1]: confirm checks the token and asset against the deployment the intent names; the receipt keeps the asset, no quote", async () => {
  const ok = causeV2Actions({ intent: donateIntent(IDS.v3, IDS.usdcSac, { asset: "USDC" }) });
  const receipt = await ok.api.causeV2ConfirmDonation("intent-1", false);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.asset, "USDC");
  assert.ok(!("quoteUsdPerXlm" in receipt));
  assert.deepEqual(ok.calls.reads, ["v3"]);
  assert.equal(ok.calls.prewarms, 1, "the submit's reads start before the cause is read");
  for (const [label, intent] of [
    ["the XLM SAC on the USDC contract", donateIntent(IDS.v3, IDS.xlmSac, { asset: "USDC" })],
    ["a USDC review without its asset", donateIntent(IDS.v3, IDS.usdcSac)],
    ["an XLM review that claims USDC", donateIntent(IDS.v2, IDS.xlmSac, { asset: "USDC" })],
  ] as const) {
    const { api, calls } = causeV2Actions({ intent });
    const result = await api.causeV2ConfirmDonation("intent-1", false);
    assert.match(String(result.error), /The saved donation review is invalid\./, label);
    assert.equal(calls.submits, 0, label);
    assert.equal(calls.prewarms, 0, `${label}: an invalid review starts no network read`);
  }
  // A failed submission: nested codes stay generic, a USDC line that no longer fits is named.
  const failed = causeV2Actions({ intent: donateIntent(IDS.v3, IDS.usdcSac, { asset: "USDC" }), balances: [funded],
    submit: async () => ({ ok: false, pending: false, hash: "c".repeat(64), error: "HostError: Error(Contract, #13)" }) });
  const generic = await failed.api.causeV2ConfirmDonation("intent-1", false);
  assert.equal(generic.error, spendCheck.BALANCE_MESSAGES.rejected);
  assert.equal(generic.pending, false);
  const short = causeV2Actions({ intent: donateIntent(IDS.v3, IDS.usdcSac, { asset: "USDC" }), balances: [{ ...funded, usdc: line("10") }],
    submit: async () => ({ ok: false, pending: false, hash: "c".repeat(64), error: "HostError: Error(Contract, #10)" }) });
  const named = await short.api.causeV2ConfirmDonation("intent-1", false);
  assert.equal(named.code, "usdc_shortfall");
  assert.equal(named.reason, "balance");
});

/** A stage whose third rating came `days` before the harness's ledger clock. */
const ratedStage = (days: number, extra: object = {}) => ({ ...campaignFixture().stages[0], approved: true, ratingsCount: 3,
  grossFunded: "100000000", funded: "93000000", approvedAt: String(1_800_000_000 - Math.round(days * 86_400)), ...extra });

test("a claim opens 24 hours after the third rating, and an open report holds it until it is closed or day 23", () => {
  const at = 1_000_000n, day = 86_400n;
  const hold = (after: bigint, reported: boolean) => causeV2ClaimHold(at.toString(), at + after, reported)?.reason ?? null;
  assert.deepEqual([hold(0n, false), hold(day - 1n, false), hold(day, false)], ["wait", "wait", null]);
  assert.deepEqual([hold(0n, true), hold(day, true), hold(23n * day - 1n, true), hold(23n * day, true)], ["report", "report", "report", null]);
  assert.equal(causeV2ClaimHold(at.toString(), at, true)?.until, (at + 23n * day).toString());
  // The contract opens refunds 30 days after the third rating: a week is always left to claim.
  assert.match(source("../../contracts/cause-campaign-v3/src/lib.rs"), /const KYC_RELEASE_WINDOW_SECONDS: u64 = 30 \* 24 \* 60 \* 60;/);
});

test("the team's digest counts the days an open report still holds a payout or a separate fee", () => {
  const days = (campaign: object) => causeV2ReportHoldDays({ ...campaignFixture(), currentStage: 0, escrow: "100000000", ...campaign } as never, 1_800_000_000n);
  const payout = (after: number) => days({ state: "Approved", stages: [ratedStage(after)] });
  assert.deepEqual([payout(0), payout(2), payout(22.5), payout(23), payout(23.5)], [23, 21, 0, 0, -1]);
  const fee = { state: "Released", stages: [ratedStage(3, { released: true, organizerFee: "5000000" })] };
  assert.deepEqual([days({ ...fee, feeClaims: [null] }), days({ ...fee, feeClaims: ["1800000000"] }), days(fee)], [20, null, null]);
  // A later stage's payout and an earlier stage's fee can both be open: the one that comes free first counts.
  assert.equal(days({ state: "Approved", currentStage: 1, stages: [ratedStage(9, { released: true, organizerFee: "5000000" }), ratedStage(2)], feeClaims: [null, null] }), 14);
  assert.equal(days({ state: "Funding", stages: [ratedStage(0, { approved: false, approvedAt: null })] }), null);
});

test("Review and Confirm of a payout and of the separate organizer fee check the wait and open reports; a closed report frees them", async () => {
  const early = { state: "Approved", stages: [ratedStage(0.5)] }, rated = { state: "Approved", escrow: "100000000", stages: [ratedStage(2)] };
  const report = [{ id: "report-1" }];
  const wait = causeV2Actions({ campaign: early });
  assert.match(String((await wait.api.causeV2PrepareRelease("v3-5", true)).error), /24 hours after the third rating/);
  const held = causeV2Actions({ campaign: rated, pending: report });
  assert.match(String((await held.api.causeV2PrepareRelease("v3-5", true)).error), /checking a report about this cause/);
  for (const run of [wait, held]) { assert.equal(run.calls.kyc, 0); assert.deepEqual(run.calls.prepares, []); }
  assert.deepEqual(plain(held.calls.queries).slice(0, 5), [["from", "cause_reports"], ["select", "id"], ["eq", "cause_id", "v3-5"],
    ["in", "status", ["received", "under_review"]], ["limit", 1]]);
  assert.deepEqual(held.calls.queries[5], ["from", "cause_controls"], "and whether an admin holds the cause (cause-controls.test.mts)");
  const free = causeV2Actions({ campaign: rated });
  assert.equal((await free.api.causeV2PrepareRelease("v3-5", true)).ok, true);
  const { transactionXdr, feeStroops, payload } = free.calls.intents[0];
  const late = causeV2Actions({ campaign: rated, intent: { ownerId, walletAddress: wallet, transactionXdr, feeStroops, payload }, pending: report });
  assert.match(String((await late.api.causeV2ConfirmRelease("intent-1")).error), /checking a report about this cause/);
  assert.equal(late.calls.submits, 0);
  // Reports that cannot be read stop both steps: nothing is prepared or sent.
  const unread = causeV2Actions({ campaign: rated, unreadable: true, intent: { ownerId, walletAddress: wallet, transactionXdr, feeStroops, payload } });
  assert.match(String((await unread.api.causeV2PrepareRelease("v3-5", true)).error), /could not be checked/);
  assert.match(String((await unread.api.causeV2ConfirmRelease("intent-1")).error), /could not be checked/);
  assert.deepEqual([unread.calls.prepares.length, unread.calls.submits], [0, 0]);
  // A report nobody answered stops holding the payout a week before the contract would open refunds.
  assert.equal((await causeV2Actions({ campaign: { state: "Approved", stages: [ratedStage(23)] }, pending: report }).api.causeV2PrepareRelease("v3-5", true)).ok, true);
  // Manage gets the reason and the date for the payout and for the separate fee; a visitor gets neither.
  const shown = plain(await causeV2Actions({ campaign: rated, pending: report }).api.causeV2ReadPayout("v3-5"));
  assert.deepEqual([shown.claimHold, shown.feeHold], [{ reason: "report", until: String(1_800_000_000 + 21 * 86_400) }, null]);
  assert.equal(plain(await causeV2Actions({ campaign: rated }).api.causeV2ReadPayout("v3-5")).claimHold, null);
  const visited = causeV2Actions({ campaign: { ...rated, config: { ...campaignFixture().config, creator: IDS.usdcVault } }, pending: report });
  const visitor = plain(await visited.api.causeV2ReadPayout("v3-5"));
  assert.deepEqual([visitor.owner, visitor.claimHold, visitor.feeHold, visited.calls.queries], [false, null, null, []]);
  const paid = { state: "Released", currentStage: 0, stages: [ratedStage(2, { released: true, organizerFee: "5000000" })], feeClaims: [null] };
  const registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault } });
  const fee = causeV2Actions({ registry, campaign: paid, pending: report });
  assert.deepEqual(plain((await fee.api.causeV2ReadPayout("v4-5")).feeHold), { reason: "report", until: String(1_800_000_000 + 21 * 86_400) });
  assert.match(String((await fee.api.causeV2PrepareClaimFee("v4-5", 0)).error), /checking a report about this cause/);
  assert.deepEqual(fee.calls.prepares, []);
  const open = causeV2Actions({ registry, campaign: paid });
  assert.equal((await open.api.causeV2PrepareClaimFee("v4-5", 0)).ok, true);
  const saved = open.calls.intents[0];
  const feeLate = causeV2Actions({ registry, campaign: paid, intent: { ownerId, walletAddress: wallet, transactionXdr: saved.transactionXdr,
    feeStroops: saved.feeStroops, payload: saved.payload }, pending: report });
  assert.match(String((await feeLate.api.causeV2ConfirmClaimFee("intent-1")).error), /checking a report about this cause/);
  assert.equal(feeLate.calls.submits, 0);
});

test("a cause an admin holds, or whose hold nobody can read: no gift, payout or separate fee at Review or Confirm; the refund stays open", async () => {
  const registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, usdcVault: IDS.usdcVault } }), xlmFunded = { ok: true, ownerId, balance: xlm("100000000000") };
  const approved = { state: "Approved", escrow: "100000000", stages: [ratedStage(2)] };
  const paid = { state: "Released", currentStage: 0, stages: [ratedStage(2, { released: true, organizerFee: "5000000" })], feeClaims: [null] };
  const steps: Array<[string, string, Omit<ActionOptions, "hold">, (api: ReturnType<typeof causeV2Actions>["api"], id: string) => Promise<Record<string, unknown>>, string]> = [];
  for (const id of ["v2-5", "v3-5", "v4-5"]) {
    steps.push([id, "a gift", { balances: [id === "v2-5" ? xlmFunded : funded] }, (api, route) => api.causeV2PrepareDonation(route, "10.00"), "causeV2ConfirmDonation"]);
    steps.push([id, "a payout", { campaign: approved }, (api, route) => api.causeV2PrepareRelease(route, true), "causeV2ConfirmRelease"]);
  }
  steps.push(["v4-5", "the separate fee", { campaign: paid }, (api, route) => api.causeV2PrepareClaimFee(route, 0), "causeV2ConfirmClaimFee"]);
  for (const [id, what, options, prepare, confirm] of steps) {
    // Released: the same step goes through, and leaves the review a later hold must stop.
    const free = causeV2Actions({ ...options, registry, hold: "release" });
    assert.equal((await prepare(free.api, id)).ok, true, `${id} ${what}, released`);
    const { transactionXdr, feeStroops, payload } = free.calls.intents[0], intent = { ownerId, walletAddress: wallet, transactionXdr, feeStroops, payload };
    for (const [hold, sentence] of [["hold", CAUSE_HELD], ["unread", CAUSE_HOLD_UNREAD]] as const) {
      const run = causeV2Actions({ ...options, registry, hold, intent }), label = `${id} ${what}, ${hold}`;
      const review = await prepare(run.api, id);
      assert.deepEqual([review.ok, review.error, run.calls.intents], [false, sentence, []], `${label}: Review`);
      const sent = await run.api[confirm]("intent-1", false);
      assert.deepEqual([sent.ok, sent.error, run.calls.submits, run.calls.queries.some(([call]) => call === "insert" || call === "upsert")], [false, sentence, 0, false], `${label}: Confirm`);
    }
    // A hold that comes after Confirm asked, once the payment is on record: it never leaves, and is on record as failed.
    for (const [thenHold, sentence] of [["hold", CAUSE_HELD], ["unread", CAUSE_HOLD_UNREAD]] as const) {
      const late = causeV2Actions({ ...options, registry, hold: "release", thenHold, intent }), sent = await late.api[confirm]("intent-1", false);
      assert.deepEqual([sent.ok, sent.error, sent.pending, late.calls.submits], [false, sentence, undefined, 0], `${id} ${what}, ${thenHold} after it was saved`);
      assert.ok(late.calls.queries.some(([call, change]) => call === "update" && (change as { status?: string }).status === "failed"), `${id} ${what}: closed`);
    }
    const go = causeV2Actions({ ...options, registry, hold: "release", intent });
    await go.api[confirm]("intent-1", false);
    assert.equal(go.calls.submits, 1, `${id} ${what}: sent once it is released`);
  }
  for (const hold of ["hold", "unread"] as const) for (const id of ["v2-5", "v3-5", "v4-5"]) {
    const open = causeV2Actions({ registry, campaign: { state: "Refundable" }, hold });
    assert.equal((await open.api.causeV2PrepareRefund(id)).ok, true, `${id} refund, ${hold}`);
    const { transactionXdr, feeStroops, payload } = open.calls.intents[0];
    const back = causeV2Actions({ registry, campaign: { state: "Refundable" }, hold, intent: { ownerId, walletAddress: wallet, transactionXdr, feeStroops, payload } });
    await back.api.causeV2ConfirmRefund("intent-1");
    assert.equal(back.calls.submits, 1, `${id} refund sent, ${hold}`);
  }
  // Manage says why the payout and the separate fee wait.
  assert.deepEqual(plain((await causeV2Actions({ registry, campaign: approved, hold: "hold" }).api.causeV2ReadPayout("v3-5")).claimHold), { reason: "held", until: null });
  assert.deepEqual(plain((await causeV2Actions({ registry, campaign: paid, hold: "hold" }).api.causeV2ReadPayout("v4-5")).feeHold), { reason: "held", until: null });
});

test("PR-09: release and refund on a USDC cause stop at a missing recipient line with typed copy; nothing is written or prepared", async () => {
  const refusal = { ok: false, code: "usdc_recipient", asset: "USDC", who: "beneficiary", reason: "no_trustline",
    error: usdcLines.CAUSE_USDC_LINE_MESSAGES.beneficiary.no_trustline };
  const ready = { state: "Approved", stages: [ratedStage(2)] };
  const release = causeV2Actions({ campaign: ready, lines: { causeReleaseLineRefusal: async () => refusal } });
  const result = await release.api.causeV2PrepareRelease("v3-5", true);
  assert.deepEqual(plain(result), refusal);
  assert.equal(release.calls.kyc, 0, "no KYC record is written before the lines are checked");
  assert.deepEqual(release.calls.prepares, []);
  const donor = { ...refusal, who: "donor", error: usdcLines.CAUSE_USDC_LINE_MESSAGES.donor.no_trustline };
  const refund = causeV2Actions({ campaign: { state: "Refundable" }, lines: { causeRefundLineRefusal: async () => donor } });
  assert.deepEqual(plain(await refund.api.causeV2PrepareRefund("v3-5")), donor);
  assert.deepEqual(refund.calls.prepares, []);
});

/** lib/server/causeUsdcLines.ts with Horizon accounts and the contract's instance storage scripted. */
function linesModule(accounts: Record<string, unknown | null | "error">, receiver = salapiReceiver) {
  const calls = { horizon: [] as string[], instance: 0 };
  const instance = { type: "contractData", contractData: { val: { type: "scvContractInstance", instance: { storage: [
    { key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("Vault")]), val: new sdk.Address(IDS.usdcVault).toScVal() },
    { key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("Salapi")]), val: new sdk.Address(receiver).toScVal() },
  ] } } } };
  const rpc = { Server: class { async getLedgerEntries() { calls.instance += 1; return { entries: [{ val: instance }] }; } } };
  const lines = load("../lib/server/causeUsdcLines.ts", {
    "@stellar/stellar-sdk": { ...sdk, rpc },
    "@/lib/server/stellar": { RPC_URL: "https://rpc.invalid" },
    "@/lib/server/usdcWallet": {
      async readTestnetAccount(address: string) {
        calls.horizon.push(address);
        const account = accounts[address];
        if (account === "error") throw new Error("Horizon unavailable");
        return account ?? null;
      },
      testnetUsdcBalance: (account: { usdc?: { authorized: boolean } }) => account.usdc
        ? { trustline: true, authorized: account.usdc.authorized } : { trustline: false, authorized: false },
    },
  });
  return { lines, calls };
}
const usdcAccount = (authorized = true) => ({ usdc: { authorized } });

test("PR-09: the release pre-check reads the beneficiary, the organizer (fee > 0) and the Salapi receiver (cached 10 min)", async () => {
  const xlmDeployment = off().causes.requireCauseDeployment("v2");
  const usdc = off().causes.requireCauseDeployment("v3");
  const stage = { ...campaignFixture().stages[0], funded: "93000000", organizerFee: "5000000", salapiFee: "1000000", vaultFee: "1000000" };
  const split = campaignFixture({ config: { ...campaignFixture().config, beneficiary }, stages: [stage] });
  // An XLM cause pays native XLM: nothing to check, nothing read.
  const none = linesModule({});
  assert.equal(await none.lines.causeReleaseLineRefusal(xlmDeployment, IDS.v2, split, 0), null);
  assert.equal(await none.lines.causeRefundLineRefusal(xlmDeployment, wallet), null);
  assert.deepEqual(none.calls.horizon, []);
  // Every line authorized: the claim goes ahead; the receiver is read from instance storage once, then kept.
  const ok = linesModule({ [beneficiary]: usdcAccount(), [wallet]: usdcAccount(), [salapiReceiver]: usdcAccount() });
  assert.equal(await ok.lines.causeReleaseLineRefusal(usdc, IDS.v3, split, 0), null);
  assert.equal(await ok.lines.causeReleaseLineRefusal(usdc, IDS.v3, split, 0), null);
  assert.equal(ok.calls.instance, 1, "the receiver's line is kept for 10 minutes once it reads authorized");
  assert.deepEqual(ok.calls.horizon, [beneficiary, wallet, salapiReceiver, beneficiary, wallet]);
  const refusal = async (accounts: Record<string, unknown>, campaign = split) =>
    plain(await linesModule(accounts).lines.causeReleaseLineRefusal(usdc, IDS.v3, campaign, 0)) as Record<string, unknown> | null;
  assert.deepEqual(await refusal({ [beneficiary]: null }), { ok: false, code: "usdc_recipient", asset: "USDC", who: "beneficiary", reason: "no_trustline",
    error: usdcLines.CAUSE_USDC_LINE_MESSAGES.beneficiary.no_trustline }, "[C26] an account that never existed can't receive USDC yet");
  assert.equal((await refusal({ [beneficiary]: {} }))?.reason, "no_trustline");
  assert.equal((await refusal({ [beneficiary]: usdcAccount(false) }))?.reason, "unauthorized");
  assert.equal((await refusal({ [beneficiary]: "error" }))?.reason, "unavailable");
  assert.equal((await refusal({ [beneficiary]: usdcAccount(), [wallet]: {} }))?.who, "organizer");
  assert.equal((await refusal({ [beneficiary]: usdcAccount(), [wallet]: usdcAccount(), [salapiReceiver]: {} }))?.who, "salapi");
  // No organizer fee: the creator is not read. The creator as beneficiary is read once.
  const noFee = linesModule({ [beneficiary]: usdcAccount(), [salapiReceiver]: usdcAccount() });
  assert.equal(await noFee.lines.causeReleaseLineRefusal(usdc, IDS.v3, { ...split, stages: [{ ...stage, organizerFee: "0" }] }, 0), null);
  assert.ok(!noFee.calls.horizon.includes(wallet));
  const self = linesModule({ [wallet]: usdcAccount(), [salapiReceiver]: usdcAccount() });
  assert.equal(await self.lines.causeReleaseLineRefusal(usdc, IDS.v3, campaignFixture({ stages: [stage] }), 0), null);
  assert.deepEqual(self.calls.horizon, [wallet, salapiReceiver]);
  // Refund pays the donor back.
  assert.equal((await linesModule({ [wallet]: {} }).lines.causeRefundLineRefusal(usdc, wallet))?.who, "donor");
  assert.equal(await linesModule({ [wallet]: usdcAccount() }).lines.causeRefundLineRefusal(usdc, wallet), null);
  // Manage's warning reads both payout wallets and never blocks.
  assert.equal(await linesModule({ [beneficiary]: usdcAccount(), [wallet]: {} }).lines.causePayoutLineWarning(usdc, split), true);
  assert.equal(await linesModule({ [beneficiary]: usdcAccount(), [wallet]: usdcAccount() }).lines.causePayoutLineWarning(usdc, split), false);
  assert.equal(await linesModule({}).lines.causePayoutLineWarning(xlmDeployment, split), false);
});

test("PR-09: every recipient line has typed copy in EN/TL/ID/VI; other messages pass through unchanged", () => {
  const all = Object.values(usdcLines.CAUSE_USDC_LINE_MESSAGES).flatMap(row => Object.values(row));
  for (const text of [...new Set(all), usdcLines.CAUSE_USDC_NOTES.payoutWarning, usdcLines.CAUSE_USDC_NOTES.payoutWarningBody,
    usdcLines.CAUSE_USDC_NOTES.enableUsdc, usdcLines.CAUSE_USDC_NOTES.missingAccount]) {
    assert.ok(Object.hasOwn(usdcLines.CAUSE_USDC_LINE_COPY, text), text);
    for (const locale of ["tl", "id", "vi"] as const) {
      const translated = usdcLines.causeUsdcLineText(locale, text);
      assert.ok(translated && translated !== text, `${locale}: ${text}`);
    }
    assert.equal(usdcLines.causeUsdcLineText("en", text), text);
  }
  // A Cause v2 message is never touched by this dictionary, so XLM screens read exactly as before.
  assert.equal(usdcLines.causeUsdcLineText("id", "Three donor ratings are required before claim."), "Three donor ratings are required before claim.");
  // Create's lines and the donate screen's lines live in their screens' dictionaries, in 4 locales.
  for (const key of [usdcLines.CAUSE_USDC_NOTES.archivedCreate, "Donors already gave more than this goal. Set a higher goal.",
    "Launch “{title}” for @{payout}. Goal: {goal} net to the cause, in USDC. Organizer fee: {fee}."])
    assert.equal((CAUSE_ORGANIZER_COPY as Record<string, readonly string[]>)[key]?.length, 3, key);
  for (const key of ["You send {usdc} USDC on Stellar Testnet.",
    "Enable USDC to give to this cause", "This cause takes Testnet USDC. Enable USDC for your wallet, then come back to donate.", "Enable USDC"])
    assert.equal((CAUSE_V42_COPY as Record<string, readonly string[]>)[key]?.length, 3, key);
});

// ---- PR-08: create and edit ----

const draftId = "33333333-3333-4333-8333-333333333333";
const media = [1, 2, 3].map(n => ({ url: `https://x.supabase.co/storage/v1/object/public/cause-campaign-v1-media/public/${draftId}/0000000${n}-0000-4000-8000-000000000000.jpg`,
  type: "image", mimeType: "image/jpeg", sizeBytes: 100, sha256: String(n).repeat(64), cover: n === 1, width: 10, height: 10 }));

function publishDraft(contractId: string) {
  return { ok: true, draftId, ownerId, creatorWallet: wallet, contractId, media, proofs: [], status: "media_uploaded",
    metadataJson: null, metadataHash: null, beneficiaryWallet: null,
    formData: { title: "Water for Leyte", category: "Community", story: "Clean water for families after the storm, delivered by volunteers every week.",
      beneficiaryKind: "Community", beneficiaryName: "Barangay San Roque", location: "Leyte, PH", about: "", links: "", payout: "rina_p",
      goalCents: 250_000, fundingDeadline: new Date((1_800_000_000 + 10 * 86_400) * 1000).toISOString(), organizerFeeBps: 500, recurring: false,
      stages: [{ title: "One-time goal", amountCents: 250_000, dueAt: "1970-01-01T00:00:00.000Z" }], budget: [], partner: null } };
}

type PublishOptions = { registry?: Registry; owner?: string; intent?: Record<string, unknown>; drafts?: Record<string, unknown>; lineState?: string };

/** app/cause-v1-actions.ts (Create's publish) with its edges stubbed. */
function causeV1Actions(options: PublishOptions = {}) {
  const registry = options.registry ?? off();
  const owner = options.owner ?? ownerId;
  const calls = { prices: 0, prepares: [] as Array<{ contractId: string; args: unknown[] }>, intents: [] as Array<Record<string, unknown>>,
    saved: [] as Array<unknown[]>, draftReads: [] as unknown[][], copies: [] as unknown[][], drafts: [] as string[] };
  const drafts = {
    async readCauseV1PublishDraft(...args: unknown[]) { calls.draftReads.push(args); return publishDraft(String(args[2])); },
    async savePreparedCauseV1Metadata(...args: unknown[]) { calls.saved.push(args); return { ok: true }; },
    ...options.drafts,
  };
  const api = load("../app/cause-v1-actions.ts", {
    // The contract arguments stay readable: a struct is its fields, a vector its items.
    "@stellar/stellar-sdk": { xdr: { ScVal: { scvVec: (value: unknown) => ({ vec: value }) } } },
    "@/lib/cause-campaign-v1": { causeV1Struct: (fields: unknown) => fields },
    "@/lib/server/marketPrices": { async getMarketPrices() { calls.prices += 1; return { status: "fresh", assets: { xlm: { prices: { usd: 0.25 }, updatedAt: 1 } } }; } },
    "@/lib/money": { marketUsdToStroops: () => 10_000_000_000n },
    "@/lib/server/confirmationIntent": {
      async getConfirmationWallet() { return { ownerId: owner, address: wallet }; },
      async createConfirmationIntent(input: Record<string, unknown>) { calls.intents.push(input); return { id: "intent-1", feeStroops: input.feeStroops, expiresAt: "x" }; },
      async consumeConfirmationIntent() { if (!options.intent) throw new Error("No intent."); return options.intent; },
      async cancelConfirmationIntent() { return true; },
    },
    "@/lib/server/userWallet": { async getAuthenticatedSigner() { return { demo: false, publicKey: wallet, secret: "fixture" }; },
      async getConfirmSigning() { return { publicKey: wallet, signing: "fixture" }; } },
    "@/lib/server/actionErrors": { noteActionFailure() {} }, "@/lib/server/landingStats": { refreshLandingStatsAfter() {} }, "@/lib/server/causeKyc": { readApprovedKycPassForWallet: async () => null, async refuseLaunchWithoutKyc() {} }, "@/lib/server/stellar": {
      ...registry.stellar, CONTRACTS: { ...registry.stellar.CONTRACTS as object, usernameRegistry: "registry" },
      sc: { u64: (value: bigint) => value, u32: (value: number) => value, i128: (value: bigint) => value, addr: (value: string) => value,
        str: (value: string) => value, bytes: (value: Uint8Array) => value, bool: (value: boolean) => value },
      async readContract(id: string, method: string) {
        if (id === "registry") return method === "resolve" ? wallet : "rina_p";
        if (method === "version") return 2;
        if (method === "token") return id === IDS.v3 ? IDS.usdcSac : IDS.xlmSac;
        if (method === "clock") return 1_800_000_000n;
        return null;
      },
      async prepareContractCallAs(_source: string, contractId: string, _method: string, args: unknown[]) { calls.prepares.push({ contractId, args }); return { transactionXdr: "AAAA", feeStroops: "123456" }; },
      submittedTransactionStatus: async (hash: string) => ({ ok: false, pending: true, hash }),
      txLink: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
    },
    "@/lib/server/causeV1Drafts": new Proxy(drafts as Record<string, unknown>, { get: (target, key) => typeof key === "string" && key in target ? target[key]
      : async (...args: unknown[]) => { calls.drafts.push(String(key)); if (key === "copyCauseV2DraftToDeployment") calls.copies.push(args); return { ok: false, error: `drafts.${String(key)}` }; } }),
    "@/lib/server/causeUsdcLines": { usdcLineState: async () => options.lineState ?? "ok" },
  }, registry.env);
  return { api, calls };
}

test("PR-08: a USDC launch is exact: stage = cents × 100,000 units, goal { asset: USDC, units, usdCents }, the v3 namespace, no quote", async () => {
  const { api, calls } = causeV1Actions({ registry: preview(), lineState: "no_trustline" });
  const result = await api.causeV2PreparePublish(ownerId, draftId, IDS.v3);
  assert.equal(result.ok, true, String(result.error));
  assert.equal(calls.prices, 0, "no CoinGecko quote is read for a USDC goal");
  const metadata = JSON.parse(String(calls.saved[0][3])) as Record<string, unknown>;
  assert.deepEqual(metadata.goal, { asset: "USDC", units: "25000000000", usdCents: 250_000 });
  assert.deepEqual(metadata.stages, [{ title: "One-time goal", amountUnits: "25000000000", dueDate: "0" }]);
  assert.equal(metadata.metadataUri, `https://salapi.app/api/public/cause-campaign-v3/metadata/${draftId}`);
  assert.doesNotMatch(JSON.stringify(metadata), /quote|Stroops/);
  const payload = calls.intents[0].payload as Record<string, unknown>;
  assert.equal(payload.contractId, IDS.v3);
  assert.equal(payload.token, IDS.usdcSac);
  assert.equal(payload.asset, "USDC");
  assert.equal(payload.goalStroops, "25000000000");
  assert.equal(calls.intents[0].action, "cause_v2_create");
  assert.equal(calls.prepares[0].contractId, IDS.v3);
  const config = calls.prepares[0].args[0] as Record<string, unknown>;
  assert.equal(config.token, IDS.usdcSac);
  assert.doesNotMatch(String(result.summary), /stroops|quote/i);
  const launch = result.launch as Record<string, unknown>;
  assert.equal(launch.asset, "USDC");
  assert.equal(launch.goalCents, 250_000);
  // [C26] The payout wallet can't receive USDC yet: a note on Review, never a block.
  assert.equal(launch.payoutNote, usdcLines.CAUSE_USDC_NOTES.payoutWarning);
});

test("PR-08: Cause v2 (XLM) launches are exactly as before while the rollout is off", async () => {
  const { api, calls } = causeV1Actions();
  const result = await api.causeV2PreparePublish(ownerId, draftId);
  assert.equal(result.ok, true, String(result.error));
  assert.equal(calls.prices, 1);
  const metadata = JSON.parse(String(calls.saved[0][3])) as Record<string, unknown>;
  assert.deepEqual(metadata.goal, { usdCents: 250_000, netStroops: "10000000000", quoteUsdPerXlm: 0.25, quoteAt: 1 });
  assert.equal(metadata.metadataUri, `https://salapi.app/api/public/cause-campaign-v2/metadata/${draftId}`);
  const payload = calls.intents[0].payload as Record<string, unknown>;
  assert.equal(payload.token, IDS.xlmSac);
  assert.ok(!("asset" in payload));
  assert.ok(!("launch" in result));
  assert.match(String(result.summary), /XLM\/USD quote: \$0\.2500/);
});

test("PR-08 [C1]: archive closure — a preview owner's Cause v2 launch is refused at prepare and at confirm; a USDC one goes to v3", async () => {
  const archived = /Causes on Testnet XLM are archived\. New causes are created in USDC\./;
  const refused = causeV1Actions({ registry: preview() });
  assert.match(String((await refused.api.causeV2PreparePublish(ownerId, draftId, IDS.v2)).error), archived);
  assert.deepEqual(refused.calls.draftReads, [], "nothing is read once refused");
  // Everyone else keeps Cause v2.
  const other = causeV1Actions({ registry: preview(), owner: otherOwner });
  assert.equal((await other.api.causeV2PreparePublish(otherOwner, draftId, IDS.v2)).ok, true);
  const createIntent = (contractId: string) => ({ ownerId, walletAddress: wallet, transactionXdr: "AAAA", feeStroops: "100",
    payload: { kind: "cause_v2_create", contractId, draftId } });
  const legacy = causeV1Actions({ registry: preview(), intent: createIntent(IDS.v2) });
  assert.match(String((await legacy.api.causeV2ConfirmPublish("intent-1")).error), archived);
  assert.deepEqual(legacy.calls.draftReads, []);
  // A USDC launch confirms on the contract its review names, never "current" or the page's.
  const usdc = causeV1Actions({ registry: preview(), intent: createIntent(IDS.v3) });
  await usdc.api.causeV2ConfirmPublish("intent-1");
  assert.equal(usdc.calls.draftReads[0][2], IDS.v3);
  // An unpinned or Cause v1 contract is refused before anything is read.
  for (const contractId of [IDS.v1, sdk.StrKey.encodeContract(Buffer.alloc(32, 77)), ""]) {
    const forged = causeV1Actions({ registry: preview(), intent: createIntent(contractId) });
    assert.match(String((await forged.api.causeV2ConfirmPublish("intent-1")).error), /The saved cause launch is invalid\./);
    assert.deepEqual(forged.calls.draftReads, []);
  }
  // Draft writes go only to where this account creates.
  const writes = causeV1Actions({ registry: preview(), drafts: { saveCauseV1Draft: async () => ({ ok: true, draftId }) } });
  assert.match(String((await writes.api.causeV2SaveDraft(ownerId, null, {}, IDS.v2)).error), /Cause deployment is not configured\./);
  assert.equal((await writes.api.causeV2SaveDraft(ownerId, null, {}, IDS.v3)).ok, true);
  const offWrites = causeV1Actions({ drafts: { saveCauseV1Draft: async () => ({ ok: true, draftId }) } });
  assert.equal((await offWrites.api.causeV2SaveDraft(ownerId, null, {})).ok, true, "an older page (no contract) still saves on Cause v2 while off");
  assert.match(String((await offWrites.api.causeV2SaveDraft(ownerId, null, {}, IDS.v3)).error), /Cause deployment is not configured\./);
});

test("PR-08 [C1]: the phase decides where new causes are created: a v3 launch from an old draft or tab is refused once the account no longer creates in USDC", async () => {
  const closed = /New causes in USDC aren't open for this account right now\. Start the cause again from Create cause\./;
  const createIntent = (owner: string) => ({ ownerId: owner, walletAddress: wallet, transactionXdr: "AAAA", feeStroops: "100",
    payload: { kind: "cause_v2_create", contractId: IDS.v3, draftId } });
  for (const [label, registry, owner] of [
    ["rollout off (or rolled back), USDC still pinned", off(), ownerId],
    ["preview, but this account is not (or no longer) an owner", preview(), otherOwner],
  ] as const) {
    const prepare = causeV1Actions({ registry, owner });
    assert.match(String((await prepare.api.causeV2PreparePublish(owner, draftId, IDS.v3)).error), closed, `${label}: prepare`);
    assert.deepEqual(prepare.calls.draftReads, [], `${label}: nothing read`);
    assert.deepEqual(prepare.calls.intents, [], label);
    const confirm = causeV1Actions({ registry, owner, intent: createIntent(owner) });
    assert.match(String((await confirm.api.causeV2ConfirmPublish("intent-1")).error), closed, `${label}: confirm`);
    assert.deepEqual(confirm.calls.draftReads, [], `${label}: nothing read or signed at confirm`);
  }
  // A preview owner still launches on v3, at prepare and at confirm.
  assert.equal((await causeV1Actions({ registry: preview() }).api.causeV2PreparePublish(ownerId, draftId, IDS.v3)).ok, true);
  const owner = causeV1Actions({ registry: preview(), intent: createIntent(ownerId) });
  await owner.api.causeV2ConfirmPublish("intent-1");
  assert.equal(owner.calls.draftReads[0]?.[2], IDS.v3);
  // The same gate is in both steps; the deployment itself still comes from the draft or the review [C1].
  const actions = source("../app/cause-v1-actions.ts");
  assert.match(actions, /if \(deployment\) refuseCreateElsewhere\(deployment, wallet\.ownerId\);/);
  assert.match(actions, /const deployment = causeV2DeploymentByContract\(p\?\.contractId\);\n\s+if \(!deployment\?\.contractId\) throw new Error\("The saved cause launch is invalid\."\);\n\s+refuseCreateElsewhere\(deployment, intent\.ownerId\);/);
  assert.match(actions, /const current = currentCauseDeployment\(ownerId\);\n\s+if \(current\.contractId === deployment\.contractId && causeDeploymentRole\(deployment, ownerId\) === "current"\) return;/);
});

test("PR-08 [C1]: a launch is reconciled on the contract its own draft row names", async () => {
  for (const contractId of [IDS.v2, IDS.v3]) {
    const reads: unknown[][] = [];
    const { api } = causeV1Actions({ registry: preview(), drafts: {
      findOwnedCauseV2DraftContract: async () => ({ ok: true, contractId }),
      readSubmittedCauseV1Draft: async (...args: unknown[]) => { reads.push(args); return { ok: false, error: "STOP" }; },
    } });
    assert.equal((await api.causeV2ReconcilePublish(ownerId, draftId)).error, "STOP");
    assert.deepEqual(plain(reads), [[ownerId, draftId, contractId]]);
  }
});

const origin = "https://x.supabase.co";
const publicUrl = (path: string) => `${origin}/storage/v1/object/public/cause-campaign-v1-media/${path}`;
const fileName = (n: number) => `0000000${n}-0000-4000-8000-000000000000.jpg`;

/** A Cause v2 draft row with verified photos and one private proof, as finalizeCauseV1Media leaves it. */
function draftWithFiles(id: string, status: string, contractId: string = IDS.v2): Record<string, unknown> {
  return { draft_id: id, owner_id: ownerId, contract_id: contractId, creator_wallet: wallet, status, public_acknowledged: true,
    campaign_id: null, beneficiary_wallet: status === "prepared" || status === "failed" ? wallet : null,
    metadata_json: status === "prepared" || status === "failed" ? "{}" : null,
    metadata_hash: status === "prepared" || status === "failed" ? "e".repeat(64) : null, transaction_hash: null,
    form_data: { title: "Water for Leyte" },
    public_media: [1, 2, 3].map(n => ({ path: `public/${id}/${fileName(n)}`, url: publicUrl(`public/${id}/${fileName(n)}`), type: "image",
      mimeType: "image/jpeg", sizeBytes: 100, sha256: String(n).repeat(64), cover: n === 1 })),
    beneficiary_proofs: [{ path: `proof/${id}/${fileName(4)}`, privatePath: `normalized/${id}/${fileName(5)}`, url: publicUrl(`proof/${id}/${fileName(4)}`),
      mimeType: "image/jpeg", sizeBytes: 50, sha256: "4".repeat(64) }] };
}

/**
 * An in-memory `cause_campaign_v2_drafts` table and storage, with the query shapes lib/server/causeV1Drafts.ts uses:
 * eq / in filters, insert (the primary key refuses a second row with the same draft_id, as Postgres does with 23505),
 * update, and awaited lists. `race` inserts that row just before the next insert, as a concurrent resume would.
 */
function memoryDrafts(initial: Array<Record<string, unknown>>, options: { failCopyAfter?: number; race?: Record<string, unknown> } = {}) {
  const rows = initial.map(row => structuredClone(row));
  const log: Array<[string, ...unknown[]]> = [];
  const storage = { copies: [] as Array<[string, string, string]>, removed: [] as Array<[string, string[]]> };
  let race = options.race;
  const admin = {
    from(table: string) {
      log.push(["from", table]);
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let op: { kind: "select" | "insert" | "update"; value?: Record<string, unknown> } = { kind: "select" };
      const run = () => {
        if (op.kind === "insert") {
          if (race) { rows.push(structuredClone(race)); race = undefined; }
          if (rows.some(row => row.draft_id === op.value!.draft_id)) return { data: null, error: { code: "23505", message: "duplicate key value" } };
          const row = { draft_id: crypto.randomUUID(), campaign_id: null, public_media: [], beneficiary_proofs: [], public_acknowledged: false,
            metadata_json: null, metadata_hash: null, transaction_hash: null, beneficiary_wallet: null, ...op.value };
          rows.push(row);
          return { data: row, error: null };
        }
        const found = rows.filter(row => filters.every(filter => filter(row)));
        if (op.kind === "update") for (const row of found) Object.assign(row, op.value);
        return { data: found, error: null };
      };
      const builder: Record<string, unknown> = {
        select() { return builder; },
        insert(value: Record<string, unknown>) { op = { kind: "insert", value }; log.push(["insert", value]); return builder; },
        update(value: Record<string, unknown>) { op = { kind: "update", value }; log.push(["update", value]); return builder; },
        delete() { log.push(["delete"]); throw new Error("Nothing may be deleted."); },
        eq(key: string, value: unknown) { filters.push(row => row[key] === value); log.push(["eq", key, value]); return builder; },
        in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return builder; },
        order() { return builder; }, limit() { return builder; }, abortSignal() { return builder; },
        async single() { const result = run(); return Array.isArray(result.data) ? { data: result.data[0] ?? null, error: result.error } : result; },
        async maybeSingle() { const result = run(); return Array.isArray(result.data) ? { data: result.data[0] ?? null, error: result.error } : result; },
        then(resolve: (value: unknown) => void) { const result = run(); resolve({ data: Array.isArray(result.data) ? [...result.data].reverse() : result.data, error: result.error }); },
      };
      return builder;
    },
    storage: { from: (bucket: string) => ({
      async copy(from: string, to: string) {
        storage.copies.push([bucket, from, to]);
        return options.failCopyAfter !== undefined && storage.copies.length > options.failCopyAfter ? { error: new Error("copy failed") } : { data: { path: to }, error: null };
      },
      async remove(paths: string[]) { storage.removed.push([bucket, paths]); return { error: null }; },
      async createSignedUrl(path: string) { return { data: { signedUrl: `${origin}/signed/${path}` }, error: null }; },
    }) },
  };
  const { stellar, env } = preview();
  const drafts = load("../lib/server/causeV1Drafts.ts", {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/supabase/env": { SUPABASE_URL: origin, supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId, address: wallet }) },
    "@/lib/server/stellar": stellar,
  }, env);
  return { drafts, rows, log, storage };
}

test("PR-08 [C23]: resuming after the switch copies a draft, media_uploaded, prepared or failed Cause v2 draft to v3 and returns a submitted one as is", async () => {
  const oldId = "44444444-4444-4444-8444-444444444444";
  const copyId = (memoryDrafts([]).drafts.causeV2DraftCopyId as unknown as (source: string, to: string) => string)(oldId, IDS.v3);
  const resumed = (rows: Array<Record<string, unknown>>, registry = preview()) => {
    const table = memoryDrafts(rows);
    return { ...causeV1Actions({ registry, drafts: table.drafts }), table };
  };
  // [C1] refuses a prepared Cause v2 review or a failed launch on the archive, so those move on with the copy too.
  for (const status of ["draft", "media_uploaded", "prepared", "failed"]) {
    const { api, table } = resumed([draftWithFiles(oldId, status)]);
    const latest = await api.causeV2ReadLatestDraft(ownerId, IDS.v3);
    assert.equal((latest.draft as Record<string, unknown>).draftId, copyId, status);
    assert.deepEqual(table.rows.map(row => row.contract_id), [IDS.v2, IDS.v3], status);
  }
  const submitted = resumed([{ ...draftWithFiles(oldId, "submitted"), updated_at: new Date().toISOString(), transaction_hash: "f".repeat(64) }]);
  const inFlight = (await submitted.api.causeV2ReadLatestDraft(ownerId, IDS.v3)).draft as Record<string, unknown>;
  assert.equal(submitted.table.rows.length, 1, "a launch in flight is never duplicated on v3");
  assert.equal(inFlight.routeKey, "v2");
  assert.equal(inFlight.contractId, IDS.v2);
  // Nothing started on Cause v2 (only the empty form Create keeps there): nothing is copied, Create starts on v3 as usual.
  const unstarted = resumed([{ ...draftWithFiles(oldId, "draft"), form_data: {}, public_media: [], beneficiary_proofs: [] }]);
  assert.deepEqual(plain(await unstarted.api.causeV2ReadLatestDraft(ownerId, IDS.v3)), { ok: true, draft: null });
  assert.equal(unstarted.table.rows.length, 1);
  // While the rollout is off (or for anyone on Cause v2) nothing is copied or looked up on another deployment.
  const offRead = causeV1Actions({ drafts: { readLatestOwnedCauseV1Draft: async () => ({ ok: true, draft: null }) } });
  assert.deepEqual(plain(await offRead.api.causeV2ReadLatestDraft(ownerId, IDS.v2)), { ok: true, draft: null });
  assert.deepEqual(offRead.calls.drafts, []);
});

test("PR-08 [C23]: resume after publish never copies the same Cause v2 draft again (no duplicate cause)", async () => {
  const oldId = "44444444-4444-4444-8444-444444444444";
  const table = memoryDrafts([draftWithFiles(oldId, "media_uploaded")]);
  // The wizard, on the real draft module: the preview owner opens Create on v3 with no USDC draft yet.
  const { api } = causeV1Actions({ registry: preview(), drafts: table.drafts });
  const first = await api.causeV2ReadLatestDraft(ownerId, IDS.v3);
  const copy = first.draft as Record<string, unknown>;
  assert.equal(first.ok, true);
  assert.equal(copy.status, "media_uploaded");
  const copyId = String(copy.draftId);
  assert.notEqual(copyId, oldId);
  assert.equal(table.rows.length, 2);
  // The copy launches on v3.
  Object.assign(table.rows.find(row => row.draft_id === copyId)!, { status: "published", campaign_id: "1", transaction_hash: "f".repeat(64) });
  // Back on Create: the old draft is not offered again, so no second copy and no second launch of the same cause.
  const again = await api.causeV2ReadLatestDraft(ownerId, IDS.v3);
  assert.deepEqual(plain(again), { ok: true, draft: null }, "the wizard starts a new draft");
  assert.equal(table.rows.length, 2, "nothing was copied again");
  assert.equal(table.log.filter(entry => entry[0] === "insert").length, 1);
  assert.equal(table.storage.copies.length, 4, "the files were copied once");
  // A link that names the old draft opens the launched cause instead.
  const linked = await api.causeV2ReadDraft(ownerId, oldId, IDS.v3);
  assert.equal(linked.status, "published");
  assert.equal(linked.campaignId, "1");
  assert.equal(table.rows.length, 2);
  // The old row is exactly as it was.
  assert.deepEqual(plain(table.rows.find(row => row.draft_id === oldId)), draftWithFiles(oldId, "media_uploaded"));
});

test("PR-08 [C23]: resume copies the started Cause v2 draft, not the newer empty form Create keeps there", async () => {
  const startedId = "44444444-4444-4444-8444-444444444444";
  const emptyId = "55555555-5555-4555-8555-555555555555";
  // The empty row is the newer one: Create on Cause v2 (rollout off) writes its empty form into it on every open.
  const empty = { ...draftWithFiles(emptyId, "draft"), form_data: { category: "Community", payout: "ariq" }, public_media: [], beneficiary_proofs: [] };
  const table = memoryDrafts([draftWithFiles(startedId, "media_uploaded"), empty]);
  const { api } = causeV1Actions({ registry: preview(), drafts: table.drafts });
  const first = await api.causeV2ReadLatestDraft(ownerId, IDS.v3);
  const copy = first.draft as Record<string, unknown>;
  assert.equal(copy.status, "media_uploaded");
  assert.equal((copy.formData as Record<string, unknown>).title, "Water for Leyte", "the organizer's started draft moves to v3");
  assert.equal(table.rows.length, 3, "one copy, of the started draft only");
});

test("PR-08 [C23]: the copy keeps the old row and files, rebinds verified files to the new draft, is made once, and falls back to the form", async () => {
  const oldId = "44444444-4444-4444-8444-444444444444";
  const copy = (table: ReturnType<typeof memoryDrafts>) => (table.drafts.copyCauseV2DraftToDeployment as (...args: unknown[]) => Promise<Record<string, unknown>>)(
    ownerId, oldId, IDS.v2, IDS.v3).then(plain);
  const copyId = (memoryDrafts([]).drafts.causeV2DraftCopyId as unknown as (source: string, to: string) => string)(oldId, IDS.v3);
  // A UUID every draft check accepts (version 8, RFC variant), derived from the source and the target only.
  assert.match(copyId, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(copyId, (memoryDrafts([]).drafts.causeV2DraftCopyId as unknown as (source: string, to: string) => string)(oldId, IDS.v2));
  for (const status of ["media_uploaded", "prepared", "failed"]) {
    const table = memoryDrafts([draftWithFiles(oldId, status)]);
    assert.deepEqual(await copy(table), { ok: true, draftId: copyId, media: true, existing: false, status: "media_uploaded" }, status);
    assert.deepEqual(table.storage.copies, [
      ...[1, 2, 3].map(n => ["cause-campaign-v1-media", `public/${oldId}/${fileName(n)}`, `public/${copyId}/${fileName(n)}`]),
      ["cause-campaign-v1-beneficiary-proof", `normalized/${oldId}/${fileName(5)}`, `normalized/${copyId}/${fileName(5)}`],
    ], status);
    assert.deepEqual(table.storage.removed, [], `${status}: the old files stay`);
    const made = table.rows.find(row => row.draft_id === copyId)!;
    assert.equal(made.contract_id, IDS.v3);
    assert.equal(made.status, "media_uploaded");
    assert.equal(made.metadata_json, null, `${status}: launch metadata is prepared again for v3, never copied`);
    assert.ok((made.public_media as Array<{ path: string }>).every(item => item.path.startsWith(`public/${copyId}/`)));
    assert.deepEqual(plain(table.rows.find(row => row.draft_id === oldId)), draftWithFiles(oldId, status), `${status}: the old row is untouched`);
    // Asked again (any status of the copy): the same copy, nothing inserted or copied.
    assert.deepEqual(await copy(table), { ok: true, draftId: copyId, media: false, existing: true, status: "media_uploaded" }, status);
    assert.equal(table.rows.length, 2, status);
    assert.equal(table.storage.copies.length, 4, status);
    assert.ok(!table.log.some(entry => entry[0] === "delete"));
  }
  // A plain draft copies its form only.
  const plainDraft = memoryDrafts([{ ...draftWithFiles(oldId, "draft"), public_media: [], beneficiary_proofs: [] }]);
  assert.deepEqual(await copy(plainDraft), { ok: true, draftId: copyId, media: false, existing: false, status: "draft" });
  assert.deepEqual(plainDraft.storage.copies, []);
  // Two resumes at once: the second insert hits the primary key and uses the copy the first one made.
  const raced = memoryDrafts([draftWithFiles(oldId, "media_uploaded")], { race: { draft_id: copyId, owner_id: ownerId, contract_id: IDS.v3,
    creator_wallet: wallet, status: "draft", form_data: {} } });
  assert.deepEqual(await copy(raced), { ok: true, draftId: copyId, media: false, existing: true, status: "draft" });
  assert.equal(raced.rows.length, 2);
  assert.deepEqual(raced.storage.copies, []);
  // A file copy that fails midway removes what it copied and keeps the form only.
  const failed = memoryDrafts([draftWithFiles(oldId, "media_uploaded")], { failCopyAfter: 1 });
  assert.deepEqual(await copy(failed), { ok: true, draftId: copyId, media: false, existing: false, status: "draft" });
  assert.deepEqual(plain(failed.storage.removed), [["cause-campaign-v1-media", [`public/${copyId}/${fileName(1)}`]]]);
  assert.equal(failed.rows.find(row => row.draft_id === copyId)?.status, "draft");
  // A launch in flight (submitted) or a published cause is never copied.
  for (const status of ["submitted", "published"]) {
    const refused = memoryDrafts([draftWithFiles(oldId, status)]);
    assert.equal((await copy(refused)).ok, false, status);
    assert.ok(!refused.log.some(entry => entry[0] === "insert"), status);
  }
});

test("PR-08: the catalog projection takes the USDC goal shape only for the USDC deployment, exactly; XLM keeps netStroops", () => {
  const { stellar, env } = off();
  const server = load("../lib/server/causeCampaignV2.ts", { "@/lib/server/stellar": stellar }, env);
  const project = (contractId: string, namespace: string, goal: Record<string, unknown>, ledgerGoal = "25000000000") => {
    const uri = `https://salapi.app/api/public/${namespace}/metadata/${draftId}`;
    const metadata = { version: 1, draftId, contractId, metadataUri: uri, title: "Water for Leyte", category: "Community",
      summary: "Clean water for families after the storm, delivered by volunteers.", organizer: { wallet }, beneficiary: { wallet, location: "Leyte, PH" },
      goal, fundingDeadline: "4102444800", recurring: false, organizerFeeBps: 500, media };
    const metadataJson = JSON.stringify(metadata);
    const campaign = campaignFixture({ metadataUri: uri, metadataHash: crypto.createHash("sha256").update(metadataJson).digest("hex"), goal: ledgerGoal });
    return (server.projectCauseV2CatalogCause as unknown as (...args: unknown[]) => Record<string, unknown> | null)(campaign,
      { draftId, contractId, campaignId: "5", metadataJson, metadataHash: campaign.metadataHash, media }, contractId);
  };
  assert.equal(project(IDS.v3, "cause-campaign-v3", { asset: "USDC", units: "25000000000", usdCents: 250_000 })?.goalUsdCents, 250_000);
  // Units that are not exactly the cents, an XLM-shaped goal on v3, or a USDC-shaped goal on v2: never projected.
  assert.equal(project(IDS.v3, "cause-campaign-v3", { asset: "USDC", units: "25000000001", usdCents: 250_000 }, "25000000001"), null);
  assert.equal(project(IDS.v3, "cause-campaign-v3", { usdCents: 250_000, netStroops: "25000000000", quoteUsdPerXlm: 0.1 }), null);
  assert.equal(project(IDS.v2, "cause-campaign-v2", { asset: "USDC", units: "25000000000", usdCents: 250_000 }), null);
  assert.equal(project(IDS.v2, "cause-campaign-v2", { usdCents: 250_000, netStroops: "25000000000", quoteUsdPerXlm: 0.1 })?.goalUsdCents, 250_000);
  // A ledger goal that moved since publication shows no published USD goal (as for XLM).
  assert.equal(project(IDS.v3, "cause-campaign-v3", { asset: "USDC", units: "25000000000", usdCents: 250_000 }, "30000000000")?.goalUsdCents, null);
});

test("PR-08: Edit goal on a USDC cause is exact (no quote) and its saved review is checked against the USDC goal shape", async () => {
  const goalMetadata = (goal: Record<string, unknown>, stage: Record<string, unknown>) => ({ version: 1, contractId: IDS.v3, draftId,
    title: "Water for Leyte", category: "Community", summary: "Clean water for families after the storm, delivered by volunteers.",
    metadataUri: "https://salapi.app/api/public/cause-campaign-v3/metadata/x", story: "s".repeat(60), recurring: false, goal, stages: [stage] });
  const published = goalMetadata({ asset: "USDC", units: "1000000000", usdCents: 10_000 }, { title: "One-time goal", amountUnits: "1000000000", dueDate: "0" });
  const intents: Array<Record<string, unknown>> = [];
  let prices = 0;
  const run = (total = "0", netTotal = total) => load("../app/cause-v2-edit-actions.ts", {
    "@/lib/cause-v2-edit": { checkCauseV2EditAllowed: () => undefined },
    "@/lib/supabase/admin": supabase(),
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { return { ownerId, address: wallet }; },
      async createConfirmationIntent(input: Record<string, unknown>) { intents.push(input); return { id: "intent-1", feeStroops: "100", expiresAt: "x" }; } },
    "@/lib/server/marketPrices": { async getMarketPrices() { prices += 1; return { status: "fresh" }; } },
    "@/lib/server/causeCampaignV2": { async readCauseV2Campaign(deployment: { contractId: string }) {
      return { contractId: deployment.contractId, campaign: campaignFixture({ total, netTotal, metadataHash: "f".repeat(64),
        metadataUri: published.metadataUri, title: published.title, summary: published.summary }), now: 1n }; },
    verifiedCauseDeployment: async (deployment: { contractId: string }) => deployment.contractId },
    "@/lib/server/causeV1Drafts": { async readOwnedPublishedCauseV1Metadata() {
      return { ok: true, metadataHash: "f".repeat(64), metadataJson: JSON.stringify(published), media: [] }; } },
    "@/lib/server/stellar": { ...off().stellar, sc: { u64: (v: bigint) => v, i128: (v: bigint) => v, str: (v: string) => v, bytes: (v: unknown) => v, u32: (v: number) => v },
      async prepareContractCallsAs() { return { transactionXdr: "AAAA", feeStroops: "100" }; }, txLink: (hash: string) => hash },
  }, off().env);
  const result = await run().causeV2PrepareGoalEdit("v3-5", "30.00");
  assert.equal(result.ok, true, String(result.error));
  assert.equal(prices, 0, "no quote for a USDC goal");
  assert.equal(result.goalStroops, "300000000");
  const payload = intents[0].payload as Record<string, unknown>;
  assert.equal(payload.asset, "USDC");
  const metadata = JSON.parse(String(payload.metadataJson)) as Record<string, unknown>;
  assert.deepEqual(metadata.goal, { asset: "USDC", units: "300000000", usdCents: 3000 });
  assert.deepEqual((metadata.stages as unknown[])[0], { title: "One-time goal", amountUnits: "300000000", dueDate: "0" });
  // Never under what donors already gave (exact units).
  assert.match(String((await run("300000001", "294000001").causeV2PrepareGoalEdit("v3-5", "30.00")).error), /Donors already gave more than this goal\. Set a higher goal\./);
  // The saved review is checked against the USDC shape, and an XLM review never passes as USDC (or the other way round).
  const checked = load("../lib/server/causeV2Edit.ts", {});
  const check = checked.checkedCauseV2GoalEdit as (value: unknown, contractId: string, isAddress: (value: string) => boolean, asset?: string) => unknown;
  const metadataJson = String(payload.metadataJson);
  assert.doesNotThrow(() => check(payload, IDS.v3, sdk.StrKey.isValidEd25519PublicKey, "USDC"));
  assert.throws(() => check(payload, IDS.v3, sdk.StrKey.isValidEd25519PublicKey, "XLM"), /does not match its metadata/);
  assert.throws(() => check({ ...payload, goalStroops: "300000001" }, IDS.v3, sdk.StrKey.isValidEd25519PublicKey, "USDC"), /does not match its metadata/);
  assert.throws(() => check({ ...payload, asset: undefined }, IDS.v3, sdk.StrKey.isValidEd25519PublicKey, "USDC"), /does not match its metadata/);
  void metadataJson;
});

test("PR-08/PR-09: the screens take the asset from the server and keep XLM causes' text; no USDC path reads a quote", () => {
  const route = source("../components/screens/CauseV2DonationRoute.tsx");
  // A USDC cause's donate route reads no market quote at all.
  const usdcBranch = route.slice(route.indexOf('if (harness ? harness.key !== "v2"'), route.indexOf("const market = await getMarketPrices();"));
  assert.doesNotMatch(usdcBranch, /getMarketPrices/);
  assert.match(usdcBranch, /asset="USDC"/);
  const screen = source("../components/screens/CauseV2DonationScreen.tsx");
  // The fee is the donor's only while Salapi does not pay it (NETWORK_FEE_SPONSOR_MODE, FEE-SPONSORSHIP.md).
  // Donate checks the donation and the extra tip together (K1): both leave the same USDC line.
  assert.match(screen, /usdcSpendCheck\(\{ amountUnits: usdcAmount \+ tipUnits, usdc: usdcLine, xlm: spendable, feeStroops: feeSponsored \? 0n : feeAllowance \* \(tipUnits > 0n \? 2n : 1n\) \}\)/);
  // `spendingShown` is the confirmed read, or the one from before a write while it is checked (Review stays off then).
  assert.match(screen, /const spendingShown = spending\.value \?\? spending\.checking \?\? null;/);
  assert.match(screen, /const feeSponsored = usdcCause && spendingShown\?\.networkFeeSponsored === true;/);
  // Owner decision (7 Dec 2026): a USDC donor sees no XLM. Since K2 (R9, 19 Dec 2026) Donate has no "You send" line at all:
  // the pay panel says "From Salapi balance" and the total.
  assert.doesNotMatch(screen, /paid from your XLM balance|cause-v2-usdc-fee-hint|Network fee up to|You send \{/);
  assert.match(screen, /t\("From Salapi balance"\)/);
  // Every place that renders the cause detail passes the cause's asset, including the feedback and report sub-routes
  // (where donors rate stages), so a USDC cause never falls back to XLM figures.
  const detailRoute = source("../components/screens/CauseV2DetailRoute.tsx");
  assert.match(detailRoute, /\{\.\.\.\(route\.deployment\.asset === "USDC" \? \{ asset: "USDC" as const \} : \{\}\)\}/);
  for (const page of ["../app/cause/[id]/feedback/page.tsx", "../app/cause/[id]/report/page.tsx"])
    assert.match(source(page), /return <CauseV2DetailRoute routeId=\{id\}/, page);
  for (const path of ["../app/cause/[id]/page.tsx", "../components/screens/CauseV2DetailRoute.tsx", "../app/qa-cause-v1-detail/page.tsx"]) {
    const code = source(path);
    const elements = [...code.matchAll(/<CauseV2DetailScreen\b[\s\S]*?\/>/g)].map(match => match[0]);
    assert.ok(elements.length > 0, path);
    for (const element of elements) assert.match(element, /\basset[=:]|asset: "USDC"/, `${path} passes the asset`);
  }
  const manage = source("../app/manage/[id]/[[...parts]]/page.tsx");
  assert.match(manage, /\{\.\.\.\(asset === "USDC" \? \{ asset, payoutUsdcWarning \} : \{\}\)\}/, "XLM manage screens get exactly the props they had");
  // #209's guards are replaced, not left behind.
  for (const path of ["../app/cause-v2-actions.ts", "../app/cause-v2-edit-actions.ts"])
    assert.doesNotMatch(source(path), /does not take gifts yet|goal can't be edited yet|refuseUnsupported/);
});
