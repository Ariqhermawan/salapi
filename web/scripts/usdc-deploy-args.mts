// Offline validation and check evaluation for the USDC deploy tooling
// (scripts/deploy-*-usdc-testnet.sh and scripts/verify-usdc-deployments.mts).
// No network, filesystem, environment or app import: the deploy scripts, the
// verifier and their unit tests share exactly this logic. Testnet only.
import { Asset, Networks, StrKey } from "@stellar/stellar-sdk";

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";
/** Circle Testnet USDC. The SAC must equal Asset("USDC", issuer).contractId(TESTNET). */
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
/** The XLM deployments that become read-only archives. A USDC cause must never point at this vault. */
export const LEGACY_XLM_VAULT = "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK";
export const LEGACY_XLM_CAUSE = "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z";
/** Installed, audited bytecode reused with --wasm-hash (no rebuild, no upload). */
export const VAULT_V4_WASM_HASH = "001feb5e6b07183a08a191eba57797c264f1cedf197ef29183960965cb298f74";
export const CAUSE_V2_WASM_HASH = "5ac646be1c1d2b263ca231902948d0332fc7399ceaf32c5f365e4a59abc3d851";
export const VAULT_VERSION = 4;
export const CAUSE_VERSION = 2;
/** Cause v2 with the organizer fee claimed apart (K14): its own WASM, so its hash is given with --cause-wasm-hash. */
export const CAUSE_V3_VERSION = 3;
export const VAULT_CAP_BPS = 2000;
export const VAULT_TIMELOCK_LEDGERS = 20;
export const USDC_DECIMALS = 7;
/** About one day of 5-second ledgers: a deploy must not start on a code entry that expires sooner. */
export const MIN_CODE_TTL_LEDGERS = 17_280;
/** About seven days: still deployable, but the operator is told to extend the code entry. */
export const WARN_CODE_TTL_LEDGERS = 120_960;
/** The attestor key is also the source of attest_* transactions, so it needs spendable XLM (above its reserve) for fees. */
export const MIN_ATTESTOR_XLM_STROOPS = 10_000_000n;
/** Network base reserve, 0.5 XLM. An account's minimum balance is (2 + subentries + sponsoring − sponsored) of them. */
export const BASE_RESERVE_STROOPS = 5_000_000n;
/** Fee receiver trustline headroom (limit − balance − buying liabilities), in 7-decimal USDC units. Below the floor
 * the 1% fee transfer of a release soon reverts, and with it every release_testnet/payout of the cause. */
export const MIN_TRUSTLINE_HEADROOM_UNITS = 1_000n * 10_000_000n;
export const WARN_TRUSTLINE_HEADROOM_UNITS = 1_000_000n * 10_000_000n;

export type CheckStatus = "PASS" | "FAIL" | "WARN" | "INFO";
export type Check = { status: CheckStatus; label: string; detail: string };
export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };
/** A network read: the decoded value, or the first line of the provider error. */
export type Read<T> = { ok: true; value: T } | { ok: false; error: string };

const check = (status: CheckStatus, label: string, detail = ""): Check => ({ status, label, detail });
const short = (value: string) => value.length > 12 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
const show = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "bigint") return value.toString();
  const hex = hexOf(value);
  if (hex) return hex;
  try { return JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item) ?? String(value); }
  catch { return String(value); }
};

export function hexOf(value: unknown): string | null {
  return value instanceof Uint8Array ? Buffer.from(value).toString("hex") : null;
}

export function asBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  return null;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Uint8Array);
}

/** The USDC SAC is derived, not trusted: both must agree before anything is deployed against it. */
export function derivedUsdcSac(): string {
  return new Asset("USDC", USDC_ISSUER).contractId(Networks.TESTNET);
}

/**
 * STELLAR_SOURCE is printed in the deploy command, so it must be a CLI identity
 * alias. A secret key or seed phrase would end up in the terminal and in argv.
 * Messages never repeat the value.
 */
