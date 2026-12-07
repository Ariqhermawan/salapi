// Unpauses the USDC Disaster Vault (`usdc-v4`, DESIGN §3.5) without a guardian signing in to the app.
//
// The three guardians are custodial Salapi accounts whose passwords nobody on the team holds. This script runs the
// app's own guardian actions (app/disaster-v4-actions.ts: the same Propose → Approve → Execute the Guardian controls
// call), with the request-bound identity replaced by each guardian's custodial wallet, as the cause seed does for its
// organizers (scripts/seed/identity.ts). Membership, vault key and contract controls are checked by the app code.
//
// The contract does not count the proposer as an approval, so an unpause is four transactions:
// guardian A proposes `Unpause`, A approves, B approves (ready at once: controls have no timelock), A executes.
// Every run reads the chain first and resumes an open Unpause proposal of the current epoch instead of proposing again.
//
// Dry run (default): reads only. With the server env it also proves both custodial keys open to the guardian wallets.
//   node --env-file=.env.local --experimental-strip-types scripts/vault-usdc-unpause.mts
// Execute (the operator, with WALLET_ENC_KEY in the env; never an agent session):
//   node --env-file=.env.local --experimental-strip-types scripts/vault-usdc-unpause.mts --execute
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as StellarModule from "../lib/server/stellar.ts";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import { createSeedIdentity } from "./seed/identity.ts";
import { WEB_ROOT, assertTestnet, resolveOrganizer, type ResolvedOrganizer } from "./seed-cause-v2.mts";

type Stellar = typeof StellarModule;
export const VAULT_KEY = "usdc-v4";
/** Guardian A proposes, approves and executes; guardian B approves. Any two of the three signers work. */
export const DEFAULT_GUARDIANS = Object.freeze(["qa_dini_d6ed4b", "qa_carlo_818aa1"] as const);
export const EXECUTE_ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "WALLET_ENC_KEY"] as const;
const USERNAME = /^[a-z0-9_]{3,32}$/;

export type UnpauseOptions = { execute: boolean; guardians: [string, string] };
export type ProposalView = { id: bigint; proposer: string; action: unknown; approvals: string[]; executed: boolean; epoch: bigint };
export type Step = { kind: "propose"; guardian: 0 } | { kind: "approve"; guardian: 0 | 1 } | { kind: "execute"; guardian: 0 };

export function parseUnpauseArgs(argv: string[]): UnpauseOptions | "help" {
  let execute = false;
  let guardians: [string, string] = [DEFAULT_GUARDIANS[0], DEFAULT_GUARDIANS[1]];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return "help";
    if (arg === "--execute") { execute = true; continue; }
    if (arg === "--guardians") {
      const names = (argv[++index] ?? "").split(",").map(name => name.trim().replace(/^@/, ""));
      if (names.length !== 2 || !names.every(name => USERNAME.test(name)) || names[0] === names[1])
        throw new Error("--guardians takes two distinct usernames, for example --guardians qa_dini_d6ed4b,qa_carlo_818aa1");
      guardians = [names[0], names[1]];
      continue;
    }
    throw new Error(`Unknown argument ${arg}. Use --help.`);
  }
  return { execute, guardians };
}

export function proposalView(raw: unknown): ProposalView {
  const p = raw as Partial<ProposalView> | null;
  if (!p || typeof p.id !== "bigint" || typeof p.proposer !== "string" || !Array.isArray(p.approvals)
    || !p.approvals.every(who => typeof who === "string") || typeof p.executed !== "boolean" || typeof p.epoch !== "bigint")
    throw new Error("The vault returned a proposal this script cannot read. Nothing was done.");
  return { id: p.id, proposer: p.proposer, action: p.action, approvals: p.approvals, executed: p.executed, epoch: p.epoch };
}

const isUnpause = (action: unknown) => Array.isArray(action) && action.length === 1 && action[0] === "Unpause";

/** The newest open Unpause proposal of this epoch (older epochs are stale: the contract refuses them). */
export function openUnpause(proposals: readonly ProposalView[], epoch: bigint): ProposalView | null {
  return [...proposals].sort((a, b) => (a.id < b.id ? 1 : -1))
    .find(p => isUnpause(p.action) && !p.executed && p.epoch === epoch) ?? null;
}

