/**
 * Compare the actual v4.2 server-action ScVals with Soroban's generated spec.
 * This only builds local XDR; it performs no RPC reads, signing or submission.
 * Run from web/: node --experimental-strip-types scripts/verify-arisan-v42-abi.mts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";
import * as money from "../lib/money.ts";
import * as feePolicy from "../lib/arisan-funding-fees.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const stdout = execFileSync(process.env.CARGO_BIN ?? "cargo", [
  "test", "--lib", "--locked", "-p", "arisan-rooms", "v42_generated_abi", "--", "--nocapture",
], { cwd: repoRoot, encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
const hex = stdout.match(/ARISAN_V42_SPEC_HEX=([0-9a-f]+)/)?.[1];
assert.ok(hex, "The passing Rust spec test must emit Soroban's generated v4.2 ABI.");
const spec = new sdk.contract.Spec(Buffer.from(hex, "hex"));

const sourcePath = new URL("../app/actions.ts", import.meta.url);
const source = ts.createSourceFile("actions.ts", readFileSync(sourcePath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const selected = new Set(["arisanSignDrawV42", "arisanDrawV42", "arisanReleaseFundV42", "arisanCloseStalledV42"]);
const declarations = source.statements.filter((statement): statement is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(statement) && !!statement.name && selected.has(statement.name.text));
assert.equal(new Set(declarations.map(value => value.name!.text)).size, selected.size,
  "All production v4.2 transaction actions must be present.");
const printer = ts.createPrinter();
const extracted = declarations.map(value => printer.printNode(ts.EmitHint.Unspecified, value, source)).join("\n");
const actionCode = ts.transpileModule(extracted, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load<T>(code: string, dependencies: Record<string, unknown>, globals: Record<string, unknown>): T {
  const sandboxModule = { exports: {} as T };
  const execute = new Function("module", "exports", "require", "Buffer", "process", "console", ...Object.keys(globals), code);
  execute(sandboxModule, sandboxModule.exports,
    (name: string) => {
      assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
      return dependencies[name];
    }, Buffer, { env: {} }, console, ...Object.values(globals));
  return sandboxModule.exports;
}
const stellar = load<{ sc: Record<string, (value: never) => sdk.xdr.ScVal>; CONTRACTS: { tokenXlmSac: string } }>(
  ts.transpileModule(readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  {
    "@stellar/stellar-sdk": sdk,
    "@/lib/money": money,
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/arisan-funding-fees": feePolicy,
    "@/lib/server/walletReadiness": {},
  }, {});

const contractId = sdk.StrKey.encodeContract(Buffer.alloc(32, 78));
const roomId = 77;
const signer = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 31)).publicKey();
const secondSigner = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 32)).publicKey();
const winner = sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32, 33)).publicKey();
const commitment = Buffer.alloc(32, 91);
const secrets = [Buffer.alloc(32, 92), Buffer.alloc(32, 93)];
const hash = "a".repeat(64);
const calls: { method: string; args: sdk.xdr.ScVal[] }[] = [];
const reads: { method: string; args: sdk.xdr.ScVal[] }[] = [];
const secretOps = { created: 0, read: 0, cleared: 0 };
const state = { version: 2, round: 3, signers: [signer, secondSigner], required_signatures: 2, held: false };
const signState = { ...state, signers: [secondSigner] };
const secretApi = {
  getOrCreateV42DrawSecret: async () => { secretOps.created++; return { commitment, secret: secrets[0] }; },
  readV42DrawSecret: async ({ signer: address }: { signer: string }) => {
    secretOps.read++;
    const index = address === signer ? 0 : address === secondSigner ? 1 : -1;
    return index < 0 ? null : { commitment, secret: secrets[index] };
  },
  clearV42DrawSecrets: async () => { secretOps.cleared++; },
};
const actions = load<Record<string, (...args: unknown[]) => Promise<Record<string, unknown>>>>(actionCode,
  { "@/lib/server/arisanV42DrawSecrets": secretApi }, {
    StrKey: sdk.StrKey,
    xdr: sdk.xdr,
    sc: stellar.sc,
    CONTRACTS: stellar.CONTRACTS,
    FRIENDS: [],
    isLocalPreview: false,
    validArisanRoomId: (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 0xffff_ffff,
    arisanV42ContractId: (requested?: string) => requested === contractId ? contractId : null,
    arisanSavedSigner: async () => ({ ok: true, signer: { publicKey: signer, secret: "ISOLATED_TEST_KEY", demo: false } }),
    readContract: async (_contract: string, method: string, args: sdk.xdr.ScVal[] = []) => {
      reads.push({ method, args });
      return method === "v42_draw_state" ? reads.length === 1 ? signState : state : null;
    },
    invokeAs: async (_secret: string, _contract: string, method: string, args: sdk.xdr.ScVal[]) => {
      calls.push({ method, args });
      return { ok: true, hash, value: method === "draw_v42" || method === "release_fund_v42" ? winner : null };
    },
    txLink: (value: string) => `https://stellar.expert/explorer/testnet/tx/${value}`,
    arisanLabelOf: () => "QA member",
    arisanUnavailable: () => ({ ok: false, error: "unavailable" }),
    arisanTransactionFailure: () => ({ ok: false, error: "not confirmed" }),
  });

const signed = await actions.arisanSignDrawV42(roomId, contractId);
assert.equal(signed.ok, true);
const drawn = await actions.arisanDrawV42(roomId, contractId);
assert.equal(drawn.ok, true);
const released = await actions.arisanReleaseFundV42(roomId, contractId);
assert.equal(released.ok, true);
const closed = await actions.arisanCloseStalledV42(roomId, contractId);
assert.equal(closed.ok, true);

function assertArgs(method: string, actual: sdk.xdr.ScVal[], native: Record<string, unknown>) {
  const expected = spec.funcArgsToScVals(method, native);
  assert.equal(actual.length, expected.length, `${method} argument count`);
  assert.deepEqual(Array.from(actual, value => value.toXDR("base64")), expected.map(value => value.toXDR("base64")), method);
}
assert.deepEqual(calls.map(value => value.method), ["sign_draw_v42", "draw_v42", "release_fund_v42", "emergency_dissolve"]);
assertArgs("sign_draw_v42", calls[0].args, { room_id: roomId, signer, commitment });
assertArgs("draw_v42", calls[1].args, { room_id: roomId, caller: signer, secrets });
assertArgs("release_fund_v42", calls[2].args, { room_id: roomId, caller: signer });
assertArgs("emergency_dissolve", calls[3].args, { room_id: roomId, caller: signer });
assert.equal(reads.length, 3);
for (const read of reads) assertArgs("v42_draw_state", read.args, { room_id: roomId });
assert.deepEqual(secretOps, { created: 1, read: 2, cleared: 2 });

// The contract getter's receipt type must decode through the SDK fields the app
// reads. This checks public receipt layout without invoking a live RPC.
const receiptOutput = spec.getFunc("v42_draw_receipt").outputs()[0];
const receiptType = receiptOutput.switch().name === "scSpecTypeResult" ? receiptOutput.result().okType() : receiptOutput;
const receipt = {
  version: 1, round: 3, winner, signers: [signer, secondSigner], secrets,
  selected_index: 1, eligible_count: 4, eligible_hash: Buffer.alloc(32, 94),
  entropy_hash: Buffer.alloc(32, 95), drawn_at: 1_800_000_000,
  window_closes_at: 1_800_604_800, recovery_mode: false,
};
const decodedReceipt = sdk.scValToNative(spec.nativeToScVal(receipt, receiptType)) as Record<string, unknown>;
assert.equal(decodedReceipt.round, 3);
assert.equal(decodedReceipt.winner, winner);
assert.equal(decodedReceipt.selected_index, 1);
assert.deepEqual(decodedReceipt.signers, [signer, secondSigner]);
assert.equal((decodedReceipt.secrets as Uint8Array[]).length, 2);

console.log(JSON.stringify({ ok: true, checks: [
  "production Sign, Draw, Release and stalled-close action ScVals match Rust-generated ABI",
  "state read argument matches the Rust-generated getter ABI",
  "public v4.2 receipt layout decodes through the production Stellar SDK",
], rpcReads: 0, submittedTransactions: 0, secretsExposed: false }));
