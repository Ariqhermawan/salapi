import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";
import { instantTapStub } from "./instant-taps-stubs.mts";
const usdc = { STELLAR_TESTNET_USDC: { code: "USDC", issuer: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2)) }, USDC_WITHDRAWAL_FEE_WALLET: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9)),
  usdcToUnitsExact: () => null, usdcUnitsToAmount: (units: string) => units };

// Receive's server reads (app/usdc-wallet-actions.ts): the account details and the USDC state in one action, and the
// USDC state's four public Horizon reads started together, each answer still checked in the original order.
const compiled = ts.transpileModule(readFileSync(new URL("../app/usdc-wallet-actions.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const wallet = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const owner = "00000000-0000-4000-8000-000000000001";

type Gate = { promise: Promise<void>; release(): void };
const gate = (): Gate => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; };

function setup(options: { account?: unknown; accountThrows?: boolean; feeThrows?: boolean; networkThrows?: boolean; details?: unknown; hold?: Gate } = {}) {
  const started: string[] = [];
  const read = async <T,>(name: string, value: () => T): Promise<T> => { started.push(name); await options.hold?.promise; return value(); };
  const account = options.account === undefined ? { account_id: wallet, balances: [] } : options.account;
  const api = {} as { walletUsdcState(): Promise<Record<string, unknown>>; receiveWalletState(owner: string): Promise<{ details: Record<string, unknown>; usdc: Record<string, unknown> | null }> };
  runInNewContext(compiled, { exports: api, Promise, require(name: string) {
    if (name === "@stellar/stellar-sdk") return { StrKey };
    if (name === "@/lib/local-preview") return { isLocalPreview: false };
    if (name === "@/lib/usdc") return usdc;
    if (name === "@/lib/server/accountWallet") return { readAccountWallet: async () => { started.push("wallet"); return { ok: true, ownerId: owner, address: wallet }; } };
    if (name === "@/lib/server/accountDetails") return { readAccountDetails: (id: string) => read("details", () => options.details ?? { ok: true, account: { ownerId: id, address: wallet, handle: "rina", identityUnavailable: false } }) };
    if (name === "@/lib/server/usdcWallet") return {
      assertStellarTestnet: () => read("network", () => { if (options.networkThrows) throw Error("Not Testnet"); }),
      readTestnetAccount: (address: string) => read(address === wallet ? "account" : "fee-account", () => {
        if (address === wallet && options.accountThrows) throw Error("Horizon down");
        return address === wallet ? account : { account_id: address, balances: [] };
      }),
      readTestnetFeeParameters: () => read("fee-parameters", () => { if (options.feeThrows) throw Error("Ledger read failed"); return { baseReserveStroops: 5_000_000n, baseFeeStroops: 100n }; }),
      testnetUsdcBalance: () => ({ trustline: true, authorized: true, balanceUnits: "0" }),
      hasNetworkFeeBalance: () => true,
    };
    if (name === "@/lib/server/usdcGrants") return { usdcGrantStatusFor: async () => "none", claimUsdcGrantFor: async () => "none" };
    if (instantTapStub(name)) return instantTapStub(name);
    // NETWORK_FEE_SPONSOR_MODE off (its default): the wallet's own XLM answers the fee checks (FEE-SPONSORSHIP.md).
    if (name === "@/lib/server/stellar") return { networkFeeSponsored: () => false };
    if (name.startsWith("@/lib/server/")) return {};
    throw Error(`Unexpected dependency ${name}`);
  } });
  return { api, started };
}

test("the USDC state starts its four Horizon reads together", async () => {
  const hold = gate();
  const h = setup({ hold });
  const pending = h.api.walletUsdcState();
  for (let index = 0; index < 10; index++) await Promise.resolve();
  assert.deepEqual([...h.started].sort(), ["account", "fee-account", "fee-parameters", "network", "wallet"]);
  hold.release();
  const state = await pending;
  assert.equal(state.ok, true); assert.equal(state.address, wallet); assert.equal(state.withdrawalAvailable, true);
});

test("answers keep their original precedence: wrong network, then an inactive wallet, then the fee read", async () => {
  assert.equal((await setup({ networkThrows: true, account: null }).api.walletUsdcState()).code, "unavailable");
  // An inactive wallet is "wallet-not-ready" even when the (now parallel) fee read fails, as before.
  assert.equal((await setup({ account: null, feeThrows: true }).api.walletUsdcState()).code, "wallet-not-ready");
  assert.equal((await setup({ feeThrows: true }).api.walletUsdcState()).code, "unavailable");
  assert.equal((await setup({ accountThrows: true }).api.walletUsdcState()).code, "unavailable");
});

test("Receive reads the account and its USDC state side by side in one action", async () => {
  const hold = gate();
  const h = setup({ hold });
  const pending = h.api.receiveWalletState(owner);
  for (let index = 0; index < 10; index++) await Promise.resolve();
  assert.ok(h.started.includes("details") && h.started.includes("account"), "the USDC reads do not wait for the account details");
  hold.release();
  const { details, usdc: state } = await pending;
  assert.equal(details.ok, true); assert.equal(state?.ok, true); assert.equal(state?.address, wallet);
  const none = await setup({ details: { ok: true, account: { ownerId: owner, address: null, handle: null, identityUnavailable: false } } }).api.receiveWalletState(owner);
  assert.equal(none.usdc, null, "no wallet, no USDC state");
  const changed = await setup({ details: { ok: false, code: "account_changed" } }).api.receiveWalletState(owner);
  assert.deepEqual({ ...changed.details }, { ok: false, code: "account_changed" }); assert.equal(changed.usdc, null);
});