/** What is left to do, read from the chain: nothing when unpaused; otherwise propose (if needed), approvals up to two, execute. */
export function planUnpause(paused: boolean, open: ProposalView | null, guardians: readonly [string, string]): Step[] {
  if (!paused) return [];
  const steps: Step[] = open ? [] : [{ kind: "propose", guardian: 0 }];
  let approvals = open?.approvals.length ?? 0;
  for (const guardian of [0, 1] as const) {
    if (approvals >= 2) break;
    if (open?.approvals.includes(guardians[guardian])) continue;
    steps.push({ kind: "approve", guardian });
    approvals += 1;
  }
  if (approvals < 2) throw new Error("Two approvals cannot be reached with these guardians. Nothing was done.");
  steps.push({ kind: "execute", guardian: 0 });
  return steps;
}

type VaultDeployments = { vaultDeploymentForAction(key: unknown): { key: string; contractId: string | null; asset: string } };
type Pool = { disasterV4Deployment(vault: unknown): Promise<{ id: string; cfg: { signers: string[]; token: string } }> };
type ActionResult = { ok: true; hash: string; link: string } | { ok: false; error: string; pending?: true; hash?: string; link?: string };
type GuardianActions = {
  disasterV4Control(action: "Unpause", vaultKey: unknown): Promise<ActionResult>;
  disasterV4Approve(id: string, vaultKey: unknown): Promise<ActionResult>;
  disasterV4Execute(id: string, vaultKey: unknown): Promise<ActionResult>;
};

async function readVault(stellar: Stellar, contractId: string) {
  const status = await stellar.readContract(contractId, "status") as { paused?: unknown; epoch?: unknown } | null;
  if (typeof status?.paused !== "boolean" || typeof status.epoch !== "bigint") throw new Error("The vault status could not be read. Nothing was done.");
  const raw = await stellar.readContract(contractId, "proposals", [stellar.sc.u64(0n), stellar.sc.u32(20)]);
  if (!Array.isArray(raw)) throw new Error("The vault proposals could not be read. Nothing was done.");
  const proposals = raw.map(proposalView);
  return { paused: status.paused, epoch: status.epoch, proposals, open: openUnpause(proposals, status.epoch) };
}

export function custodyFrom(loader: ReturnType<typeof createAppModuleLoader>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = loader.load<{ createSupabaseAdmin(): any }>("lib/supabase/admin").createSupabaseAdmin();
  const walletCrypto = loader.load<{ decryptSecret(blob: string): string }>("lib/server/walletCrypto");
  const photos = loader.load<{ accountPhotoSource(user: unknown): { kind: string } }>("lib/account-photo");
  return { admin, decryptSecret: (blob: string) => walletCrypto.decryptSecret(blob), photoSource: (user: unknown) => photos.accountPhotoSource(user) };
}

/** An app module (e.g. "app/disaster-v4-actions") whose request identity is this account's custodial wallet. */
export function appModuleAs<T>(account: ResolvedOrganizer, spec: string): T {
  const signer = account.signer ?? (async () => { throw new Error("Dry run never signs."); });
  const identity = createSeedIdentity({ ownerId: account.ownerId, address: account.address, username: account.username }, signer);
  return createAppModuleLoader(WEB_ROOT, identity.overrides).load<T>(spec);
}
/** The app's guardian actions, signed by one guardian's custodial wallet. */
const actionsAs = (guardian: ResolvedOrganizer) => appModuleAs<GuardianActions>(guardian, "app/disaster-v4-actions");

const describe = (step: Step, names: readonly [string, string], id: string) =>
  step.kind === "propose" ? `@${names[0]} proposes Unpause`
    : step.kind === "approve" ? `@${names[step.guardian]} approves proposal #${id}`
      : `@${names[0]} executes proposal #${id}`;

