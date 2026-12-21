import "server-only";
import { Address, BASE_FEE, Keypair, nativeToScVal, Networks, Operation, rpc, scValToNative, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { planContractTtl, TTL_EXTEND_TO, type ContractTtlMode, type TtlEntry } from "@/lib/contract-ttl-plan";
import { CONTRACTS, disasterV4Id, FRIENDBOT, RPC_URL } from "./stellar";
import { sendTelegram } from "./telegram";

// Contract TTL keeper (docs/operations/contract-ttl.md): reads the TTL of every instance, WASM code and on-chain
// enumerable data entry of the contracts below, and in `extend` mode restores and extends the ones the policy names.
// ExtendFootprintTTL and RestoreFootprint need no contract authority: the payer only pays rent and gains nothing.
// The payer is a fresh Friendbot account made for the run, so no secret is stored (the method of 7 and 16 Dec 2026).

type Tracked = { label: string; id: string | null; data?: "cause" | "vault" };
type Watched = { label: string; key: xdr.LedgerKey; required: boolean };
export type ContractTtlRun = {
  ok: boolean; mode: ContractTtlMode; latest: number; tracked: number; due: number;
  restored: number; extended: number; transactions: string[]; alerts: string[]; telegram: "sent" | "failed" | "not configured" | "skipped";
  /** The last read, for the local script's table. */
  entries: TtlEntry[];
};

/** Contracts a user write can still reach, 16 Dec 2026: live features, and archives that still hold money for refunds
 *  and releases. Cause v1, D5 and both Arisan deployments are archived on purpose (no campaign, rooms closed). */
function trackedContracts(): Tracked[] {
  return [
    { label: "Tip router", id: CONTRACTS.tipRouterUsdc },
    { label: "Username registry", id: CONTRACTS.usernameRegistry },
    { label: "Cause v2 · USDC", id: CONTRACTS.causeCampaignV3Usdc, data: "cause" },
    { label: "Cause v3 · USDC", id: CONTRACTS.causeCampaignV4Usdc, data: "cause" },
    { label: "Cause v5 · USDC", id: CONTRACTS.causeCampaignV5Usdc, data: "cause" },
    { label: "Disaster Vault · USDC", id: CONTRACTS.disasterV4Usdc, data: "vault" },
    { label: "Cause v2 · XLM", id: CONTRACTS.causeCampaignV2 },
    { label: "Disaster Vault · XLM", id: disasterV4Id() },
    { label: "D4 campaigns", id: CONTRACTS.donationCampaign },
  ];
}

const KEYS_PER_TX = 50;
/** One restore and two extends at most per run: a bigger backlog continues the next day. */
const MAX_TRANSACTIONS = 3;
const TIMEOUT_MS = 20_000;

const contractKey = (id: string, key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(id).toScAddress(), key, durability: xdr.ContractDataDurability.persistent,
}));
const variant = (name: string, ...args: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...args]);
const u64 = (value: number) => nativeToScVal(BigInt(value), { type: "u64" });

/** A username's two registry entries for a manual restore (scripts/contract-ttl.mts --username): Name(username) and
 *  Owner(its account). The owner is read from the Name entry, which the RPC still returns while archived. */
export async function usernameKeys(username: string): Promise<Watched[]> {
  const name = contractKey(CONTRACTS.usernameRegistry, variant("Name", nativeToScVal(username, { type: "string" })));
  const [entry] = (await new rpc.Server(RPC_URL, { timeout: TIMEOUT_MS }).getLedgerEntries(name)).entries;
  if (entry?.val.type !== "contractData") throw new Error(`@${username} is not in the username registry`);
  const owner = String(scValToNative(entry.val.contractData.val));
  return [
    { label: `@${username} name`, key: name, required: false },
    { label: `@${username} owner`, key: contractKey(CONTRACTS.usernameRegistry, variant("Owner", new Address(owner).toScVal())), required: false },
  ];
}