export function sourceAliasError(value: string | undefined): string | null {
  const alias = value ?? "";
  if (!alias.trim()) return "STELLAR_SOURCE must name a funded Testnet Stellar CLI identity alias.";
  // An S-key in any case or with stray characters around it, or a raw 32-byte hex seed, still gives the secret away.
  if (/S[A-Z2-7]{55}/i.test(alias) || /^\s*(?:0x)?[0-9a-f]{64}\s*$/i.test(alias) || StrKey.isValidEd25519SecretSeed(alias.trim()))
    return "STELLAR_SOURCE looks like a secret key. Add it with `stellar keys add` and pass the alias instead; the deploy command is printed.";
  if (/\s/.test(alias.trim())) return "STELLAR_SOURCE looks like a seed phrase. Pass a Stellar CLI identity alias instead; the deploy command is printed.";
  if (StrKey.isValidEd25519PublicKey(alias) || StrKey.isValidContract(alias))
    return "STELLAR_SOURCE is an address and cannot sign. Pass the Stellar CLI identity alias of the funded deployer.";
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(alias))
    return "STELLAR_SOURCE must be a Stellar CLI identity alias (letters, digits, '.', '_' or '-').";
  return null;
}

function accountError(name: string, value: string | undefined): string | null {
  if (!value) return `${name} is required.`;
  if (StrKey.isValidContract(value)) return `${name} must be an account (G…) address, not a contract.`;
  if (StrKey.isValidMed25519PublicKey(value)) return `${name} must be a plain account (G…) address, not a muxed (M…) address.`;
  if (!StrKey.isValidEd25519PublicKey(value)) return `${name} is not a valid Stellar account (G…) address.`;
  return null;
}

function contractError(name: string, value: string | undefined): string | null {
  if (!value) return `${name} is required.`;
  if (!StrKey.isValidContract(value)) return `${name} is not a valid Stellar contract (C…) address.`;
  return null;
}

/** Vault v4 guardians: exactly three distinct account addresses (owner Q1). The contract re-checks distinctness. */
export function parseVaultSigners(raw: string | undefined): Validation<string[]> {
  if (!raw || !raw.trim()) return { ok: false, errors: ["USDC_VAULT_SIGNERS must be a JSON array of three guardian G addresses."] };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { return { ok: false, errors: ["USDC_VAULT_SIGNERS is not valid JSON. Expected [\"G…\",\"G…\",\"G…\"]."] }; }
  if (!Array.isArray(parsed)) return { ok: false, errors: ["USDC_VAULT_SIGNERS must be a JSON array."] };
  const errors: string[] = [];
  if (parsed.length !== 3) errors.push(`USDC_VAULT_SIGNERS must hold exactly 3 guardians, not ${parsed.length}.`);
  parsed.forEach((value, index) => {
    if (typeof value !== "string") { errors.push(`Guardian ${index + 1} must be a string.`); return; }
    const error = accountError(`Guardian ${index + 1}`, value);
    if (error) errors.push(error);
  });
  const strings = parsed.filter((value): value is string => typeof value === "string");
  if (new Set(strings).size !== strings.length) errors.push("Guardians must be three distinct addresses.");
  return errors.length ? { ok: false, errors } : { ok: true, value: strings };
}

/** Constructor `attestor`: a 32-byte ed25519 public key as 64 lowercase hex characters, never all zeroes. */
export function attestorError(value: string | undefined): string | null {
  if (!value) return "The attestor public key is required (64 lowercase hex characters).";
  if (!/^[0-9a-f]{64}$/.test(value)) return "The attestor public key must be exactly 64 lowercase hex characters (no 0x prefix).";
  if (/^0{64}$/.test(value)) return "The attestor public key must not be all zeroes; the contract rejects it.";
  return null;
}

/** The attestor's raw key as a G address, so the verifier can check that its account holds XLM for fees. */
export function attestorAccount(hex: string): string {
  return StrKey.encodeEd25519PublicKey(Buffer.from(hex, "hex"));
}

export type CauseDeployInput = { vault: string; feeReceiver: string; attestor: string };

