// G3 steps (DESIGN §4) that the team cannot run through the app, because nobody can sign in to the accounts involved:
// the guardians and the simulation accounts are custodial wallets without a known password. Each step runs the app's
// own server action with the account's custodial wallet as the request identity, like vault-usdc-unpause.mts and the
// cause seed. Dry run by default; --execute signs. Every run reads the chain first and resumes where it stopped.
//
//   enable-usdc   --users a,b          Enable USDC (app/usdc-wallet-actions enableWalletUsdc) for each account.
//   vault-payout  --release-id <id> --partners a,b [--guardians g1,g2]
//                 USDC vault pair payout through app/disaster-v4-actions: guardian A proposes AssignPartners, A and B
//                 approve, A executes; each partner accepts; A proposes the release (20% of the balance), A and B
//                 approve, A executes after the 20-ledger timelock.
//
// Never: ratings, cause history or proof (CONTEXT.md "Rules that do not bend"). Testnet only.
//   node --env-file=.env.local --experimental-strip-types scripts/usdc-g3-steps.mts enable-usdc --users ekofirmanto,intanlestari
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as StellarModule from "../lib/server/stellar.ts";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import { WEB_ROOT, assertTestnet, resolveOrganizer, usdcTrustline, type ResolvedOrganizer } from "./seed-cause-v2.mts";
import { DEFAULT_GUARDIANS, EXECUTE_ENV, VAULT_KEY, appModuleAs, custodyFrom, proposalView, type ProposalView } from "./vault-usdc-unpause.mts";

type Stellar = typeof StellarModule;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const RELEASE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;

export type G3Options =
  | { command: "enable-usdc"; execute: boolean; users: string[] }
  | { command: "vault-payout"; execute: boolean; releaseId: string; partners: [string, string]; guardians: [string, string] };

function names(value: string | undefined, count: number | null, flag: string): string[] {
  const list = (value ?? "").split(",").map(name => name.trim().replace(/^@/, "")).filter(Boolean);
  if ((count !== null && list.length !== count) || !list.length || !list.every(name => USERNAME.test(name)) || new Set(list).size !== list.length)
    throw new Error(`${flag} takes ${count ?? "one or more"} distinct usernames, comma-separated.`);
  return list;
}

export function parseG3Args(argv: string[]): G3Options | "help" {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") return "help";
  if (command !== "enable-usdc" && command !== "vault-payout") throw new Error(`Unknown command ${command}. Use --help.`);
  let execute = false;
  let users: string[] | null = null;
  let partners: string[] | null = null;
  let guardians: string[] = [...DEFAULT_GUARDIANS];
  let releaseId: string | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === "--execute") execute = true;
    else if (arg === "--users" && command === "enable-usdc") users = names(rest[++index], null, "--users");
    else if (arg === "--partners" && command === "vault-payout") partners = names(rest[++index], 2, "--partners");
    else if (arg === "--guardians" && command === "vault-payout") guardians = names(rest[++index], 2, "--guardians");
    else if (arg === "--release-id" && command === "vault-payout") {
      releaseId = rest[++index] ?? "";
      if (!RELEASE_ID.test(releaseId)) throw new Error("--release-id: letters, digits and . _ : - only, up to 64 characters.");
    } else throw new Error(`Unknown argument ${arg} for ${command}. Use --help.`);
  }
  if (command === "enable-usdc") {
    if (!users) throw new Error("enable-usdc needs --users.");
    return { command, execute, users };
  }
  if (!partners || !releaseId) throw new Error("vault-payout needs --release-id and --partners.");
  if (partners.some(name => guardians.includes(name))) throw new Error("A guardian cannot also be a partner.");
  return { command, execute, releaseId, partners: [partners[0], partners[1]], guardians: [guardians[0], guardians[1]] };
}

// ── Vault payout: state read from the chain, and the steps left ───────────────────────────────────────────
export type Assignment = { first: string; second: string; first_accepted: boolean; second_accepted: boolean };
export type PayoutState = { ledger: number; epoch: bigint; balance: bigint; released: boolean; assignment: Assignment | null;
  assign: ProposalView | null; release: (ProposalView & { readyLedger: number | null }) | null };
export type PayoutStep =
  | { kind: "propose-assign" } | { kind: "approve-assign"; guardian: 0 | 1 } | { kind: "execute-assign" }
  | { kind: "accept"; partner: 0 | 1 }
  | { kind: "propose-release" } | { kind: "approve-release"; guardian: 0 | 1 } | { kind: "execute-release" };