async function entriesByKey(server: rpc.Server, keys: xdr.LedgerKey[]): Promise<Map<string, rpc.Api.LedgerEntryResult>> {
  const found = new Map<string, rpc.Api.LedgerEntryResult>();
  for (let i = 0; i < keys.length; i += 100)
    for (const entry of (await server.getLedgerEntries(...keys.slice(i, i + 100))).entries) found.set(entry.key.toXDR("base64"), entry);
  return found;
}

function nextId(storage: readonly { key: xdr.ScVal; val: xdr.ScVal }[] | null | undefined): number {
  for (const item of storage ?? []) {
    const name = scValToNative(item.key);
    if (Array.isArray(name) && name.length === 1 && name[0] === "NextId") return Number(scValToNative(item.val));
  }
  return 1;
}

/** Instance, code and enumerable data keys of the tracked contracts, deduplicated (Cause v2 · XLM and · USDC share
 *  one WASM, as do both vaults), plus `extra` keys. Archived instances still return their storage, so NextId reads. */
async function watchedKeys(server: rpc.Server, extra: Watched[]): Promise<Watched[]> {
  const contracts = trackedContracts().filter((contract): contract is Tracked & { id: string } => typeof contract.id === "string");
  const instanceKeys = contracts.map(contract => contractKey(contract.id, xdr.ScVal.scvLedgerKeyContractInstance()));
  const instances = await entriesByKey(server, instanceKeys);
  const watched = new Map<string, Watched>();
  const add = (label: string, key: xdr.LedgerKey, required: boolean) => {
    const id = key.toXDR("base64"), seen = watched.get(id);
    if (seen) seen.label += ` + ${label}`;
    else watched.set(id, { label, key, required });
  };
  contracts.forEach((contract, index) => {
    add(`${contract.label} instance`, instanceKeys[index], true);
    const data = instances.get(instanceKeys[index].toXDR("base64"))?.val;
    if (data?.type !== "contractData" || data.contractData.val.type !== "scvContractInstance") return;
    const value = data.contractData.val.instance;
    if (value.executable.type === "contractExecutableWasm")
      add(`${contract.label} code`, xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(value.executable.wasmHash.toBytes()) })), true);
    const next = nextId(value.storage);
    if (contract.data === "cause") for (let id = 1; id < next; id++) add(`${contract.label} campaign ${id}`, contractKey(contract.id, variant("Campaign", u64(id))), false);
    if (contract.data === "vault") {
      add(`${contract.label} spends`, contractKey(contract.id, variant("Spends")), false);
      for (let id = 1; id < next; id++) add(`${contract.label} proposal ${id}`, contractKey(contract.id, variant("Proposal", u64(id))), false);
    }
  });
  for (const item of extra) add(item.label, item.key, item.required);
  return [...watched.values()];
}

async function readTtl(server: rpc.Server, watched: Watched[]): Promise<{ latest: number; entries: TtlEntry[] }> {
  const found = await entriesByKey(server, watched.map(item => item.key));
  const latest = (await server.getLatestLedger()).sequence;
  return { latest, entries: watched.map(item => {
    const key = item.key.toXDR("base64");
    return { label: item.label, key, liveUntil: found.get(key)?.liveUntilLedgerSeq ?? null, required: item.required };
  }) };
}

async function friendbotPayer(server: rpc.Server): Promise<Keypair> {
  const payer = Keypair.random();
  const response = await fetch(`${FRIENDBOT}/?addr=${payer.publicKey()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Friendbot answered HTTP ${response.status}`);
  for (let attempt = 0; attempt < 10; attempt++) {
    try { await server.getAccount(payer.publicKey()); return payer; }
    catch { await new Promise(done => setTimeout(done, 1_000)); }
  }
  throw new Error("The Friendbot payer did not appear on the RPC");
}