/** Cause v2 · USDC constructor inputs. Every refusal is about a mistake the contract cannot undo. */
export function validateCauseDeployInput(input: { vault?: string; feeReceiver?: string; attestor?: string }): Validation<CauseDeployInput> {
  const errors: string[] = [];
  const vaultError = contractError("USDC_VAULT_ID", input.vault);
  if (vaultError) errors.push(vaultError);
  else if (input.vault === LEGACY_XLM_VAULT)
    errors.push("USDC_VAULT_ID is the XLM Vault v4 (CB76…). It only accounts for XLM, so USDC fees sent there would be stranded forever. Deploy the USDC vault first.");
  else if (input.vault === USDC_SAC || input.vault === XLM_SAC) errors.push("USDC_VAULT_ID is a token contract, not a Vault v4 deployment.");
  else if (input.vault === LEGACY_XLM_CAUSE) errors.push("USDC_VAULT_ID is the XLM Cause v2 contract, not a Vault v4 deployment.");
  const receiverError = accountError("USDC_CAUSE_SALAPI_FEE_RECEIVER", input.feeReceiver);
  if (receiverError) errors.push(receiverError);
  else if (input.feeReceiver === USDC_ISSUER)
    errors.push("USDC_CAUSE_SALAPI_FEE_RECEIVER is the USDC issuer. Fees sent there are burned, not received.");
  const keyError = attestorError(input.attestor);
  if (keyError) errors.push(`USDC_CAUSE_ATTESTOR_HEX: ${keyError}`);
  return errors.length ? { ok: false, errors }
    : { ok: true, value: { vault: input.vault!, feeReceiver: input.feeReceiver!, attestor: input.attestor! } };
}

export type VerifyMode = "preflight" | "predeploy-vault" | "predeploy-cause" | "verify";
export type VerifyArgs = {
  mode: VerifyMode;
  vault?: string;
  cause?: string;
  feeReceiver?: string;
  attestor?: string;
  signers?: string[];
  /** The cause's WASM hash when it is not the Cause v2 bytecode: version() must then be 3. */
  causeWasmHash?: string;
  /** Expect the state of a deployment nobody has used yet: paused, empty, NextId 1. */
  fresh: boolean;
  /** Report the vault's state as INFO while the cause's NextId stays strict (the cause script's read-back). */
  vaultStateInfo: boolean;
  help: boolean;
};

export const VERIFY_USAGE = `Read-only checks for the USDC Cause v2 and Vault v4 deployments on Stellar Testnet.
Nothing is signed or submitted. Run from web/ with node --experimental-strip-types.

  scripts/verify-usdc-deployments.mts --preflight --fee-receiver G… --attestor <64 hex>
  scripts/verify-usdc-deployments.mts --vault C… [--signers '["G…","G…","G…"]'] \\
      [--cause C… --fee-receiver G… --attestor <64 hex> [--cause-wasm-hash <64 hex>]]
      [--vault-state-info | --skip-fresh-state]
  scripts/verify-usdc-deployments.mts --predeploy vault --signers '[…]'          (deploy scripts)
  scripts/verify-usdc-deployments.mts --predeploy cause --vault C… --signers '[…]' \\
      --fee-receiver G… --attestor <hex>

--skip-fresh-state reports paused/balance/NextId as INFO instead of expecting a
fresh deployment (use it after the vault is unpaused or a cause has payouts).
--vault-state-info reports only the vault's paused/balance/next_id as INFO and
keeps the cause's NextId == 1 strict: anyone can contribute to a paused vault.
--cause-wasm-hash reads a cause built from another WASM (Cause v3, version() 3)
against that hash instead of the reused Cause v2 bytecode.
Exit status: 0 when every check passes, 1 when any check fails, 2 on bad arguments.`;

const VALUE_FLAGS = new Set(["--predeploy", "--vault", "--cause", "--fee-receiver", "--attestor", "--signers", "--cause-wasm-hash"]);
const BOOLEAN_FLAGS = new Set(["--preflight", "--skip-fresh-state", "--vault-state-info", "--help", "-h"]);

