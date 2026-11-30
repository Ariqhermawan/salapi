// Explicit, isolated Testnet acceptance. All six keys are disposable, generated
// in memory, and never printed or persisted. This contract is not app config.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  Account, Address, BASE_FEE, Contract, Keypair, Networks, Operation,
  TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

assert.equal(process.env.DISASTER_V4_RUN_TESTNET_ACCEPTANCE, "1",
  "Set DISASTER_V4_RUN_TESTNET_ACCEPTANCE=1 to explicitly run this valueless Testnet acceptance.");

const server = new rpc.Server("https://soroban-testnet.stellar.org");
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET, "Refusing to run outside Stellar Testnet.");
const evidencePath = resolve(process.env.DISASTER_V4_EVIDENCE_PATH ?? "../docs/evidence/disaster-v4-testnet-acceptance.json");
const wasmPath = resolve("../target/wasm32v1-none/release/disaster_v4.wasm");
const wasm = readFileSync(wasmPath);
const wallets = Array.from({ length: 6 }, () => Keypair.random());
const [a, b, c, donor, first, second] = wallets;
const tokenId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const releaseId = `qa-v4-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
const entries: Record<string, unknown>[] = [];
const checks: Record<string, unknown>[] = [];
let contractId = "";
const stringify = (value: unknown) => JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item, 2);
function save() {
  const temp = `${evidencePath}.tmp`;
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(temp, stringify({
    network: "Stellar Testnet",
    evidenceOnly: true,
    note: "Fresh test contract with six disposable in-memory wallets. The two partner wallets are QA accounts, not NGOs. This does not configure salapi.app or prove independent custody, NGO identity, or real-world delivery.",
    contractId,
    releaseId,
    wasmSha256: createHash("sha256").update(wasm).digest("hex"),
    wallets: { guardians: [a, b, c].map(wallet => wallet.publicKey()), donor: donor.publicKey(), partners: [first, second].map(wallet => wallet.publicKey()) },
    checks,
    transactions: entries,
  }));
  renameSync(temp, evidencePath);
}

const delay = (ms: number) => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
const addr = (value: string) => new Address(value).toScVal();
const sym = (value: string) => nativeToScVal(value, { type: "symbol" });
const str = (value: string) => nativeToScVal(value, { type: "string" });
const u64 = (value: bigint) => nativeToScVal(value, { type: "u64" });
const i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });

for (const [index, wallet] of wallets.entries()) {
  let funded = false;
  for (let attempt = 0; attempt < 4 && !funded; attempt++) {
    const response = await fetch(`https://friendbot.stellar.org/?addr=${wallet.publicKey()}`);
    if (response.ok) funded = true;
    else { await response.text(); await delay(3000); }
  }
  assert(funded, `Could not fund disposable Testnet account ${index + 1}.`);
  console.log(`Funded disposable Testnet account ${index + 1}/6`);
}

async function transaction(label: string, who: Keypair, operation: xdr.Operation, rejectedCode?: number) {
  const source = await server.getAccount(who.publicKey());
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(operation).setTimeout(180).build();
  const simulation = await server.simulateTransaction(tx);
  if (rejectedCode !== undefined) {
    assert(rpc.Api.isSimulationError(simulation), `${label}: expected a rejected simulation.`);
    assert.match(simulation.error, new RegExp(`Error\\(Contract, #${rejectedCode}\\)`));
    entries.push({ label, kind: "simulation-rejection", expectedContractError: rejectedCode, error: simulation.error,
      ledger: simulation.latestLedger, unsignedEnvelopeXdr: tx.toXDR() });
    save();
    console.log(`PASS ${label} (simulation rejected #${rejectedCode}; not submitted)`);
    return null;
  }
  if (rpc.Api.isSimulationError(simulation)) throw new Error(`${label}: ${simulation.error}`);
  const prepared = rpc.assembleTransaction(tx, simulation).build();
  prepared.sign(who);
  const sent = await server.sendTransaction(prepared);
  assert.notEqual(sent.status, "ERROR", `${label}: transaction submission failed.`);
  let result = await server.getTransaction(sent.hash);
  for (let attempt = 0; attempt < 60 && result.status === "NOT_FOUND"; attempt++) {
    await delay(1500);
    result = await server.getTransaction(sent.hash);
  }
  assert.equal(result.status, "SUCCESS", `${label}: ${result.status}`);
  if (result.status !== "SUCCESS") throw new Error(`${label}: transaction did not confirm.`);
  entries.push({ label, kind: "transaction", hash: sent.hash, ledger: result.ledger,
    signer: who.publicKey(), envelopeXdr: prepared.toXDR(), resultXdr: result.resultXdr.toXDR("base64"),
    resultMetaXdr: result.resultMetaXdr.toXDR("base64") });
  save();
  console.log(`PASS ${label}: ${sent.hash}`);
  return result.returnValue ? scValToNative(result.returnValue) : null;
}

async function read(method: string, args: xdr.ScVal[] = [], id = contractId): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(a.publicKey(), "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(id).call(method, ...args)).setTimeout(60).build();
  const simulation = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulation)) throw new Error(`${method}: ${simulation.error}`);
  return simulation.result ? scValToNative(simulation.result.retval) : null;
}

async function invoke(label: string, who: Keypair, method: string, args: xdr.ScVal[], rejectedCode?: number) {
  return transaction(label, who, new Contract(contractId).call(method, ...args), rejectedCode);
}
async function propose(label: string, action: xdr.ScVal[]) {
  const result = await invoke(label, a, "propose", [addr(a.publicKey()), xdr.ScVal.scvVec(action)]);
  assert.equal(typeof result, "bigint");
  return result as bigint;
}
async function approve(label: string, who: Keypair, id: bigint) {
  await invoke(label, who, "approve", [addr(who.publicKey()), u64(id)]);
}
async function execute(label: string, id: bigint, rejectedCode?: number) {
  await invoke(label, c, "execute", [addr(c.publicKey()), u64(id)], rejectedCode);
}