const actionIs = (action: unknown, kind: string, releaseId: string) => Array.isArray(action) && action[0] === kind && action[1] === releaseId;

function approvalsUpToTwo(approvals: readonly string[], guardians: readonly [string, string], kind: "approve-assign" | "approve-release"): PayoutStep[] {
  const steps: PayoutStep[] = [];
  let count = approvals.length;
  for (const guardian of [0, 1] as const) {
    if (count >= 2) break;
    if (approvals.includes(guardians[guardian])) continue;
    steps.push({ kind, guardian });
    count += 1;
  }
  if (count < 2) throw new Error("Two approvals cannot be reached with these guardians. Nothing was done.");
  return steps;
}

/** The steps left, from the chain state. Partners and guardians are wallet addresses. */
export function planPayout(state: PayoutState, partners: readonly [string, string], guardians: readonly [string, string]): PayoutStep[] {
  if (state.released) return [];
  const steps: PayoutStep[] = [];
  let accepted: [boolean, boolean] = [false, false];
  if (state.assignment) {
    const { first, second } = state.assignment;
    if (first !== partners[0] || second !== partners[1])
      throw new Error(`This release id is already assigned to ${first} and ${second}, not these partners. Nothing was done.`);
    accepted = [state.assignment.first_accepted, state.assignment.second_accepted];
  } else {
    if (state.release) throw new Error("A release proposal exists without an assignment. Nothing was done.");
    if (!state.assign) steps.push({ kind: "propose-assign" });
    steps.push(...approvalsUpToTwo(state.assign?.approvals ?? [], guardians, "approve-assign"), { kind: "execute-assign" });
  }
  for (const partner of [0, 1] as const) if (!accepted[partner]) steps.push({ kind: "accept", partner });
  if (state.release?.executed) return steps;
  if (!state.release) steps.push({ kind: "propose-release" });
  steps.push(...approvalsUpToTwo(state.release?.approvals ?? [], guardians, "approve-release"), { kind: "execute-release" });
  return steps;
}