export function parseVerifyArgs(argv: string[]): Validation<VerifyArgs> {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const errors: string[] = [];
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (BOOLEAN_FLAGS.has(arg)) {
      if (flags.has(arg)) errors.push(`${arg} is given twice.`);
      flags.add(arg);
    } else if (VALUE_FLAGS.has(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) { errors.push(`${arg} needs a value.`); continue; }
      if (values.has(arg)) errors.push(`${arg} is given twice.`);
      values.set(arg, value);
      index++;
    } else errors.push(`Unknown argument: ${arg}`);
  }
  if (flags.has("--help") || flags.has("-h"))
    return errors.length ? { ok: false, errors } : { ok: true, value: { mode: "verify", fresh: true, vaultStateInfo: false, help: true } };
  const predeploy = values.get("--predeploy");
  if (predeploy !== undefined && predeploy !== "vault" && predeploy !== "cause")
    errors.push("--predeploy must be vault or cause.");
  if (predeploy !== undefined && flags.has("--preflight")) errors.push("Use either --preflight or --predeploy, not both.");
  const mode: VerifyMode = flags.has("--preflight") ? "preflight"
    : predeploy === "vault" ? "predeploy-vault" : predeploy === "cause" ? "predeploy-cause" : "verify";
  const allowed: Record<VerifyMode, string[]> = {
    preflight: ["--fee-receiver", "--attestor"],
    "predeploy-vault": ["--predeploy", "--signers"],
    "predeploy-cause": ["--predeploy", "--vault", "--signers", "--fee-receiver", "--attestor"],
    verify: ["--vault", "--cause", "--fee-receiver", "--attestor", "--signers", "--cause-wasm-hash"],
  };
  // The cause's `vault` is permanent and decides who governs every vault fee, so its guardians are always checked.
  const required: Record<VerifyMode, string[]> = {
    preflight: ["--fee-receiver", "--attestor"],
    "predeploy-vault": ["--signers"],
    "predeploy-cause": ["--vault", "--signers", "--fee-receiver", "--attestor"],
    verify: values.has("--cause") ? ["--vault", "--fee-receiver", "--attestor"] : ["--vault"],
  };
  for (const flag of values.keys()) if (!allowed[mode].includes(flag)) errors.push(`${flag} is not used with ${modeName(mode)}.`);
  for (const flag of ["--skip-fresh-state", "--vault-state-info"])
    if (flags.has(flag) && mode !== "verify") errors.push(`${flag} is not used with ${modeName(mode)}.`);
  for (const flag of required[mode]) if (!values.has(flag)) errors.push(`${modeName(mode)} needs ${flag}.`);
  if (!values.has("--cause") && mode === "verify" && (values.has("--fee-receiver") || values.has("--attestor")))
    errors.push("--fee-receiver and --attestor are verified against a cause; pass --cause too.");
  const causeWasmHash = values.get("--cause-wasm-hash");
  if (causeWasmHash !== undefined && !values.has("--cause")) errors.push("--cause-wasm-hash describes a cause; pass --cause too.");
  if (causeWasmHash !== undefined && !/^[0-9a-f]{64}$/.test(causeWasmHash)) errors.push("--cause-wasm-hash must be 64 lowercase hex.");
  if (causeWasmHash === CAUSE_V2_WASM_HASH) errors.push("--cause-wasm-hash is the Cause v2 bytecode; leave it out.");
  const out: VerifyArgs = { mode, fresh: !flags.has("--skip-fresh-state"), vaultStateInfo: flags.has("--vault-state-info"), help: false };
  const vault = values.get("--vault");
  const cause = values.get("--cause");
  const feeReceiver = values.get("--fee-receiver");
  const attestor = values.get("--attestor");
  const signers = values.get("--signers");
  if (mode === "predeploy-cause" && vault !== undefined && feeReceiver !== undefined && attestor !== undefined) {
    const result = validateCauseDeployInput({ vault, feeReceiver, attestor });
    if (!result.ok) errors.push(...result.errors);
  } else {
    if (vault !== undefined) { const error = contractError("--vault", vault); if (error) errors.push(error); }
    if (feeReceiver !== undefined) { const error = accountError("--fee-receiver", feeReceiver); if (error) errors.push(error); }
    if (attestor !== undefined) { const error = attestorError(attestor); if (error) errors.push(`--attestor: ${error}`); }
  }
  if (cause !== undefined) {
    const error = contractError("--cause", cause);
    if (error) errors.push(error);
    else if (cause === vault) errors.push("--cause and --vault must be different contracts.");
  }
  if (signers !== undefined) {
    const result = parseVaultSigners(signers);
    if (result.ok) out.signers = result.value;
    else errors.push(...result.errors);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { ...out, vault, cause, feeReceiver, attestor, ...(causeWasmHash ? { causeWasmHash } : {}) } };
}