const wasmHash = await transaction("upload_wasm", a, Operation.uploadContractWasm({ wasm }));
assert(wasmHash instanceof Uint8Array, "WASM upload did not return a contract code hash.");
const wasmHashBytes = Buffer.from(wasmHash);
assert.equal(wasmHashBytes.length, 32);
const constructorArgs = [xdr.ScVal.scvVec([a, b, c].map(wallet => addr(wallet.publicKey()))), addr(tokenId),
  nativeToScVal(2000, { type: "u32" }), nativeToScVal(20, { type: "u32" })];
const deployed = await transaction("deploy_with_atomic_constructor", a, Operation.createCustomContract({
  address: Address.fromString(a.publicKey()), wasmHash: wasmHashBytes, salt: randomBytes(32), constructorArgs,
}));
assert(deployed, "Contract deployment returned no contract ID.");
contractId = String(deployed);
save();
assert.equal(await read("version"), 4);
const config = await read("config") as { signers: string[]; token: string; cap_bps: number; timelock_ledgers: number };
assert.deepEqual(config.signers, [a, b, c].map(wallet => wallet.publicKey()));
assert.equal(config.token, tokenId);
assert.equal(config.cap_bps, 2000);
assert.equal(config.timelock_ledgers, 20);
assert.equal(await read("total"), 0n);
checks.push({ label: "deployed_configuration", version: 4, config });
save();

await invoke("contribute_1_xlm_while_paused", donor, "contribute", [addr(donor.publicKey()), i128(10_000_000n)]);
const unpause = await propose("propose_unpause", [sym("Unpause")]);
await approve("unpause_approval_guardian_1", a, unpause);
await approve("unpause_approval_guardian_2", b, unpause);
await execute("execute_unpause", unpause);

const assignAction = [sym("AssignPartners"), str(releaseId), addr(first.publicKey()), addr(second.publicKey())];
const assignmentProposal = await propose("propose_two_partner_wallets", assignAction);
await approve("assignment_approval_guardian_1", a, assignmentProposal);
await approve("assignment_approval_guardian_2", b, assignmentProposal);
await execute("execute_two_partner_assignment", assignmentProposal);
await invoke("unassigned_wallet_cannot_accept", donor, "accept_partner", [addr(donor.publicKey()), str(releaseId)], 21);
await invoke("partner_wallet_1_accepts", first, "accept_partner", [addr(first.publicKey()), str(releaseId)]);
await invoke("partner_wallet_2_accepts", second, "accept_partner", [addr(second.publicKey()), str(releaseId)]);
const assignment = await read("partner_assignment", [str(releaseId)]) as { first_accepted: boolean; second_accepted: boolean };
assert.equal(assignment.first_accepted, true);
assert.equal(assignment.second_accepted, true);
checks.push({ label: "both_partner_wallets_accepted", releaseId, assignment });
const [firstBalanceBefore, secondBalanceBefore] = await Promise.all([
  read("balance", [addr(first.publicKey())], tokenId), read("balance", [addr(second.publicKey())], tokenId),
]);
assert.equal(typeof firstBalanceBefore, "bigint");
assert.equal(typeof secondBalanceBefore, "bigint");
save();

const release = await invoke("propose_accepted_pair_release", a, "propose_release", [addr(a.publicKey()), str(releaseId)]);
assert.equal(typeof release, "bigint");
const proposalId = release as bigint;
await approve("release_approval_guardian_1", a, proposalId);
await approve("release_approval_guardian_2", b, proposalId);
const proposal = await read("proposal", [u64(proposalId)]) as { ready_ledger: number };
assert(Number.isSafeInteger(proposal.ready_ledger));
await execute("release_before_timelock_rejected", proposalId, 11);
let latestLedger = (await server.getHealth()).latestLedger;
for (let attempt = 0; latestLedger < proposal.ready_ledger && attempt < 40; attempt++) {
  console.log(`Waiting for required Testnet ledger ${proposal.ready_ledger}`);
  await delay(5000);
  latestLedger = (await server.getHealth()).latestLedger;
}
assert(latestLedger >= proposal.ready_ledger, `Testnet did not reach timelock ledger ${proposal.ready_ledger}.`);
await execute("execute_accepted_pair_release", proposalId);
const [poolAfter, totalAfter, firstBalance, secondBalance, released] = await Promise.all([
  read("status"), read("total"), read("balance", [addr(first.publicKey())], tokenId),
  read("balance", [addr(second.publicKey())], tokenId), read("was_released", [str(releaseId)]),
]);
assert.equal(totalAfter, 8_000_000n, "The one-XLM contribution should retain 0.8 XLM after a 20% payout.");
assert.equal(firstBalance, (firstBalanceBefore as bigint) + 1_000_000n);
assert.equal(secondBalance, (secondBalanceBefore as bigint) + 1_000_000n);
assert.equal(released, true);
checks.push({ label: "final_on_chain_state", proposalId, readyLedger: proposal.ready_ledger,
  pool: poolAfter, total: totalAfter, firstPartnerBalanceBefore: firstBalanceBefore, firstPartnerBalanceAfter: firstBalance,
  secondPartnerBalanceBefore: secondBalanceBefore, secondPartnerBalanceAfter: secondBalance, released });
save();
console.log(`DISASTER_V4_TESTNET_CONTRACT=${contractId}`);
console.log(`DISASTER_V4_TESTNET_PASS. Public receipt archive: ${evidencePath}`);