async function submit(server: rpc.Server, payer: Keypair, operation: xdr.Operation, keys: xdr.LedgerKey[], restore: boolean): Promise<string> {
  const data = restore ? new SorobanDataBuilder().setReadWrite(keys) : new SorobanDataBuilder().setReadOnly(keys);
  const built = new TransactionBuilder(await server.getAccount(payer.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(operation).setSorobanData(data.build()).setTimeout(60).build();
  const prepared = await server.prepareTransaction(built);
  prepared.sign(payer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`${restore ? "Restore" : "Extend"} was not accepted (${sent.status})`);
  const result = await server.pollTransaction(sent.hash, { attempts: 20 });
  if (result.status !== "SUCCESS") throw new Error(`${restore ? "Restore" : "Extend"} ${sent.hash.slice(0, 8)}… ended ${result.status}`);
  return sent.hash;
}

const chunks = <T,>(items: T[]) => Array.from({ length: Math.ceil(items.length / KEYS_PER_TX) }, (_, i) => items.slice(i * KEYS_PER_TX, (i + 1) * KEYS_PER_TX));
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One keeper run. `extend` restores archived entries, then extends every due entry to TTL_EXTEND_TO, and reads back.
 *  Never throws: a failure becomes an alert, sent to the team's Telegram when `notify` is on. */
export async function runContractTtlKeeper(options: { mode: ContractTtlMode; extra?: Watched[]; notify?: boolean }): Promise<ContractTtlRun> {
  const server = new rpc.Server(RPC_URL, { timeout: TIMEOUT_MS });
  const run: ContractTtlRun = { ok: false, mode: options.mode, latest: 0, tracked: 0, due: 0, restored: 0, extended: 0, transactions: [], alerts: [], telegram: "skipped", entries: [] };
  try {
    const watched = await watchedKeys(server, options.extra ?? []);
    const before = await readTtl(server, watched);
    const plan = planContractTtl(before.entries, before.latest);
    Object.assign(run, { latest: before.latest, tracked: watched.length, due: plan.extend.length, entries: before.entries });
    run.alerts = plan.alerts;
    if (options.mode === "extend" && plan.extend.length) {
      const byKey = new Map(watched.map(item => [item.key.toXDR("base64"), item.key]));
      const keys = (entries: TtlEntry[]) => entries.map(entry => byKey.get(entry.key)!);
      const steps = [
        ...chunks(keys(plan.restore)).map(batch => ({ batch, restore: true })),
        ...chunks(keys(plan.extend)).map(batch => ({ batch, restore: false })),
      ].slice(0, MAX_TRANSACTIONS);
      let failure: string | null = null;
      try {
        const payer = await friendbotPayer(server);
        for (const step of steps) {
          const operation = step.restore ? Operation.restoreFootprint({}) : Operation.extendFootprintTtl({ extendTo: TTL_EXTEND_TO });
          run.transactions.push(await submit(server, payer, operation, step.batch, step.restore));
          if (step.restore) run.restored += step.batch.length; else run.extended += step.batch.length;
        }
      } catch (error) {
        failure = `The keeper could not finish: ${error instanceof Error ? error.message : "unknown error"}`;
      }
      const after = await readTtl(server, watched);
      const left = planContractTtl(after.entries, after.latest);
      Object.assign(run, { latest: after.latest, due: left.extend.length, entries: after.entries });
      run.alerts = failure ? [failure, ...left.alerts] : left.alerts;
    }
  } catch (error) {
    run.alerts = [`The keeper could not read the ledger: ${error instanceof Error ? error.message : "unknown error"}`];
  }
  run.ok = run.alerts.length === 0;
  if (!run.ok && options.notify) {
    const hint = options.mode === "report"
      ? "Keeper mode is report: nothing was extended. Set CONTRACT_TTL_KEEPER_MODE=extend or run the steps in docs/operations/contract-ttl.md."
      : "Every Salapi contract re-extends itself in the user's own transaction below 100,000 ledgers, which the fee sponsor refuses.";
    const message = [`<b>Contract TTL</b> · ${run.alerts.length} to look at`, ...run.alerts.slice(0, 20).map(alert => `• ${escapeHtml(alert)}`), escapeHtml(hint)].join("\n");
    const result = await sendTelegram(message);
    run.telegram = !result.configured ? "not configured" : result.ok ? "sent" : "failed";
  }
  return run;
}