function modeName(mode: VerifyMode) {
  return mode === "preflight" ? "--preflight" : mode === "verify" ? "verification" : `--predeploy ${mode.slice("predeploy-".length)}`;
}

export type VaultExpectation = { signers?: string[]; fresh: boolean };
export type CauseExpectation = {
  vault: string; feeReceiver: string; attestor: string; fresh: boolean;
  /** Absent: the reused Cause v2 bytecode with version() 2. Given: that WASM, with version() 3. */
  wasmHash?: string;
};

/**
 * What the verifier expects of each contract it reads. Before the cause deploy the vault may already be unpaused or
 * hold contributions, so its state is INFO and its structure (including the confirmed guardians) decides. In the
 * read-back, --skip-fresh-state relaxes both contracts and --vault-state-info only the vault.
 */
export function verifyExpectations(args: VerifyArgs): { vault: VaultExpectation | null; cause: CauseExpectation | null } {
  const vault = args.vault && (args.mode === "verify" || args.mode === "predeploy-cause")
    ? { signers: args.signers, fresh: args.mode === "verify" && args.fresh && !args.vaultStateInfo } : null;
  const cause = args.mode === "verify" && args.cause && args.vault && args.feeReceiver && args.attestor
    ? { vault: args.vault, feeReceiver: args.feeReceiver, attestor: args.attestor, fresh: args.fresh,
      ...(args.causeWasmHash ? { wasmHash: args.causeWasmHash } : {}) } : null;
  return { vault, cause };
}

// ---- Evaluation of decoded reads (pure; the CLI performs the reads) ----

function readFailure(label: string, read: { ok: false; error: string }): Check {
  return check("FAIL", label, `could not read: ${read.error}`);
}

export function equalCheck(label: string, actual: unknown, expected: unknown): Check {
  const same = typeof expected === "string" ? actual === expected
    : typeof expected === "bigint" ? asBigInt(actual) === expected : actual === expected;
  return same ? check("PASS", label, show(expected)) : check("FAIL", label, `expected ${show(expected)}, got ${show(actual)}`);
}

export function readCheck<T>(label: string, read: Read<T>, evaluate: (value: T) => Check): Check {
  return read.ok ? evaluate(read.value) : readFailure(label, read);
}

export type IssuerFlags = { auth_required?: unknown; auth_revocable?: unknown; auth_clawback_enabled?: unknown; auth_immutable?: unknown };

/** Flags are mutable, so they are re-read before every deploy. */
export function issuerFlagChecks(read: Read<unknown>): Check[] {
  const label = "USDC issuer flags";
  if (!read.ok) return [readFailure(label, read)];
  const account = read.value;
  const flags = record(account) && record(account.flags) ? account.flags as IssuerFlags : null;
  if (!flags) return [check("FAIL", label, "the issuer account has no flags")];
  return [
    flags.auth_required === false
      ? check("PASS", "USDC issuer auth_required=false", "contracts receive USDC without authorization")
      : check("FAIL", "USDC issuer auth_required=false", `got ${show(flags.auth_required)}: the vault and cause contracts could not hold USDC`),
    flags.auth_clawback_enabled === false
      ? check("PASS", "USDC issuer auth_clawback_enabled=false", "escrow cannot fall out of step through clawback")
      : check("FAIL", "USDC issuer auth_clawback_enabled=false", `got ${show(flags.auth_clawback_enabled)}`),
    check("INFO", "USDC issuer auth_revocable", `${show(flags.auth_revocable)}: Circle can freeze any holder, including these contracts`),
  ];
}

export type HorizonBalance = {
  asset_type?: unknown; asset_code?: unknown; asset_issuer?: unknown; balance?: unknown; limit?: unknown; is_authorized?: unknown;
  buying_liabilities?: unknown; selling_liabilities?: unknown;
};

function balances(account: unknown): HorizonBalance[] {
  return record(account) && Array.isArray(account.balances) ? account.balances.filter(record) as HorizonBalance[] : [];
}