async function readPayout(stellar: Stellar, contractId: string, releaseId: string): Promise<PayoutState> {
  const status = await stellar.readContract(contractId, "status") as { ledger?: unknown; epoch?: unknown; balance?: unknown } | null;
  if (typeof status?.ledger !== "number" || typeof status.epoch !== "bigint" || typeof status.balance !== "bigint")
    throw new Error("The vault status could not be read. Nothing was done.");
  let assignment: Assignment | null = null;
  try { assignment = await stellar.readContract(contractId, "partner_assignment", [stellar.sc.str(releaseId)]) as Assignment; }
  catch (error) { if (!(error instanceof Error && /Error\(Contract,\s*#19\)/.test(error.message))) throw error; }
  const released = await stellar.readContract(contractId, "was_released", [stellar.sc.str(releaseId)]);
  if (typeof released !== "boolean") throw new Error("The vault release state could not be read. Nothing was done.");
  const raw = await stellar.readContract(contractId, "proposals", [stellar.sc.u64(0n), stellar.sc.u32(20)]);
  if (!Array.isArray(raw)) throw new Error("The vault proposals could not be read. Nothing was done.");
  const newestFirst = raw.map(item => ({ view: proposalView(item), ready: (item as { ready_ledger?: unknown }).ready_ledger }))
    .sort((a, b) => (a.view.id < b.view.id ? 1 : -1));
  const assign = newestFirst.find(p => actionIs(p.view.action, "AssignPartners", releaseId) && !p.view.executed && p.view.epoch === status.epoch)?.view ?? null;
  const release = newestFirst.find(p => actionIs(p.view.action, "Release", releaseId));
  return { ledger: status.ledger, epoch: status.epoch, balance: status.balance, released, assignment, assign,
    release: release ? { ...release.view, readyLedger: typeof release.ready === "number" ? release.ready : null } : null };
}

// ── Shared setup ───────────────────────────────────────────────────────────────────────────────────────
type ActionResult = { ok: true; hash: string; link: string } | { ok: false; error: string; pending?: true; link?: string };
type VaultActions = {
  disasterV4ProposeAssignment(releaseId: string, first: string, second: string, vaultKey: unknown): Promise<ActionResult>;
  disasterV4AcceptPartner(releaseId: string, vaultKey: unknown): Promise<ActionResult>;
  disasterV4ProposeRelease(releaseId: string, vaultKey: unknown): Promise<ActionResult>;
  disasterV4Approve(id: string, vaultKey: unknown): Promise<ActionResult>;
  disasterV4Execute(id: string, vaultKey: unknown): Promise<ActionResult>;
};
type WalletActions = { enableWalletUsdc(): Promise<{ ok: boolean; alreadyEnabled?: boolean; pending?: boolean; error?: string; hash?: string }> };

async function setup(execute: boolean) {
  const base = createAppModuleLoader(WEB_ROOT, {});
  const stellar = base.load<Stellar>("lib/server/stellar");
  await assertTestnet(stellar);
  const envSet = EXECUTE_ENV.every(name => process.env[name]?.trim()) && process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1";
  if (execute && !envSet) throw new Error(`--execute needs ${EXECUTE_ENV.join(", ")} in the env. Nothing was done.`);
  const custody = envSet ? custodyFrom(base) : null;
  const resolveAll = async (list: readonly string[]) => Promise.all(list.map(name => resolveOrganizer(stellar, name, custody)));
  return { base, stellar, envSet, resolveAll };
}

function report(label: string, result: ActionResult): boolean {
  if (result.ok) { console.log(`${label}: confirmed ${result.link}`); return true; }
  console.error(result.pending ? `${label}: submitted but not confirmed yet (${result.link}). Check it before running again.`
    : `${label}: refused: ${result.error}. Nothing else was sent.`);
  return false;
}

async function enableUsdc(options: Extract<G3Options, { command: "enable-usdc" }>) {
  const { envSet, resolveAll } = await setup(options.execute);
  const accounts = await resolveAll(options.users);
  const todo: ResolvedOrganizer[] = [];
  for (const account of accounts) {
    const line = await usdcTrustline(account.address);
    console.log(`@${account.username} ${account.address}: custody ${account.custody}, USDC ${line}.`);
    if (line === "no account") throw new Error(`@${account.username}'s wallet is not active on Testnet. Nothing was done.`);
    if (line === "not authorized") throw new Error(`@${account.username}'s USDC line exists but Circle has not authorized it. Nothing was done.`);
    if (line === "missing") todo.push(account);
  }
  if (!options.execute) {
    for (const account of todo) appModuleAs<WalletActions>(account, "app/usdc-wallet-actions");
    console.log(`Dry run. ${todo.length} account(s) to enable: ${todo.map(a => "@" + a.username).join(", ") || "none"}.`);
    if (!envSet) console.log(`Custody not checked: ${EXECUTE_ENV.join(", ")} not set.`);
    return true;
  }
  for (const account of todo) {
    const result = await appModuleAs<WalletActions>(account, "app/usdc-wallet-actions").enableWalletUsdc();
    const line = await usdcTrustline(account.address);
    if (!result.ok || line !== "authorized") {
      console.error(`@${account.username}: ${result.error ?? "not enabled"} (line ${line}). Nothing else was sent.`);
      return false;
    }
    console.log(`@${account.username}: USDC ${result.alreadyEnabled ? "was already enabled" : "enabled"}, line authorized.`);
  }
  return true;
}

const describe = (step: PayoutStep, guardians: readonly string[], partners: readonly string[]) => {
  switch (step.kind) {
    case "propose-assign": return `@${guardians[0]} proposes AssignPartners(@${partners[0]}, @${partners[1]})`;
    case "approve-assign": return `@${guardians[step.guardian]} approves the assignment`;
    case "execute-assign": return `@${guardians[0]} executes the assignment`;
    case "accept": return `@${partners[step.partner]} accepts as partner`;
    case "propose-release": return `@${guardians[0]} proposes the release (20% of the balance)`;
    case "approve-release": return `@${guardians[step.guardian]} approves the release`;
    case "execute-release": return `@${guardians[0]} executes the release (after the timelock)`;
  }
};

async function vaultPayout(options: Extract<G3Options, { command: "vault-payout" }>) {
  const { base, stellar, envSet, resolveAll } = await setup(options.execute);
  const vault = base.load<{ vaultDeploymentForAction(key: unknown): { asset: string } }>("lib/server/vaultDeployments").vaultDeploymentForAction(VAULT_KEY);
  if (vault.asset !== "USDC") throw new Error(`${VAULT_KEY} is not the USDC vault. Nothing was done.`);
  const { id: contractId, cfg } = await base.load<{ disasterV4Deployment(v: unknown): Promise<{ id: string; cfg: { signers: string[] } }> }>(
    "lib/server/disasterV4Pool").disasterV4Deployment(vault);
  const guardians = await resolveAll(options.guardians);
  const partners = await resolveAll(options.partners);
  for (const guardian of guardians) if (!cfg.signers.includes(guardian.address)) throw new Error(`@${guardian.username} is not a vault signer. Nothing was done.`);
  for (const partner of partners) {
    if (cfg.signers.includes(partner.address)) throw new Error(`@${partner.username} is a vault signer; a partner must not be. Nothing was done.`);
    const line = await usdcTrustline(partner.address);
    console.log(`Partner @${partner.username} ${partner.address}: custody ${partner.custody}, USDC ${line}.`);
    if (line !== "authorized") throw new Error(`@${partner.username} can't receive USDC yet; run enable-usdc first. Nothing was done.`);
  }
  const g = [guardians[0].address, guardians[1].address] as const;
  const p = [partners[0].address, partners[1].address] as const;
  let state = await readPayout(stellar, contractId, options.releaseId);
  console.log(`USDC vault ${contractId}: balance ${state.balance} units, epoch ${state.epoch}, ledger ${state.ledger}; ` +
    `release "${options.releaseId}": ${state.released ? "released" : state.assignment ? "assigned" : "not assigned"}.`);
  const plan = planPayout(state, p, g);
  if (!options.execute) {
    appModuleAs<VaultActions>(guardians[0], "app/disaster-v4-actions");
    if (state.balance / 5n <= 0n) console.log("Note: the vault balance is too small for a 20% release.");
    console.log(`Dry run. ${plan.length} transaction(s) to sign:`);
    plan.forEach((step, index) => console.log(`  ${index + 1}. ${describe(step, options.guardians, options.partners)}`));
    if (!envSet) console.log(`Custody not checked: ${EXECUTE_ENV.join(", ")} not set.`);
    return true;
  }
  const as = (account: ResolvedOrganizer) => appModuleAs<VaultActions>(account, "app/disaster-v4-actions");
  const actions = { guardians: [as(guardians[0]), as(guardians[1])], partners: [as(partners[0]), as(partners[1])] } as const;
  for (let guard = 0; guard < 16; guard += 1) {
    const step = planPayout(state, p, g)[0];
    if (!step) break;
    const label = describe(step, options.guardians, options.partners);
    let result: ActionResult;
    switch (step.kind) {
      case "propose-assign": result = await actions.guardians[0].disasterV4ProposeAssignment(options.releaseId, p[0], p[1], VAULT_KEY); break;
      case "approve-assign": result = await actions.guardians[step.guardian].disasterV4Approve(String(state.assign!.id), VAULT_KEY); break;
      case "execute-assign": result = await actions.guardians[0].disasterV4Execute(String(state.assign!.id), VAULT_KEY); break;
      case "accept": result = await actions.partners[step.partner].disasterV4AcceptPartner(options.releaseId, VAULT_KEY); break;
      case "propose-release": result = await actions.guardians[0].disasterV4ProposeRelease(options.releaseId, VAULT_KEY); break;
      case "approve-release": result = await actions.guardians[step.guardian].disasterV4Approve(String(state.release!.id), VAULT_KEY); break;
      case "execute-release": {
        const ready = state.release?.readyLedger;
        if (ready !== null && ready !== undefined && state.ledger < ready) {
          const wait = Math.min(180, (ready - state.ledger + 1) * 6);
          console.log(`Timelock: ledger ${state.ledger}, ready at ${ready}; waiting ${wait}s.`);
          await new Promise(done => setTimeout(done, wait * 1000));
          state = await readPayout(stellar, contractId, options.releaseId);
          continue;
        }
        result = await actions.guardians[0].disasterV4Execute(String(state.release!.id), VAULT_KEY);
        break;
      }
    }
    if (!report(label, result)) return false;
    state = await readPayout(stellar, contractId, options.releaseId);
  }
  if (!state.released) { console.error("The release is not recorded on chain yet. Re-run to resume."); return false; }
  console.log(`Released "${options.releaseId}". Vault balance now ${state.balance} units.`);
  return true;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseG3Args(argv);
  if (options === "help") { console.log(HELP); return true; }
  return options.command === "enable-usdc" ? enableUsdc(options) : vaultPayout(options);
}

const HELP = `G3 steps for custodial accounts nobody can sign in to (Stellar Testnet). Dry run unless --execute.
  enable-usdc  --users a,b
  vault-payout --release-id <id> --partners a,b [--guardians ${DEFAULT_GUARDIANS.join(",")}]
--execute needs ${EXECUTE_ENV.join(", ")}.`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(ok => { if (!ok) process.exitCode = 1; }, error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
