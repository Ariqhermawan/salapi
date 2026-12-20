/** Read-only checks for the USDC Cause v2 and Vault v4 deployments (runbook §3.1-3.4).
 * Simulations, RPC getLedgerEntries and Horizon GETs on Stellar Testnet only:
 * nothing is signed or submitted, no key or secret is read, and no app
 * configuration is touched. The latest ledger comes from Horizon, because
 * rpc.getLatestLedger() cannot decode current Testnet headers on SDK 15.1.
 * --predeploy reads the STELLAR_SOURCE alias name only to validate it, never prints it.
 * Run from web/: node --experimental-strip-types scripts/verify-usdc-deployments.mts --help
 */
import {
  Account, Address, BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import {
  CAUSE_V2_WASM_HASH, MIN_ATTESTOR_XLM_STROOPS, TESTNET_HORIZON_URL, TESTNET_PASSPHRASE, TESTNET_RPC_URL,
  USDC_DECIMALS, USDC_ISSUER, USDC_SAC, VAULT_V4_WASM_HASH, VERIFY_USAGE,
  accountExistsCheck, attestorAccount, causeChecks, codeTtlCheck, derivedUsdcSac, equalCheck, formatCheck,
  fundedAccountCheck, issuerFlagChecks, pairingCheck, parseVerifyArgs, readCheck, sourceAliasError, summarize,
  trustlineCheck, vaultChecks, verifyExpectations,
  type Check, type InstanceRead, type Read,
} from "./usdc-deploy-args.mts";

const parsed = parseVerifyArgs(process.argv.slice(2));
if (!parsed.ok) {
  for (const error of parsed.errors) console.error(`error: ${error}`);
  console.error("Nothing was read or deployed. Run with --help for usage.");
  process.exit(2);
}
const args = parsed.value;
if (args.help) {
  console.log(VERIFY_USAGE);
  process.exit(0);
}
if (args.mode === "predeploy-vault" || args.mode === "predeploy-cause") {
  const error = sourceAliasError(process.env.STELLAR_SOURCE);
  if (error) {
    console.error(`error: ${error}`);
    process.exit(2);
  }
}

const server = new rpc.Server(TESTNET_RPC_URL, { timeout: 20_000 });
const firstLine = (error: unknown) => String(error instanceof Error ? error.message : error).split("\n")[0].slice(0, 240);
const delay = (ms: number) => new Promise(done => setTimeout(done, ms));

async function attempt<T>(read: () => Promise<T>): Promise<Read<T>> {
  let last: unknown;
  for (let index = 0; index < 3; index++) {
    try { return { ok: true, value: await read() }; }
    catch (error) { last = error; if (index < 2) await delay(1500); }
  }
  return { ok: false, error: firstLine(last) };
}

/** Horizon GET. A 404 resolves to null (the account never existed); other statuses are errors. */
function horizon(path: string): Promise<Read<unknown | null>> {
  return attempt(async () => {
    const response = await fetch(`${TESTNET_HORIZON_URL}${path}`, {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Horizon answered HTTP ${response.status}`); }
    return await response.json() as unknown;
  });
}

const accounts = new Map<string, Promise<Read<unknown | null>>>();
function account(address: string) {
  if (!accounts.has(address)) accounts.set(address, horizon(`/accounts/${address}`));
  return accounts.get(address)!;
}

/** Read-only contract call: simulation with a throwaway source, never signed. */
function simulate(contractId: string, method: string, callArgs: xdr.ScVal[] = []): Promise<Read<unknown>> {
  return attempt(async () => {
    const source = new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), "0");
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(contractId).call(method, ...callArgs)).setTimeout(30).build();
    const result = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(result)) throw new Error(result.error);
    const retval = result.result?.retval;
    return retval ? scValToNative(retval) : null;
  });
}

/** Instance storage via getLedgerEntries: Cause v2 has no vault() or salapi() getter. */
function instance(contractId: string): Promise<Read<InstanceRead | null>> {
  return attempt(async () => {
    const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }));
    const response = await server.getLedgerEntries(key);
    const entry = response.entries[0];
    if (!entry) return null;
    if (entry.val.type !== "contractData" || entry.val.contractData.val.type !== "scvContractInstance")
      throw new Error("Unexpected contract instance ledger entry");
    const value = entry.val.contractData.val.instance;
    const executable = value.executable;
    const wasmHash = executable.type === "contractExecutableWasm" ? Buffer.from(executable.wasmHash.toBytes()).toString("hex") : null;
    const storage: Record<string, unknown> = {};
    for (const item of value.storage ?? []) {
      const name = scValToNative(item.key);
      const label = Array.isArray(name) && name.length === 1 && typeof name[0] === "string" ? name[0] : JSON.stringify(name);
      storage[label] = scValToNative(item.val);
    }
    return { wasmHash, liveUntil: entry.liveUntilLedgerSeq ?? null, storage };
  });
}

function codeLiveUntil(hash: string): Promise<Read<number | null>> {
  return attempt(async () => {
    const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
    const response = await server.getLedgerEntries(key);
    return response.entries[0]?.liveUntilLedgerSeq ?? null;
  });
}

const expected = verifyExpectations(args);
const checks: Check[] = [];
const add = (...items: Check[]) => {
  for (const item of items) { checks.push(item); console.log(formatCheck(item)); }
};

const title = {
  preflight: "Preflight (runbook §3.1)",
  "predeploy-vault": "Before deploying Disaster Vault v4 · USDC (runbook §3.2)",
  "predeploy-cause": "Before deploying Cause v2 · USDC (runbook §3.3)",
  verify: "Read-back of the USDC deployments (runbook §3.4)",
}[args.mode];
console.log(`${title} · Stellar Testnet · read-only, nothing is signed or submitted`);

// Network identity: RPC and Horizon must both be Testnet.
add(readCheck("RPC network passphrase is Testnet", await attempt(async () => (await server.getNetwork()).passphrase),
  value => equalCheck("RPC network passphrase is Testnet", value, TESTNET_PASSPHRASE)));
const root = await horizon("/");
add(readCheck("Horizon network passphrase is Testnet", root,
  value => equalCheck("Horizon network passphrase is Testnet", value && typeof value === "object" ? (value as Record<string, unknown>).network_passphrase : null, TESTNET_PASSPHRASE)));
const latestRead = await horizon("/ledgers?order=desc&limit=1");
const latestRecord = latestRead.ok && latestRead.value && typeof latestRead.value === "object"
  ? ((latestRead.value as { _embedded?: { records?: { sequence?: unknown; closed_at?: unknown }[] } })._embedded?.records?.[0] ?? null) : null;
const latest = typeof latestRecord?.sequence === "number" ? latestRecord.sequence : null;
add(latest === null
  ? { status: "FAIL", label: "Latest ledger (Horizon)", detail: latestRead.ok ? "unexpected response" : `could not read: ${latestRead.error}` }
  : { status: "INFO", label: "Latest ledger (Horizon)", detail: `${latest} closed ${String(latestRecord?.closed_at)}` });

// The USDC token itself.
add(equalCheck("Asset(USDC, issuer).contractId(TESTNET) == pinned USDC SAC", derivedUsdcSac(), USDC_SAC));
if (args.mode === "preflight" || args.mode === "verify")
  add(readCheck("USDC SAC decimals() == 7", await simulate(USDC_SAC, "decimals"), value => equalCheck("USDC SAC decimals() == 7", value, USDC_DECIMALS)));
add(...issuerFlagChecks(await account(USDC_ISSUER)));

// WASM code entries the new instances reuse.
const codeHashes = args.mode === "predeploy-vault" ? [["Vault v4", VAULT_V4_WASM_HASH]]
  : args.mode === "predeploy-cause" ? [["Cause v2", CAUSE_V2_WASM_HASH]]
  : args.mode === "verify" && !args.cause ? [["Vault v4", VAULT_V4_WASM_HASH]]
  : [["Vault v4", VAULT_V4_WASM_HASH], args.causeWasmHash ? ["Cause v3", args.causeWasmHash] : ["Cause v2", CAUSE_V2_WASM_HASH]];
for (const [name, hash] of codeHashes) {
  const label = `${name} WASM code entry is live`;
  add(latest === null ? { status: "FAIL", label, detail: "no latest ledger to compare with" } : codeTtlCheck(label, hash, await codeLiveUntil(hash), latest));
}

// Guardians must be real, existing accounts: a wrong one can never be replaced.
if (args.mode === "predeploy-vault")
  for (const [index, signer] of (args.signers ?? []).entries()) add(accountExistsCheck(`Guardian ${index + 1} account exists`, signer, await account(signer)));

// Salapi fee receiver and attestor.
if (args.feeReceiver)
  add(trustlineCheck("Fee receiver holds an authorized USDC trustline", args.feeReceiver, await account(args.feeReceiver)));
if (args.attestor) {
  const attestor = attestorAccount(args.attestor);
  add(fundedAccountCheck("Attestor account is funded", attestor, await account(attestor), MIN_ATTESTOR_XLM_STROOPS));
}

// The vault: before the cause deploy, its token and guardians decide where every vault fee goes and who governs it.
let vaultToken: string | null = null;
if (args.vault && expected.vault) {
  const [vaultInstance, version, config, status] = await Promise.all([
    instance(args.vault), simulate(args.vault, "version"), simulate(args.vault, "config"), simulate(args.vault, "status"),
  ]);
  const result = vaultChecks({ instance: vaultInstance, version, config, status }, expected.vault);
  add(...result.checks);
  vaultToken = result.token;
}

if (args.cause && expected.cause) {
  const [causeInstance, version, token, attestorKey] = await Promise.all([
    instance(args.cause), simulate(args.cause, "version"), simulate(args.cause, "token"), simulate(args.cause, "payout_attestation_key"),
  ]);
  const result = causeChecks({ instance: causeInstance, version, token, attestorKey }, expected.cause);
  add(...result.checks);
  if (result.salapi && result.salapi !== args.feeReceiver)
    add(trustlineCheck("Stored Salapi receiver holds an authorized USDC trustline", result.salapi, await account(result.salapi)));
  add(pairingCheck(vaultToken, result.token));
}

const total = summarize(checks);
console.log(`\nSummary: ${total.pass} PASS · ${total.fail} FAIL · ${total.warn} WARN · ${total.info} INFO`);
if (total.fail) {
  console.log(args.mode.startsWith("predeploy")
    ? "Refusing to deploy: fix every FAIL above first."
    : "Do not pin a deployment with any FAIL. Deploy a fresh instance with the right arguments instead.");
  process.exit(1);
}