/** Horizon answers 404 for an account that never existed; the CLI passes that as `null`. */
export function trustlineCheck(label: string, address: string, read: Read<unknown | null>): Check {
  if (!read.ok) return readFailure(label, read);
  if (read.value === null) return check("FAIL", label, `${address} does not exist on Testnet`);
  const line = balances(read.value).find(item => item.asset_type === "credit_alphanum4" && item.asset_code === "USDC" && item.asset_issuer === USDC_ISSUER);
  if (!line) return check("FAIL", label, `${address} has no USDC trustline: every transfer to it would revert with SAC Error(Contract, #13)`);
  if (line.is_authorized !== true) return check("FAIL", label, `${address} has a USDC trustline that is not authorized: transfers revert with SAC Error(Contract, #11)`);
  const limit = horizonAmountToUnits(line.limit);
  const balance = horizonAmountToUnits(line.balance);
  const buying = horizonAmountToUnits(line.buying_liabilities ?? "0");
  if (limit === null || balance === null || buying === null)
    return check("FAIL", label, `${address} · authorized, but its USDC limit, balance or buying liabilities are unreadable`);
  const headroom = limit - balance - buying;
  const detail = `${address} · authorized · headroom ${formatUnits(headroom)} USDC (limit ${formatUnits(limit)}, balance ${formatUnits(balance)}, buying liabilities ${formatUnits(buying)})`;
  if (headroom < MIN_TRUSTLINE_HEADROOM_UNITS)
    return check("FAIL", label, `${detail}: the 1% fee transfer of a release would soon revert, and the whole payout with it. Raise the trustline limit first`);
  if (headroom < WARN_TRUSTLINE_HEADROOM_UNITS) return check("WARN", label, `${detail}: raise the trustline limit before payouts grow`);
  return check("PASS", label, detail);
}

/** Exact 7-decimal Horizon amount string (XLM or USDC) to integer units. Never a float. */
export function horizonAmountToUnits(value: unknown): bigint | null {
  if (typeof value !== "string") return null;
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(value);
  if (!match) return null;
  return BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
}

/** Exact decimal XLM string (Horizon) to stroops. Never a float. */
export const xlmToStroops = horizonAmountToUnits;

/** Integer 7-decimal units back to an exact decimal string. */
export function formatUnits(units: bigint): string {
  const sign = units < 0n ? "-" : "";
  const value = units < 0n ? -units : units;
  return `${sign}${value / 10_000_000n}.${(value % 10_000_000n).toString().padStart(7, "0")}`;
}

function count(value: unknown): bigint | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
}

/** XLM an account can actually spend: balance − minimum balance (base reserves) − selling liabilities. */
export function spendableStroops(account: unknown): { spendable: bigint; balance: bigint; reserve: bigint; liabilities: bigint } | null {
  if (!record(account)) return null;
  const native = balances(account).find(item => item.asset_type === "native");
  const balance = horizonAmountToUnits(native?.balance);
  const liabilities = horizonAmountToUnits(native?.selling_liabilities ?? "0");
  const subentries = count(account.subentry_count);
  const sponsoring = account.num_sponsoring === undefined ? 0n : count(account.num_sponsoring);
  const sponsored = account.num_sponsored === undefined ? 0n : count(account.num_sponsored);
  if (balance === null || liabilities === null || subentries === null || sponsoring === null || sponsored === null) return null;
  const reserve = (2n + subentries + sponsoring - sponsored) * BASE_RESERVE_STROOPS;
  return { spendable: balance - reserve - liabilities, balance, reserve, liabilities };
}

export function fundedAccountCheck(label: string, address: string, read: Read<unknown | null>, minSpendableStroops: bigint): Check {
  if (!read.ok) return readFailure(label, read);
  if (read.value === null) return check("FAIL", label, `${address} does not exist on Testnet`);
  const xlm = spendableStroops(read.value);
  if (!xlm) return check("FAIL", label, `${address} has no readable XLM balance, subentry count or liabilities`);
  const detail = `${address} · ${formatUnits(xlm.spendable)} XLM spendable (balance ${formatUnits(xlm.balance)}, reserve ${formatUnits(xlm.reserve)}, selling liabilities ${formatUnits(xlm.liabilities)})`;
  return xlm.spendable >= minSpendableStroops ? check("PASS", label, detail)
    : check("FAIL", label, `${detail}; it needs at least ${formatUnits(minSpendableStroops)} spendable XLM to pay network fees`);
}