export async function main(argv = process.argv.slice(2)) {
  const options = parseUnpauseArgs(argv);
  if (options === "help") { console.log(HELP); return true; }
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const vault = base.load<VaultDeployments>("lib/server/vaultDeployments").vaultDeploymentForAction(VAULT_KEY);
  if (vault.asset !== "USDC") throw new Error(`${VAULT_KEY} is not the USDC vault. Nothing was done.`);
  // The app's own check: version 4, three signers, the pinned USDC token, cap and timelock.
  const { id: contractId, cfg } = await base.load<Pool>("lib/server/disasterV4Pool").disasterV4Deployment(vault);
  const before = await readVault(stellar, contractId);
  console.log(`USDC vault ${contractId}: ${before.paused ? "paused" : "not paused"}, epoch ${before.epoch}, ` +
    `${before.proposals.length} proposal(s)${before.open ? `, open Unpause #${before.open.id} with ${before.open.approvals.length} approval(s)` : ""}.`);
  if (!before.paused) { console.log("Already unpaused. Nothing to do."); return true; }

  const envSet = EXECUTE_ENV.every(name => process.env[name]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  if (options.execute && !envSet) throw new Error(`--execute needs ${EXECUTE_ENV.join(", ")} in the env. Nothing was done.`);
  const custody = envSet ? custodyFrom(base) : null;
  const guardians = await Promise.all(options.guardians.map(name => resolveOrganizer(stellar, name, custody))) as [ResolvedOrganizer, ResolvedOrganizer];
  for (const guardian of guardians) {
    if (!cfg.signers.includes(guardian.address)) throw new Error(`@${guardian.username} (${guardian.address}) is not a signer of the USDC vault. Nothing was done.`);
    console.log(`Guardian @${guardian.username} ${guardian.address}: signer, custody ${guardian.custody}.`);
  }
  const wallets = [guardians[0].address, guardians[1].address] as const;
  const steps = planUnpause(before.paused, before.open, wallets);

  if (!options.execute) {
    // The module graph the execute run signs through loads here, so a missing override fails now, not mid-way.
    actionsAs(guardians[0]);
    if (!before.open) {
      // The SDK instance the app modules use (CommonJS), so the ScVal is one its XDR writer accepts.
      const sdk = createRequire(resolve(WEB_ROOT, "package.json"))("@stellar/stellar-sdk") as typeof import("@stellar/stellar-sdk");
      const action = sdk.xdr.ScVal.scvVec([sdk.nativeToScVal("Unpause", { type: "symbol" })]);
      const prepared = await stellar.prepareContractCallAs(wallets[0], contractId, "propose", [stellar.sc.addr(wallets[0]), action]);
      console.log(`Simulated: @${guardians[0].username} propose(Unpause) is accepted by the contract (fee ${prepared.feeStroops} stroops).`);
    }
    console.log(`Dry run. ${steps.length} transaction(s) to sign:`);
    steps.forEach((step, index) => console.log(`  ${index + 1}. ${describe(step, options.guardians, before.open ? String(before.open.id) : "<new>")}`));
    if (!envSet) console.log(`Custody not checked: ${EXECUTE_ENV.join(", ")} not set.`);
    console.log("Nothing was signed. Re-run with --execute to submit.");
    return true;
  }

  const actions = [actionsAs(guardians[0]), actionsAs(guardians[1])] as const;
  let open = before.open;
  for (const step of steps) {
    const label = describe(step, options.guardians, open ? String(open.id) : "<new>");
    const result = step.kind === "propose" ? await actions[0].disasterV4Control("Unpause", VAULT_KEY)
      : step.kind === "approve" ? await actions[step.guardian].disasterV4Approve(String(open!.id), VAULT_KEY)
        : await actions[0].disasterV4Execute(String(open!.id), VAULT_KEY);
    if (!result.ok) {
      if (result.pending) {
        console.error(`${label}: submitted but not confirmed yet (${result.link}). Check that hash before running again; nothing else was sent.`);
      } else console.error(`${label}: refused: ${result.error}. Nothing else was sent.`);
      return false;
    }
    console.log(`${label}: confirmed ${result.link}`);
    const now = await readVault(stellar, contractId);
    if (step.kind === "propose") {
      open = now.open;
      if (!open || open.proposer !== wallets[0]) throw new Error("The new Unpause proposal is not visible on chain yet. Re-run to resume; it will not propose again.");
    } else if (step.kind === "approve") open = now.open ?? open;
    else if (now.paused) throw new Error("Execute confirmed but the vault still reads paused. Re-run to check.");
  }
  const after = await readVault(stellar, contractId);
  console.log(after.paused ? "The vault still reads paused." : `Unpaused. Epoch ${after.epoch}.`);
  return !after.paused;
}

const HELP = `Unpause the USDC Disaster Vault (${VAULT_KEY}) through the app's guardian actions.
  --guardians a,b   two signer usernames (default ${DEFAULT_GUARDIANS.join(",")}); a proposes and executes, both approve
  --execute         submit (needs ${EXECUTE_ENV.join(", ")}); without it, a read-only dry run`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(ok => { if (!ok) process.exitCode = 1; }, error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