export function accountExistsCheck(label: string, address: string, read: Read<unknown | null>): Check {
  if (!read.ok) return readFailure(label, read);
  return read.value === null ? check("FAIL", label, `${address} does not exist on Testnet`) : check("PASS", label, address);
}

export function codeTtlCheck(label: string, hash: string, liveUntil: Read<number | null>, latest: number): Check {
  if (!liveUntil.ok) return readFailure(label, liveUntil);
  const extend = `stellar contract extend --wasm-hash ${hash} --durability persistent --ledgers-to-extend 500000 --source-account "$STELLAR_SOURCE" --network testnet`;
  if (liveUntil.value === null) return check("FAIL", label, `code entry ${short(hash)} is missing or archived; restore it before deploying`);
  const left = liveUntil.value - latest;
  const days = Math.floor(left * 5 / 86_400);
  const detail = `live until ledger ${liveUntil.value} (${left} ledgers, about ${days} days)`;
  if (left < MIN_CODE_TTL_LEDGERS) return check("FAIL", label, `${detail}. Extend first: ${extend}`);
  if (left < WARN_CODE_TTL_LEDGERS) return check("WARN", label, `${detail}. Extend soon: ${extend}`);
  return check("PASS", label, detail);
}

export type InstanceRead = { wasmHash: string | null; liveUntil: number | null; storage: Record<string, unknown> };

function instanceChecks(kind: string, expectedHash: string, read: Read<InstanceRead | null>): { checks: Check[]; instance: InstanceRead | null } {
  const label = `${kind} instance runs the audited WASM`;
  if (!read.ok) return { checks: [readFailure(label, read)], instance: null };
  if (!read.value) return { checks: [check("FAIL", label, "no contract instance at this address")], instance: null };
  const checks = [equalCheck(label, read.value.wasmHash, expectedHash)];
  if (read.value.liveUntil !== null) checks.push(check("INFO", `${kind} instance TTL`, `live until ledger ${read.value.liveUntil}`));
  return { checks, instance: read.value };
}

export type VaultReads = { instance: Read<InstanceRead | null>; version: Read<unknown>; config: Read<unknown>; status: Read<unknown> };
export type VaultConfig = { signers: unknown; token: unknown; cap_bps: unknown; timelock_ledgers: unknown };

export function vaultChecks(reads: VaultReads, expected: VaultExpectation): { checks: Check[]; token: string | null } {
  const { checks } = instanceChecks("Vault", VAULT_V4_WASM_HASH, reads.instance);
  checks.push(readCheck("Vault version() == 4", reads.version, value => equalCheck("Vault version() == 4", value, VAULT_VERSION)));
  let token: string | null = null;
  if (!reads.config.ok) checks.push(readFailure("Vault config()", reads.config));
  else if (!record(reads.config.value)) checks.push(check("FAIL", "Vault config()", "unexpected shape"));
  else {
    const config = reads.config.value as VaultConfig;
    token = typeof config.token === "string" ? config.token : null;
    checks.push(equalCheck("Vault config().token == USDC SAC", config.token, USDC_SAC));
    checks.push(equalCheck("Vault config().cap_bps == 2000", config.cap_bps, VAULT_CAP_BPS));
    checks.push(equalCheck("Vault config().timelock_ledgers == 20", config.timelock_ledgers, VAULT_TIMELOCK_LEDGERS));
    const signers = Array.isArray(config.signers) ? config.signers.filter((item): item is string => typeof item === "string") : [];
    const distinct = Array.isArray(config.signers) && signers.length === 3 && config.signers.length === 3 && new Set(signers).size === 3
      && signers.every(item => StrKey.isValidEd25519PublicKey(item));
    checks.push(distinct ? check("PASS", "Vault config().signers are 3 distinct accounts", signers.join(", "))
      : check("FAIL", "Vault config().signers are 3 distinct accounts", show(config.signers)));
    if (expected.signers) {
      const same = signers.length === expected.signers.length && [...signers].sort().join() === [...expected.signers].sort().join();
      checks.push(same ? check("PASS", "Vault signers == the confirmed guardians", "same three addresses")
        : check("FAIL", "Vault signers == the confirmed guardians", `expected ${expected.signers.join(", ")}, got ${signers.join(", ")}`));
    }
  }
  if (!reads.status.ok) checks.push(readFailure("Vault status()", reads.status));
  else if (!record(reads.status.value)) checks.push(check("FAIL", "Vault status()", "unexpected shape"));
  else {
    const status = reads.status.value;
    if (expected.fresh) {
      checks.push(equalCheck("Vault status().paused == true (fresh)", status.paused, true));
      checks.push(equalCheck("Vault status().balance == 0 (fresh)", status.balance, 0n));
      checks.push(equalCheck("Vault status().next_id == 1 (fresh)", status.next_id, 1n));
    } else {
      checks.push(check("INFO", "Vault status()", `paused ${show(status.paused)} · balance ${show(status.balance)} · epoch ${show(status.epoch)} · next_id ${show(status.next_id)}`));
    }
  }
  return { checks, token };
}

export type CauseReads = { instance: Read<InstanceRead | null>; version: Read<unknown>; token: Read<unknown>; attestorKey: Read<unknown> };

/** Cause v2 has no vault() or salapi() getter, so those are read from instance storage. */
export function causeChecks(reads: CauseReads, expected: CauseExpectation): { checks: Check[]; token: string | null; salapi: string | null } {
  const { checks, instance } = instanceChecks("Cause", expected.wasmHash ?? CAUSE_V2_WASM_HASH, reads.instance);
  const version = expected.wasmHash ? CAUSE_V3_VERSION : CAUSE_VERSION;
  const versionLabel = `Cause version() == ${version}`;
  checks.push(readCheck(versionLabel, reads.version, value => equalCheck(versionLabel, value, version)));
  checks.push(readCheck("Cause token() == USDC SAC", reads.token, value => equalCheck("Cause token() == USDC SAC", value, USDC_SAC)));
  checks.push(readCheck("Cause payout_attestation_key() == attestor", reads.attestorKey,
    value => equalCheck("Cause payout_attestation_key() == attestor", hexOf(value) ?? value, expected.attestor)));
  let salapi: string | null = null;
  let token: string | null = reads.token.ok && typeof reads.token.value === "string" ? reads.token.value : null;
  if (instance) {
    const storage = instance.storage;
    if (typeof storage.Token === "string") token = storage.Token;
    salapi = typeof storage.Salapi === "string" ? storage.Salapi : null;
    checks.push(equalCheck("Cause storage Token == USDC SAC", storage.Token, USDC_SAC));
    checks.push(equalCheck("Cause storage Vault == the given vault", storage.Vault, expected.vault));
    checks.push(equalCheck("Cause storage Salapi == fee receiver", storage.Salapi, expected.feeReceiver));
    checks.push(equalCheck("Cause storage Attestor == attestor", hexOf(storage.Attestor) ?? storage.Attestor, expected.attestor));
    if (expected.fresh) checks.push(equalCheck("Cause storage NextId == 1 (fresh)", storage.NextId, 1n));
    else checks.push(check("INFO", "Cause storage NextId", show(storage.NextId)));
  }
  return { checks, token, salapi };
}

/** R2: Cause v2 pays the vault fee in its own token, and Vault v4 only accounts for cfg.token. */
export function pairingCheck(vaultToken: string | null, causeToken: string | null): Check {
  const label = "Cause token == vault token (fees land in a vault that accounts for them)";
  if (!vaultToken || !causeToken) return check("FAIL", label, "could not read both tokens");
  return vaultToken === causeToken ? check("PASS", label, vaultToken)
    : check("FAIL", label, `cause token ${causeToken} != vault token ${vaultToken}: vault fees would be stranded`);
}

export function summarize(checks: Check[]): { pass: number; fail: number; warn: number; info: number } {
  return {
    pass: checks.filter(item => item.status === "PASS").length,
    fail: checks.filter(item => item.status === "FAIL").length,
    warn: checks.filter(item => item.status === "WARN").length,
    info: checks.filter(item => item.status === "INFO").length,
  };
}

export function formatCheck(item: Check): string {
  return `${item.status.padEnd(4)}  ${item.label}${item.detail ? `  ·  ${item.detail}` : ""}`;
}
