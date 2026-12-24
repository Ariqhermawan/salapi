// Offline tests for the USDC deploy tooling. No RPC, Horizon, CLI identity or
// deploy: the shell scripts run either with inputs they must refuse before any
// network read, or with a fake `node` (standing in for the read-only verifier)
// and a fake `stellar` on PATH, so the --execute branch is exercised without
// any network call or transaction.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Asset, Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import {
  CAUSE_V2_WASM_HASH, LEGACY_XLM_CAUSE, LEGACY_XLM_VAULT, MIN_ATTESTOR_XLM_STROOPS, MIN_CODE_TTL_LEDGERS,
  MIN_TRUSTLINE_HEADROOM_UNITS, TESTNET_HORIZON_URL, TESTNET_PASSPHRASE, TESTNET_RPC_URL, USDC_ISSUER, USDC_SAC,
  VAULT_V4_WASM_HASH, WARN_CODE_TTL_LEDGERS, WARN_TRUSTLINE_HEADROOM_UNITS, XLM_SAC,
  attestorAccount, attestorError, causeChecks, codeTtlCheck, derivedUsdcSac, formatUnits, fundedAccountCheck,
  horizonAmountToUnits, issuerFlagChecks, pairingCheck, parseVaultSigners, parseVerifyArgs, sourceAliasError,
  spendableStroops, summarize, trustlineCheck, validateCauseDeployInput, vaultChecks, verifyExpectations, xlmToStroops,
  type Check, type InstanceRead, type Read,
} from "./usdc-deploy-args.mts";

const web = fileURLToPath(new URL("../", import.meta.url));
const root = fileURLToPath(new URL("../../", import.meta.url));
const source = (path: string) => readFileSync(join(root, path), "utf8");
const account = (seed: number) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, seed)).publicKey();
const contract = (seed: number) => StrKey.encodeContract(Buffer.alloc(32, seed));
const ok = <T,>(value: T): Read<T> => ({ ok: true, value });
const failed = (error = "socket hang up"): Read<never> => ({ ok: false, error });
const statuses = (checks: Check[]) => Object.fromEntries(checks.map(item => [item.label, item.status]));
// The live CB76 guardians: public Testnet accounts.
const GUARDIANS = [
  "GCKPTUOISOI6VOSAJGOX2IWALAKNLL2VSWA3H6HRD4DOVPE3XCPBJUTG",
  "GAYGDYJRVVIHTKV67E2IAY2HAO5G77PACNYER3U3E6RRHYDMFLPAE6XS",
  "GCCQUSARIYYSRCSDY5IKOX4CPP6MJT3SEQOEOC7Q5X5JPWJTCSWOKMGE",
];
const FEE_RECEIVER = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const ATTESTOR = "72e5f78c03a394a88329a2856bb0cd8375bb41e1552921cec8314f939772a1c7";
const ATTESTOR_V5 = "e81360eef2839ed8616fa1ede63e9ea81bdabcf5fe19f64b3a1aa5d72f532dc4"; // v5 has its own key since 23 Dec 2026
const NEW_VAULT = contract(41);
const NEW_CAUSE = contract(42);

test("pinned identities match the derived SACs, the app constants and the deployment docs", () => {
  assert.equal(TESTNET_PASSPHRASE, Networks.TESTNET);
  assert.equal(derivedUsdcSac(), USDC_SAC);
  assert.equal(new Asset("USDC", USDC_ISSUER).contractId(Networks.TESTNET), USDC_SAC);
  assert.equal(Asset.native().contractId(Networks.TESTNET), XLM_SAC);
  // The tooling imports no app module, so drift is caught here instead.
  const activity = source("web/lib/wallet-activity.ts");
  assert.ok(activity.includes(`USDC_TESTNET_SAC = "${USDC_SAC}"`));
  assert.ok(activity.includes(`USDC_TESTNET_ISSUER = "${USDC_ISSUER}"`));
  const stellar = source("web/lib/server/stellar.ts");
  assert.ok(stellar.includes(`tokenXlmSac: "${XLM_SAC}"`));
  assert.ok(stellar.includes(`causeCampaignV2: "${LEGACY_XLM_CAUSE}"`));
  assert.ok(source("web/lib/disaster-v4-contract.ts").includes(`DISASTER_V4_TESTNET_CONTRACT = "${LEGACY_XLM_VAULT}"`));
  assert.ok(source("docs/operations/cause-campaign-v2-attestation.md").includes(CAUSE_V2_WASM_HASH));
  assert.ok(source("docs/operations/deployments.md").includes(VAULT_V4_WASM_HASH));
});

test("STELLAR_SOURCE must be a CLI identity alias and errors never repeat a secret", () => {
  assert.equal(sourceAliasError("salapi-deployer"), null);
  assert.equal(sourceAliasError("ariq.testnet_2"), null);
  const secret = Keypair.random().secret();
  const rawSeed = Buffer.from(StrKey.decodeEd25519SecretSeed(secret)).toString("hex");
  for (const value of [undefined, "", "   ", secret, ` ${secret} `, "word ".repeat(12).trim(), account(1), contract(1), "-flag", "a;rm", "x".repeat(65)]) {
    const error = sourceAliasError(value);
    assert.ok(error, `refuses ${JSON.stringify(value?.slice(0, 3))}`);
    assert.equal(error.includes(secret), false);
  }
  // Forms that pass the alias character set but still give the secret away with trivial work.
  for (const value of [secret.toLowerCase(), `${secret}x`, `x${secret}`, `${secret.slice(0, 20).toLowerCase()}${secret.slice(20)}`,
    rawSeed, rawSeed.toUpperCase(), `0x${rawSeed}`]) {
    const error = sourceAliasError(value);
    assert.match(error ?? "", /secret key/, `refuses a secret-bearing alias of length ${value.length}`);
    assert.equal(error!.includes(secret) || error!.includes(rawSeed), false);
  }
  assert.match(sourceAliasError(secret)!, /secret key/);
  assert.match(sourceAliasError("abandon ability able about above absent absorb abstract absurd abuse access accident")!, /seed phrase/);
  assert.match(sourceAliasError(account(1))!, /cannot sign/);
});

test("vault guardians: exactly three distinct plain account addresses", () => {
  assert.deepEqual(parseVaultSigners(JSON.stringify(GUARDIANS)), { ok: true, value: GUARDIANS });
  assert.deepEqual(parseVaultSigners(`[\n "${GUARDIANS.join('",\n "')}"\n]`), { ok: true, value: GUARDIANS });
  const muxed = StrKey.encodeMed25519PublicKey(Buffer.concat([StrKey.decodeEd25519PublicKey(GUARDIANS[0]), Buffer.alloc(8, 1)]));
  const badChecksum = `${GUARDIANS[2].slice(0, -1)}${GUARDIANS[2].endsWith("A") ? "B" : "A"}`;
  const refused: [string | undefined, RegExp][] = [
    [undefined, /JSON array of three/],
    ["", /JSON array of three/],
    ["G1,G2,G3", /not valid JSON/],
    [JSON.stringify({ signers: GUARDIANS }), /must be a JSON array/],
    [JSON.stringify(GUARDIANS.slice(0, 2)), /exactly 3 guardians, not 2/],
    [JSON.stringify([...GUARDIANS, account(9)]), /exactly 3 guardians, not 4/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[0], GUARDIANS[1]]), /three distinct/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[1], contract(3)]), /Guardian 3 must be an account \(G…\) address, not a contract/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[1], muxed]), /not a muxed/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[1], badChecksum]), /Guardian 3 is not a valid/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[1], GUARDIANS[2].toLowerCase()]), /Guardian 3 is not a valid/],
    [JSON.stringify([GUARDIANS[0], GUARDIANS[1], 3]), /Guardian 3 must be a string/],
  ];
  for (const [raw, message] of refused) {
    const result = parseVaultSigners(raw);
    assert.equal(result.ok, false, String(raw));
    if (!result.ok) assert.match(result.errors.join("\n"), message);
  }
});

test("cause constructor inputs refuse every permanent mistake", () => {
  const good = { vault: NEW_VAULT, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR };
  assert.deepEqual(validateCauseDeployInput(good), { ok: true, value: good });
  const refused: [Partial<typeof good>, RegExp][] = [
    [{ vault: LEGACY_XLM_VAULT }, /XLM Vault v4 \(CB76…\)[\s\S]*stranded forever/],
    [{ vault: USDC_SAC }, /token contract/],
    [{ vault: XLM_SAC }, /token contract/],
    [{ vault: LEGACY_XLM_CAUSE }, /XLM Cause v2 contract/],
    [{ vault: account(4) }, /USDC_VAULT_ID is not a valid Stellar contract/],
    [{ vault: "" }, /USDC_VAULT_ID is required/],
    [{ feeReceiver: contract(5) }, /FEE_RECEIVER must be an account \(G…\) address, not a contract/],
    [{ feeReceiver: USDC_ISSUER }, /USDC issuer[\s\S]*burned/],
    [{ feeReceiver: "GABC" }, /FEE_RECEIVER is not a valid Stellar account/],
    [{ attestor: ATTESTOR.toUpperCase() }, /64 lowercase hex/],
    [{ attestor: `0x${ATTESTOR}` }, /64 lowercase hex/],
    [{ attestor: ATTESTOR.slice(2) }, /64 lowercase hex/],
    [{ attestor: "0".repeat(64) }, /all zeroes/],
  ];
  for (const [patch, message] of refused) {
    const result = validateCauseDeployInput({ ...good, ...patch });
    assert.equal(result.ok, false, JSON.stringify(patch));
    if (!result.ok) assert.match(result.errors.join("\n"), message);
  }
  assert.equal(attestorError(ATTESTOR), null);
  assert.equal(attestorAccount(ATTESTOR), "GBZOL54MAORZJKEDFGRIK25QZWBXLO2B4FKSSIOOZAYU7E4XOKQ4OBN5");
});

test("verify arguments: modes, required flags and the strict pre-deploy cause check", () => {
  const signers = JSON.stringify(GUARDIANS);
  const parse = (...argv: string[]) => parseVerifyArgs(argv);
  const value = (...argv: string[]) => { const result = parse(...argv); assert.ok(result.ok, JSON.stringify(result)); return result.value; };
  const errors = (...argv: string[]) => { const result = parse(...argv); assert.equal(result.ok, false, argv.join(" ")); return result.ok ? "" : result.errors.join("\n"); };

  assert.deepEqual(value("--preflight", "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR),
    { mode: "preflight", fresh: true, vaultStateInfo: false, help: false, vault: undefined, cause: undefined, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR });
  assert.deepEqual(value("--predeploy", "vault", "--signers", signers).signers, GUARDIANS);
  const predeployCause = value("--predeploy", "cause", "--vault", NEW_VAULT, "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR);
  assert.equal(predeployCause.mode, "predeploy-cause"); assert.deepEqual(predeployCause.signers, GUARDIANS);
  assert.equal(value("--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--vault-state-info").vaultStateInfo, true);
  const verify = value("--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--signers", signers);
  assert.equal(verify.mode, "verify"); assert.equal(verify.fresh, true); assert.deepEqual(verify.signers, GUARDIANS);
  assert.equal(value("--vault", NEW_VAULT).cause, undefined);
  assert.equal(value("--vault", LEGACY_XLM_VAULT, "--skip-fresh-state").fresh, false, "verification reads any vault, including CB76");
  assert.equal(value("--help").help, true);

  assert.match(errors(), /verification needs --vault/);
  assert.match(errors("--preflight"), /--preflight needs --fee-receiver[\s\S]*--preflight needs --attestor/);
  assert.match(errors("--predeploy", "vault"), /needs --signers/);
  assert.match(errors("--predeploy", "both"), /vault or cause/);
  assert.match(errors("--predeploy", "vault", "--preflight", "--signers", signers), /either --preflight or --predeploy/);
  assert.match(errors("--predeploy", "cause", "--vault", LEGACY_XLM_VAULT, "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /stranded forever/);
  assert.match(errors("--predeploy", "cause", "--vault", NEW_VAULT, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /--predeploy cause needs --signers/,
    "the cause's vault is permanent, so its guardians are always checked");
  assert.match(errors("--predeploy", "cause", "--vault", NEW_VAULT, "--signers", "[]", "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /exactly 3 guardians/);
  assert.match(errors("--predeploy", "cause", "--vault", NEW_VAULT, "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--cause", NEW_CAUSE), /--cause is not used with --predeploy cause/);
  assert.match(errors("--predeploy", "vault", "--signers", signers, "--skip-fresh-state"), /--skip-fresh-state is not used/);
  assert.match(errors("--predeploy", "cause", "--vault", NEW_VAULT, "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--vault-state-info"), /--vault-state-info is not used/);
  assert.match(errors("--vault", NEW_VAULT, "--cause", NEW_CAUSE), /needs --fee-receiver[\s\S]*needs --attestor/);
  assert.match(errors("--vault", NEW_VAULT, "--fee-receiver", FEE_RECEIVER), /pass --cause too/);
  assert.match(errors("--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /needs --vault/);
  assert.match(errors("--vault", NEW_VAULT, "--cause", NEW_VAULT, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /must be different/);
  assert.match(errors("--vault", "not-a-contract"), /--vault is not a valid Stellar contract/);
  assert.match(errors("--vault", NEW_VAULT, "--vault", NEW_VAULT), /given twice/);
  assert.match(errors("--vault", "--cause", NEW_CAUSE), /--vault needs a value/);
  assert.match(errors("--vault", NEW_VAULT, "--execute"), /Unknown argument: --execute/);
  assert.match(errors("--vault", NEW_VAULT, "--signers", "[]"), /exactly 3 guardians/);
});

test("what each mode expects: guardians before the cause deploy, vault state INFO in the cause read-back", () => {
  const signers = JSON.stringify(GUARDIANS);
  const expect = (...argv: string[]) => { const result = parseVerifyArgs(argv); assert.ok(result.ok, JSON.stringify(result)); return verifyExpectations(result.value); };
  const causeArgs = ["--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR];
  const cause = { vault: NEW_VAULT, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR };

  assert.deepEqual(expect("--predeploy", "cause", "--vault", NEW_VAULT, "--signers", signers, ...causeArgs),
    { vault: { signers: GUARDIANS, fresh: false }, cause: null });
  assert.deepEqual(expect("--predeploy", "vault", "--signers", signers), { vault: null, cause: null });
  assert.deepEqual(expect("--preflight", ...causeArgs), { vault: null, cause: null });
  assert.deepEqual(expect("--vault", NEW_VAULT, "--signers", signers), { vault: { signers: GUARDIANS, fresh: true }, cause: null });
  // The cause script's read-back: guardians checked, vault state INFO, the cause's NextId == 1 strict.
  assert.deepEqual(expect("--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--signers", signers, ...causeArgs, "--vault-state-info"),
    { vault: { signers: GUARDIANS, fresh: false }, cause: { ...cause, fresh: true } });
  assert.deepEqual(expect("--vault", NEW_VAULT, "--cause", NEW_CAUSE, ...causeArgs),
    { vault: { signers: undefined, fresh: true }, cause: { ...cause, fresh: true } });
  assert.deepEqual(expect("--vault", NEW_VAULT, "--cause", NEW_CAUSE, ...causeArgs, "--skip-fresh-state"),
    { vault: { signers: undefined, fresh: false }, cause: { ...cause, fresh: false } });
});

test("issuer flags, trustlines, funded accounts and exact XLM parsing", () => {
  const liveFlags = { flags: { auth_required: false, auth_revocable: true, auth_immutable: false, auth_clawback_enabled: false } };
  assert.deepEqual(issuerFlagChecks(ok(liveFlags)).map(item => item.status), ["PASS", "PASS", "INFO"]);
  assert.deepEqual(issuerFlagChecks(ok({ flags: { ...liveFlags.flags, auth_required: true, auth_clawback_enabled: true } })).map(item => item.status), ["FAIL", "FAIL", "INFO"]);
  assert.equal(issuerFlagChecks(ok(null))[0].status, "FAIL");
  assert.equal(issuerFlagChecks(failed())[0].status, "FAIL");

  const usdc = (patch: Record<string, unknown> = {}) => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER,
    balance: "0.0000000", limit: "922337203685.4775807", is_authorized: true, ...patch });
  const holder = (...lines: Record<string, unknown>[]) => ok({ balances: [{ asset_type: "native", balance: "9974.1000000" }, ...lines] });
  const line = (read: Read<unknown | null>) => trustlineCheck("Fee receiver trustline", FEE_RECEIVER, read);
  assert.equal(line(holder(usdc())).status, "PASS");
  assert.match(line(holder()).detail, /no USDC trustline[\s\S]*#13/);
  assert.match(line(holder(usdc({ is_authorized: false }))).detail, /not authorized[\s\S]*#11/);
  assert.equal(line(holder(usdc({ asset_issuer: account(7) }))).status, "FAIL", "a USDC code from another issuer is not Circle USDC");
  assert.equal(line(holder(usdc({ asset_type: "credit_alphanum12" }))).status, "FAIL");
  assert.match(line(ok(null)).detail, /does not exist/);
  assert.match(line(failed("HTTP 503")).detail, /could not read: HTTP 503/);
  // Limit headroom: the 1% fee transfer of a release reverts once the line is full, and the payout with it.
  const full = line(holder(usdc({ balance: "1.0000000", limit: "1.0000000" })));
  assert.equal(full.status, "FAIL"); assert.match(full.detail, /headroom 0\.0000000 USDC[\s\S]*Raise the trustline limit/);
  assert.equal(line(holder(usdc({ limit: "999.9999999" }))).status, "FAIL", "a tiny limit");
  assert.equal(line(holder(usdc({ limit: "2000.0000000", balance: "500.0000000", buying_liabilities: "500.0000001" }))).status, "FAIL", "buying liabilities count");
  assert.equal(line(holder(usdc({ limit: formatUnits(MIN_TRUSTLINE_HEADROOM_UNITS) }))).status, "WARN");
  assert.equal(line(holder(usdc({ limit: formatUnits(WARN_TRUSTLINE_HEADROOM_UNITS - 1n) }))).status, "WARN");
  assert.equal(line(holder(usdc({ limit: formatUnits(WARN_TRUSTLINE_HEADROOM_UNITS) }))).status, "PASS");
  assert.equal(line(holder(usdc({ limit: "lots" }))).status, "FAIL", "an unreadable limit fails closed");

  assert.equal(xlmToStroops("10000.0000000"), 100_000_000_000n);
  assert.equal(xlmToStroops("0.5"), 5_000_000n);
  assert.equal(xlmToStroops("1"), 10_000_000n);
  for (const value of ["1.00000001", "-1", "1e3", "", 1, null]) assert.equal(xlmToStroops(value), null);
  assert.equal(horizonAmountToUnits("922337203685.4775807"), 9_223_372_036_854_775_807n);
  assert.equal(formatUnits(9_223_372_036_854_775_807n), "922337203685.4775807");
  assert.equal(formatUnits(-5n), "-0.0000005");

  // Spendable XLM = balance − (2 + subentries + sponsoring − sponsored) × 0.5 XLM − selling liabilities.
  const attestor = (balance: string, patch: Record<string, unknown> = {}, liabilities = "0.0000000") =>
    ok({ subentry_count: 0, num_sponsoring: 0, num_sponsored: 0, balances: [{ asset_type: "native", balance, selling_liabilities: liabilities }], ...patch });
  const funded = (read: Read<unknown | null>) => fundedAccountCheck("Attestor funded", account(2), read, MIN_ATTESTOR_XLM_STROOPS);
  const atReserve = funded(attestor("1.0000000"));
  assert.equal(atReserve.status, "FAIL", "exactly the base reserve leaves nothing to pay fees with");
  assert.match(atReserve.detail, /0\.0000000 XLM spendable/);
  assert.equal(funded(attestor("2.0000000")).status, "PASS");
  assert.equal(funded(attestor("1.9999999")).status, "FAIL");
  assert.equal(funded(attestor("3.0000000", { subentry_count: 3 })).status, "FAIL", "subentries raise the reserve");
  assert.equal(funded(attestor("2.9999999", { num_sponsoring: 1, num_sponsored: 0, subentry_count: 1 })).status, "FAIL", "sponsoring raises the reserve");
  assert.equal(funded(attestor("2.0000000", { subentry_count: 1, num_sponsored: 1 })).status, "PASS", "sponsored entries cost this account nothing");
  assert.equal(funded(attestor("10.0000000", {}, "9.0000000")).status, "FAIL", "selling liabilities are not spendable");
  assert.deepEqual(spendableStroops({ subentry_count: 1, balances: [{ asset_type: "native", balance: "10000.0000000" }] }),
    { spendable: 99_985_000_000n, balance: 100_000_000_000n, reserve: 15_000_000n, liabilities: 0n });
  assert.equal(funded(ok({ balances: [{ asset_type: "native", balance: "10000.0000000" }] })).status, "FAIL", "no subentry count fails closed");
  assert.equal(funded(ok(null)).status, "FAIL");
});

test("WASM code TTL: missing or short entries refuse, near expiry warns with the extend command", () => {
  const latest = 6_066_733;
  assert.equal(codeTtlCheck("code", CAUSE_V2_WASM_HASH, ok(6_532_958), latest).status, "PASS");
  const warn = codeTtlCheck("code", VAULT_V4_WASM_HASH, ok(latest + WARN_CODE_TTL_LEDGERS - 1), latest);
  assert.equal(warn.status, "WARN");
  assert.match(warn.detail, new RegExp(`stellar contract extend --wasm-hash ${VAULT_V4_WASM_HASH} --durability persistent`));
  assert.equal(codeTtlCheck("code", VAULT_V4_WASM_HASH, ok(latest + MIN_CODE_TTL_LEDGERS), latest).status, "WARN");
  assert.equal(codeTtlCheck("code", VAULT_V4_WASM_HASH, ok(latest + MIN_CODE_TTL_LEDGERS - 1), latest).status, "FAIL");
  assert.equal(codeTtlCheck("code", VAULT_V4_WASM_HASH, ok(null), latest).status, "FAIL");
  assert.equal(codeTtlCheck("code", VAULT_V4_WASM_HASH, failed(), latest).status, "FAIL");
});

const vaultConfig = (patch: Record<string, unknown> = {}) => ({ signers: GUARDIANS, token: USDC_SAC, cap_bps: 2000, timelock_ledgers: 20, ...patch });
const vaultStatus = (patch: Record<string, unknown> = {}) => ({ balance: 0n, spent_24h: 0n, cap: 0n, allowance: 0n, paused: true, epoch: 0n, ledger: 6_066_800, next_id: 1n, ...patch });
const vaultInstance = (wasmHash = VAULT_V4_WASM_HASH): Read<InstanceRead | null> => ok({ wasmHash, liveUntil: 9_000_000, storage: {} });
const vaultReads = (patch: Partial<Parameters<typeof vaultChecks>[0]> = {}) =>
  ({ instance: vaultInstance(), version: ok(4), config: ok(vaultConfig()), status: ok(vaultStatus()), ...patch });

const causeStorage = (patch: Record<string, unknown> = {}) => ({
  Token: USDC_SAC, Vault: NEW_VAULT, Salapi: FEE_RECEIVER, Attestor: Buffer.from(ATTESTOR, "hex"), NextId: 1n, ...patch,
});
const causeReads = (storage = causeStorage(), patch: Partial<Parameters<typeof causeChecks>[0]> = {}) => ({
  instance: ok({ wasmHash: CAUSE_V2_WASM_HASH, liveUntil: 9_000_000, storage } as InstanceRead),
  version: ok(2), token: ok(storage.Token), attestorKey: ok(Buffer.from(ATTESTOR, "hex")), ...patch,
});

test("vault read-back: a fresh USDC vault passes, the XLM vault fails only on token and state", () => {
  const fresh = vaultChecks(vaultReads(), { signers: [...GUARDIANS].reverse(), fresh: true });
  assert.equal(summarize(fresh.checks).fail, 0, JSON.stringify(fresh.checks));
  assert.equal(fresh.token, USDC_SAC);
  // The live CB76 shape: same bytecode and structure, XLM token, unpaused with a pool.
  const legacy = vaultChecks(vaultReads({ config: ok(vaultConfig({ token: XLM_SAC })), status: ok(vaultStatus({ paused: false, balance: 156_501_568_466n, epoch: 1n, next_id: 4n })) }), { signers: GUARDIANS, fresh: false });
  const legacyStatus = statuses(legacy.checks);
  assert.equal(legacyStatus["Vault config().token == USDC SAC"], "FAIL");
  assert.deepEqual(legacy.checks.filter(item => item.status === "FAIL").map(item => item.label), ["Vault config().token == USDC SAC"]);
  assert.equal(legacyStatus["Vault status()"], "INFO");
  assert.equal(legacy.token, XLM_SAC);
  const legacyFresh = statuses(vaultChecks(vaultReads({ status: ok(vaultStatus({ paused: false, balance: 1n, next_id: 4n })) }), { fresh: true }).checks);
  assert.equal(legacyFresh["Vault status().paused == true (fresh)"], "FAIL");
  assert.equal(legacyFresh["Vault status().balance == 0 (fresh)"], "FAIL");
  assert.equal(legacyFresh["Vault status().next_id == 1 (fresh)"], "FAIL");

  const broken = statuses(vaultChecks(vaultReads({
    instance: vaultInstance(CAUSE_V2_WASM_HASH), version: ok(3),
    config: ok(vaultConfig({ cap_bps: 1000, timelock_ledgers: 0, signers: [GUARDIANS[0], GUARDIANS[0], GUARDIANS[1]] })),
  }), { signers: GUARDIANS, fresh: true }).checks);
  for (const label of ["Vault instance runs the audited WASM", "Vault version() == 4", "Vault config().cap_bps == 2000",
    "Vault config().timelock_ledgers == 20", "Vault config().signers are 3 distinct accounts", "Vault signers == the confirmed guardians"])
    assert.equal(broken[label], "FAIL", label);
  const missing = vaultChecks(vaultReads({ instance: ok(null), version: failed(), config: failed(), status: failed() }), { fresh: true });
  assert.equal(summarize(missing.checks).pass, 0);
  assert.equal(missing.token, null);

  // Before the cause deploy: a structurally perfect USDC vault run by other guardians (anyone can deploy one) fails.
  const parsed = parseVerifyArgs(["--predeploy", "cause", "--vault", NEW_VAULT, "--signers", JSON.stringify(GUARDIANS), "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR]);
  assert.ok(parsed.ok);
  const predeploy = verifyExpectations(parsed.value).vault!;
  const strangers = vaultChecks(vaultReads({ config: ok(vaultConfig({ signers: [account(11), account(12), account(13)] })) }), predeploy);
  assert.deepEqual(strangers.checks.filter(item => item.status === "FAIL").map(item => item.label), ["Vault signers == the confirmed guardians"]);
  // A vault someone already contributed to (contribute works while paused) is not a reason to discard a correct cause.
  const used = vaultChecks(vaultReads({ status: ok(vaultStatus({ balance: 1n, next_id: 2n })) }), predeploy);
  assert.equal(summarize(used.checks).fail, 0, JSON.stringify(used.checks));
  const readBack = parseVerifyArgs(["--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--signers", JSON.stringify(GUARDIANS), "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--vault-state-info"]);
  assert.ok(readBack.ok);
  const expected = verifyExpectations(readBack.value);
  assert.equal(summarize(vaultChecks(vaultReads({ status: ok(vaultStatus({ balance: 1n })) }), expected.vault!).checks).fail, 0);
  assert.equal(statuses(causeChecks(causeReads(causeStorage({ NextId: 2n })), expected.cause!).checks)["Cause storage NextId == 1 (fresh)"], "FAIL",
    "the cause stays strict while the vault state is INFO");
});

test("cause read-back: instance storage pins vault, fee receiver, attestor and NextId", () => {
  const expected = { vault: NEW_VAULT, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR, fresh: true };
  const fresh = causeChecks(causeReads(), expected);
  assert.equal(summarize(fresh.checks).fail, 0, JSON.stringify(fresh.checks));
  assert.equal(fresh.token, USDC_SAC); assert.equal(fresh.salapi, FEE_RECEIVER);
  assert.equal(pairingCheck(USDC_SAC, fresh.token).status, "PASS");

  // The live CABBME shape: XLM token, CB76 vault, the old fee receiver, NextId past 1.
  const legacyStorage = causeStorage({ Token: XLM_SAC, Vault: LEGACY_XLM_VAULT, Salapi: account(8), NextId: 54n });
  const legacy = causeChecks(causeReads(legacyStorage), { vault: LEGACY_XLM_VAULT, feeReceiver: account(8), attestor: ATTESTOR, fresh: false });
  assert.deepEqual(legacy.checks.filter(item => item.status === "FAIL").map(item => item.label),
    ["Cause token() == USDC SAC", "Cause storage Token == USDC SAC"]);
  assert.equal(statuses(legacy.checks)["Cause storage NextId"], "INFO");
  assert.equal(pairingCheck(XLM_SAC, legacy.token).status, "PASS", "CABBME and CB76 share the XLM token");

  const wrong = statuses(causeChecks(causeReads(causeStorage({ Vault: LEGACY_XLM_VAULT, Salapi: account(8), Attestor: Buffer.alloc(32, 1), NextId: 2n }),
    { version: ok(1), attestorKey: ok(Buffer.alloc(32, 1)) }), expected).checks);
  for (const label of ["Cause version() == 2", "Cause payout_attestation_key() == attestor", "Cause storage Vault == the given vault",
    "Cause storage Salapi == fee receiver", "Cause storage Attestor == attestor", "Cause storage NextId == 1 (fresh)"])
    assert.equal(wrong[label], "FAIL", label);
  // R2: a USDC cause pointed at the XLM vault strands every vault fee.
  assert.equal(pairingCheck(XLM_SAC, USDC_SAC).status, "FAIL");
  assert.equal(pairingCheck(null, USDC_SAC).status, "FAIL");
  const unread = causeChecks(causeReads(causeStorage(), { instance: failed(), token: failed() }), expected);
  assert.equal(statuses(unread.checks)["Cause instance runs the audited WASM"], "FAIL");
  assert.equal(unread.token, null);
});

test("the tooling stays read-only and imports no app module", () => {
  for (const file of ["web/scripts/usdc-deploy-args.mts", "web/scripts/verify-usdc-deployments.mts"]) {
    const code = source(file);
    assert.doesNotMatch(code, /from "(?:\.\.\/|@\/)/, `${file} imports app code`);
    assert.doesNotMatch(code, /sendTransaction|signTransaction|fromSecret|\.sign\(|Keypair\.random|friendbot|writeFile|appendFile/i, file);
    assert.deepEqual([...code.matchAll(/process\.env\.(\w+)/g)].map(match => match[1]).filter(name => name !== "STELLAR_SOURCE"), [], file);
  }
  const verify = source("web/scripts/verify-usdc-deployments.mts");
  assert.match(verify, /new rpc\.Server\(TESTNET_RPC_URL/);
  assert.doesNotMatch(verify, /server\.getLatestLedger\(/, "SDK 15.1 cannot decode current headers; Horizon gives the latest ledger");
  assert.match(verify, /horizon\("\/ledgers\?order=desc&limit=1"\)/);
  assert.equal(TESTNET_RPC_URL, "https://soroban-testnet.stellar.org");
  assert.equal(TESTNET_HORIZON_URL, "https://horizon-testnet.stellar.org");
});

const scripts = {
  vault: "scripts/deploy-disaster-v4-usdc-testnet.sh",
  cause: "scripts/deploy-cause-campaign-v2-usdc-testnet.sh",
} as const;

test("deploy scripts parse, reuse the audited WASM by hash and deploy only after --execute", () => {
  for (const [kind, path] of Object.entries(scripts)) {
    const syntax = spawnSync("bash", ["-n", join(root, path)], { encoding: "utf8" });
    assert.equal(syntax.status, 0, `${path}: ${syntax.stderr}`);
    const code = source(path);
    const body = code.split("\n").filter(line => !line.trimStart().startsWith("#")).join("\n");
    assert.ok(code.startsWith("#!/usr/bin/env bash\n"));
    assert.match(code, /^set -euo pipefail$/m);
    assert.ok(code.includes(`WASM_HASH="${kind === "vault" ? VAULT_V4_WASM_HASH : CAUSE_V2_WASM_HASH}"`));
    assert.ok(code.includes(`TOKEN="${USDC_SAC}"`));
    assert.ok(code.includes(`RPC_URL="${TESTNET_RPC_URL}"`));
    assert.ok(code.includes(`PASSPHRASE="${TESTNET_PASSPHRASE}"`));
    assert.match(body, /--wasm-hash "\$WASM_HASH"/);
    assert.match(body, /--rpc-url "\$RPC_URL"\s+--network-passphrase "\$PASSPHRASE"/);
    // Never rebuild, upload, alias, skip checks, touch app config or write any file.
    assert.doesNotMatch(body, /--wasm\s|cargo |contract (?:build|upload|install)|--ignore-checks|--alias|--salt/);
    assert.doesNotMatch(body, /\.env|vercel|web\/lib|lib\/server|sed -i|\btee\b|mainnet|Public Global/i);
    for (const match of body.matchAll(/\d?>+(?:&\d+|[^\s;|)&]*)/g)) assert.match(match[0], /^(?:>&2|2>&1|>\/dev\/null)$/, `${path} writes ${match[0]}`);
    // Order: offline + read-only checks, then print, then the dry-run exit, then the only deploy.
    const predeploy = body.indexOf(`verify-usdc-deployments.mts --predeploy ${kind}`);
    const command = body.indexOf("cmd=(stellar contract deploy");
    const dryRun = body.indexOf('if [[ "$EXECUTE" != "1" ]]; then');
    const dryExit = body.indexOf("exit 0", dryRun);
    const deploy = body.indexOf('output="$("${cmd[@]}")"');
    assert.ok(predeploy > 0 && predeploy < command && command < dryRun && dryRun < dryExit && dryExit < deploy, path);
    assert.equal(body.match(/"\$\{cmd\[@\]\}"/g)?.length, 1, `${path} runs the deploy command once`);
    assert.equal(body.match(/stellar contract/g)?.length, 1, `${path} has one stellar command`);
    assert.match(body, /unset STELLAR_NETWORK STELLAR_RPC_URL STELLAR_NETWORK_PASSPHRASE STELLAR_RPC_HEADERS/);
    assert.match(body, /--execute\) EXECUTE=1 ;;/);
  }
  const vault = source(scripts.vault);
  assert.match(vault, /--signers "\$USDC_VAULT_SIGNERS"\s+--token "\$TOKEN"\s+--cap_bps "\$CAP_BPS"\s+--timelock_ledgers "\$TIMELOCK_LEDGERS"\)/);
  assert.ok(vault.includes('CAP_BPS="2000"') && vault.includes('TIMELOCK_LEDGERS="20"'));
  const cause = source(scripts.cause);
  assert.match(cause, /--predeploy cause \\\n\s+--vault "\$USDC_VAULT_ID" \\\n\s+--signers "\$USDC_VAULT_SIGNERS" \\\n\s+--fee-receiver "\$USDC_CAUSE_SALAPI_FEE_RECEIVER" \\\n\s+--attestor "\$USDC_CAUSE_ATTESTOR_HEX"/);
  assert.match(cause, /--token "\$TOKEN"\s+--vault "\$USDC_VAULT_ID"\s+--salapi "\$USDC_CAUSE_SALAPI_FEE_RECEIVER"\s+--attestor "\$USDC_CAUSE_ATTESTOR_HEX"\)/);
});

type Fakes = {
  /** Exit status of each `node` call (the verifier) in order; unset runs the real verifier. */
  nodeExits?: number[];
  stellarOutput?: string;
  stellarExit?: number;
};

/** One call per line, arguments separated by U+001F, as the fake binaries log them. */
const calls = (log: string) => existsSync(log)
  ? readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => line.split("\u001f").slice(0, -1)) : [];

function runScript(path: string, env: Record<string, string>, args: string[] = [], fakes: Fakes = {}) {
  const bin = mkdtempSync(join(tmpdir(), "salapi-usdc-deploy-"));
  const stellarLog = join(bin, "stellar-calls.log");
  const nodeLog = join(bin, "node-calls.log");
  const logArgs = (log: string) => `printf '%s\\037' "$@" >> "${log}"\nprintf '\\n' >> "${log}"\n`;
  writeFileSync(join(bin, "stellar-output.txt"), fakes.stellarOutput ?? "");
  writeFileSync(join(bin, "stellar"), `#!/bin/sh\n${logArgs(stellarLog)}cat "${join(bin, "stellar-output.txt")}"\nexit ${fakes.stellarExit ?? (fakes.stellarOutput === undefined ? 97 : 0)}\n`);
  chmodSync(join(bin, "stellar"), 0o755);
  if (fakes.nodeExits) {
    const cases = fakes.nodeExits.map((code, index) => `  ${index + 1}) exit ${code} ;;\n`).join("");
    writeFileSync(join(bin, "node"), `#!/bin/sh\n${logArgs(nodeLog)}n=$(wc -l < "${nodeLog}" | tr -d ' ')\ncase "$n" in\n${cases}esac\nexit 99\n`);
    chmodSync(join(bin, "node"), 0o755);
  }
  try {
    const result = spawnSync("bash", [join(root, path), ...args], {
      cwd: web, encoding: "utf8", timeout: 120_000,
      // A minimal environment: no STELLAR_* or app variable leaks in from the caller.
      env: { PATH: [bin, dirname(process.execPath), process.env.PATH ?? ""].join(delimiter), HOME: process.env.HOME ?? bin, NODE_ENV: "test", ...env },
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}`, stellarCalled: existsSync(stellarLog),
      stellarCalls: calls(stellarLog), nodeCalls: calls(nodeLog) };
  } finally { rmSync(bin, { recursive: true, force: true }); }
}

test("deploy scripts refuse bad input before any network read and never reach the stellar CLI", () => {
  const signers = JSON.stringify(GUARDIANS);
  const secret = Keypair.random().secret();
  const vaultCases: [Record<string, string>, string[], number | null, RegExp][] = [
    [{ USDC_VAULT_SIGNERS: signers }, [], 1, /STELLAR_SOURCE/],
    [{ STELLAR_SOURCE: "salapi-deployer" }, [], 1, /USDC_VAULT_SIGNERS/],
    [{ STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_SIGNERS: signers }, ["--yes"], 2, /Unknown argument: --yes/],
    [{ STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_SIGNERS: JSON.stringify([GUARDIANS[0], GUARDIANS[0], GUARDIANS[1]]) }, ["--execute"], 2, /three distinct/],
    [{ STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_SIGNERS: JSON.stringify(GUARDIANS.slice(1)) }, ["--execute"], 2, /exactly 3 guardians/],
    [{ STELLAR_SOURCE: secret, USDC_VAULT_SIGNERS: signers }, ["--execute"], 2, /looks like a secret key/],
    [{}, ["--help"], 0, /--execute/],
  ];
  for (const [env, args, status, message] of vaultCases) {
    const result = runScript(scripts.vault, env, args);
    assert.equal(result.status, status, result.output);
    assert.match(result.output, message);
    assert.equal(result.stellarCalled, false);
    assert.equal(result.output.includes(secret), false, "a secret given as STELLAR_SOURCE is never echoed");
    assert.doesNotMatch(result.output, /Command:|PASS {2}/, "nothing printed or read before validation");
  }
  const good = { STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_ID: NEW_VAULT, USDC_VAULT_SIGNERS: signers, USDC_CAUSE_SALAPI_FEE_RECEIVER: FEE_RECEIVER, USDC_CAUSE_ATTESTOR_HEX: ATTESTOR };
  const withoutSigners = Object.fromEntries(Object.entries(good).filter(([name]) => name !== "USDC_VAULT_SIGNERS"));
  const causeCases: [Record<string, string>, number, RegExp][] = [
    [withoutSigners, 1, /USDC_VAULT_SIGNERS/],
    [{ ...good, USDC_VAULT_SIGNERS: JSON.stringify(GUARDIANS.slice(1)) }, 2, /exactly 3 guardians/],
    [{ ...good, STELLAR_SOURCE: secret.toLowerCase() }, 2, /looks like a secret key/],
    [{ ...good, USDC_VAULT_ID: LEGACY_XLM_VAULT }, 2, /XLM Vault v4 \(CB76…\)[\s\S]*stranded forever/],
    [{ ...good, USDC_VAULT_ID: USDC_SAC }, 2, /token contract/],
    [{ ...good, USDC_CAUSE_SALAPI_FEE_RECEIVER: contract(6) }, 2, /not a contract/],
    [{ ...good, USDC_CAUSE_ATTESTOR_HEX: ATTESTOR.toUpperCase() }, 2, /64 lowercase hex/],
    [{ ...good, USDC_CAUSE_ATTESTOR_HEX: "0".repeat(64) }, 2, /all zeroes/],
    [{ ...good, STELLAR_SOURCE: account(3) }, 2, /cannot sign/],
    [{ ...good, USDC_VAULT_ID: "" }, 1, /USDC_VAULT_ID/],
  ];
  for (const [env, status, message] of causeCases) {
    const result = runScript(scripts.cause, env, ["--execute"]);
    assert.equal(result.status, status, result.output);
    assert.match(result.output, message);
    assert.equal(result.stellarCalled, false);
    assert.equal(result.output.toLowerCase().includes(secret.toLowerCase()), false);
    assert.doesNotMatch(result.output, /Command:|PASS {2}/);
  }
});

test("deploy scripts past the checks: dry run prints only, --execute deploys once, parses the id and reads it back", () => {
  const signers = JSON.stringify(GUARDIANS);
  const verifier = "scripts/verify-usdc-deployments.mts";
  const vaultEnv = { STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_SIGNERS: signers };
  const causeEnv = { ...vaultEnv, USDC_VAULT_ID: NEW_VAULT, USDC_CAUSE_SALAPI_FEE_RECEIVER: FEE_RECEIVER, USDC_CAUSE_ATTESTOR_HEX: ATTESTOR };
  const deployed = (id: string) => `Simulating deploy transaction…\nDeployed!\n${id}\n`;
  const both = [[scripts.vault, vaultEnv], [scripts.cause, causeEnv]] as const;

  // A failing pre-deploy check refuses before anything is printed or deployed.
  for (const [path, env] of both) {
    const refused = runScript(path, env, ["--execute"], { nodeExits: [1], stellarOutput: deployed(NEW_CAUSE) });
    assert.equal(refused.status, 1, refused.output);
    assert.equal(refused.stellarCalled, false, path);
    assert.doesNotMatch(refused.output, /Command:/);
  }

  // Dry run: the pre-deploy check with the confirmed guardians, the printed command, no CLI call.
  const dry = runScript(scripts.cause, causeEnv, [], { nodeExits: [0], stellarOutput: deployed(NEW_CAUSE) });
  assert.equal(dry.status, 0, dry.output);
  assert.deepEqual(dry.nodeCalls, [["--experimental-strip-types", verifier, "--predeploy", "cause", "--vault", NEW_VAULT,
    "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR]]);
  assert.match(dry.output, new RegExp(`Command:\\n  stellar contract deploy --wasm-hash ${CAUSE_V2_WASM_HASH} --source-account salapi-deployer`));
  assert.match(dry.output, /Dry run: nothing was deployed/);
  assert.equal(dry.stellarCalled, false);

  // --execute: one deploy, then the read-back with the guardians, the vault state as INFO and the cause strict.
  const cause = runScript(scripts.cause, causeEnv, ["--execute"], { nodeExits: [0, 0], stellarOutput: deployed(NEW_CAUSE) });
  assert.equal(cause.status, 0, cause.output);
  assert.deepEqual(cause.stellarCalls, [["contract", "deploy", "--wasm-hash", CAUSE_V2_WASM_HASH, "--source-account", "salapi-deployer",
    "--rpc-url", TESTNET_RPC_URL, "--network-passphrase", TESTNET_PASSPHRASE, "--",
    "--token", USDC_SAC, "--vault", NEW_VAULT, "--salapi", FEE_RECEIVER, "--attestor", ATTESTOR]]);
  assert.match(cause.output, new RegExp(`USDC_CAUSE_ID=${NEW_CAUSE}`));
  assert.deepEqual(cause.nodeCalls[1], ["--experimental-strip-types", verifier, "--vault", NEW_VAULT, "--cause", NEW_CAUSE,
    "--signers", signers, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--vault-state-info"]);
  const readBack = parseVerifyArgs(cause.nodeCalls[1].slice(2));
  assert.ok(readBack.ok, JSON.stringify(readBack));
  assert.deepEqual(verifyExpectations(readBack.value), {
    vault: { signers: GUARDIANS, fresh: false },
    cause: { vault: NEW_VAULT, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR, fresh: true },
  });
  assert.match(cause.output, /Next: record both ids/);

  // A failing read-back: the new id is never pinned, and the re-run command is pasteable.
  const badReadBack = runScript(scripts.cause, causeEnv, ["--execute"], { nodeExits: [0, 1], stellarOutput: deployed(NEW_CAUSE) });
  assert.equal(badReadBack.status, 1, badReadBack.output);
  assert.match(badReadBack.output, new RegExp(`do not pin ${NEW_CAUSE}`));
  assert.match(badReadBack.output, /cd web && node --experimental-strip-types \S+ --vault \S+ --cause \S+ --signers '\["G[^']+"\]' .* --vault-state-info/);
  assert.doesNotMatch(badReadBack.output, /Next: record/);

  // CLI output whose last line is not a contract id: refuse, and read back nothing.
  for (const [path, env] of both) {
    const noId = runScript(path, env, ["--execute"], { nodeExits: [0, 0], stellarOutput: "error: transaction simulation failed\n" });
    assert.equal(noId.status, 1, noId.output);
    assert.match(noId.output, /Do not pin anything/);
    assert.equal(noId.nodeCalls.length, 1, `${path}: no read-back of an unknown id`);
  }
  // A failing CLI stops the script (set -e) before any id is printed.
  const cliFailed = runScript(scripts.vault, vaultEnv, ["--execute"], { nodeExits: [0], stellarOutput: "", stellarExit: 3 });
  assert.equal(cliFailed.status, 3, cliFailed.output);
  assert.doesNotMatch(cliFailed.output, /USDC_VAULT_ID=/);

  // Vault --execute: the constructor arguments, then a strict fresh read-back with the guardians.
  const vault = runScript(scripts.vault, vaultEnv, ["--execute"], { nodeExits: [0, 0], stellarOutput: deployed(NEW_VAULT) });
  assert.equal(vault.status, 0, vault.output);
  assert.deepEqual(vault.nodeCalls[0], ["--experimental-strip-types", verifier, "--predeploy", "vault", "--signers", signers]);
  assert.deepEqual(vault.stellarCalls[0].slice(0, 4), ["contract", "deploy", "--wasm-hash", VAULT_V4_WASM_HASH]);
  assert.deepEqual(vault.stellarCalls[0].slice(-9), ["--", "--signers", signers, "--token", USDC_SAC, "--cap_bps", "2000", "--timelock_ledgers", "20"]);
  assert.deepEqual(vault.nodeCalls[1], ["--experimental-strip-types", verifier, "--vault", NEW_VAULT, "--signers", signers]);
  assert.match(vault.output, new RegExp(`USDC_VAULT_ID=${NEW_VAULT}`));
  assert.match(vault.output, /USDC_VAULT_SIGNERS/);
});

test("the verifier exits 2 on bad arguments without reading the network", () => {
  const run = (...argv: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", "scripts/verify-usdc-deployments.mts", ...argv],
    { cwd: web, encoding: "utf8", timeout: 120_000 });
  const none = run();
  assert.equal(none.status, 2); assert.match(none.stderr, /verification needs --vault[\s\S]*Nothing was read or deployed/);
  assert.doesNotMatch(none.stdout, /PASS|FAIL/);
  assert.equal(run("--vault", "CB76").status, 2);
  const help = run("--help");
  assert.equal(help.status, 0); assert.match(help.stdout, /--skip-fresh-state/);
});

test("doc fixes: the Cause v2 deploy hash is the real 64-character one and the ignored contract env is gone", () => {
  const attestation = source("docs/operations/cause-campaign-v2-attestation.md");
  assert.ok(attestation.includes("tx/3bc0147799c3172c5d72d26ffd20124dba229dabea7e01247b844365bc8047e7)"));
  assert.ok(attestation.includes("da47667677c200218b54dabd49bf9a2ffbfad2e81bf1e1fe09aa39f765b06f33"));
  assert.equal(attestation.includes("dabe7a01247b"), false, "the 63-character hash was a broken explorer link");
  for (const hash of attestation.match(/\b[0-9a-f]{60,70}\b/g) ?? []) assert.equal(hash.length, 64, hash);
  assert.doesNotMatch(source("CLAUDE.md"), /CAUSE_CAMPAIGN_V2_CONTRACT_ID/);
  assert.doesNotMatch(source("web/.env.example"), /CAUSE_CAMPAIGN_V2_CONTRACT_ID/);
});

test("Cause v3 read-back (K14): --cause-wasm-hash expects that bytecode and version() 3", () => {
  const V3_HASH = "ab".repeat(32);
  const parsed = parseVerifyArgs(["--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR,
    "--cause-wasm-hash", V3_HASH, "--vault-state-info"]);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  const expected = verifyExpectations(parsed.value).cause!;
  assert.equal(expected.wasmHash, V3_HASH);
  const v3 = causeReads(causeStorage(), { instance: ok({ wasmHash: V3_HASH, liveUntil: 9_000_000, storage: causeStorage() } as InstanceRead), version: ok(3) });
  assert.equal(summarize(causeChecks(v3, expected).checks).fail, 0, JSON.stringify(causeChecks(v3, expected).checks));
  // The Cause v2 bytecode, or version() 2, is not the K14 contract.
  const asV2 = statuses(causeChecks(causeReads(), expected).checks);
  assert.equal(asV2["Cause instance runs the audited WASM"], "FAIL");
  assert.equal(asV2["Cause version() == 3"], "FAIL");
  // Without the flag nothing changes for the Cause v2 deployments.
  assert.equal(statuses(causeChecks(causeReads(), { vault: NEW_VAULT, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR, fresh: true }).checks)["Cause version() == 2"], "PASS");
  for (const argv of [
    ["--vault", NEW_VAULT, "--cause-wasm-hash", V3_HASH],
    ["--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--cause-wasm-hash", "AB".repeat(32)],
    ["--vault", NEW_VAULT, "--cause", NEW_CAUSE, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--cause-wasm-hash", CAUSE_V2_WASM_HASH],
    ["--predeploy", "cause", "--vault", NEW_VAULT, "--signers", JSON.stringify(GUARDIANS), "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--cause-wasm-hash", V3_HASH],
  ]) assert.equal(parseVerifyArgs(argv).ok, false, argv.join(" "));
});

test("Cause v5 deploy script: pinned authority in constructor order, CI WASM by sha256, refusals before any CLI call", () => {
  const path = "scripts/deploy-cause-campaign-v5-usdc-testnet.sh";
  const syntax = spawnSync("bash", ["-n", join(root, path)], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
  const code = source(path);
  const body = code.split("\n").filter(line => !line.trimStart().startsWith("#")).join("\n");
  // 2% for Salapi (Ariq, 24 Dec 2026): the constructor's `vault` is a second Salapi wallet, never the Disaster Vault.
  const pinned = { SALAPI_SECOND: "GBPAVUXDTD5KM6WI2X4AUQGJA55J5JUPF4UI7LBKVAY4RNNW25LUK5FA", SALAPI: FEE_RECEIVER, ATTESTOR: ATTESTOR_V5,
    ADMIN: "GDAFWOMNJCODYTZAYOPECGV53OZUECOJA2N6FYTNHJRHLWLTKRXWRLCI" };
  for (const line of [`TOKEN="${USDC_SAC}"`, ...Object.entries(pinned).map(([name, value]) => `${name}="${value}"`),
    `RPC_URL="${TESTNET_RPC_URL}"`, `PASSPHRASE="${TESTNET_PASSPHRASE}"`]) assert.ok(code.includes(line), line);
  // The constructor arguments follow lib.rs's __constructor order.
  assert.match(source("contracts/cause-campaign-v5/src/lib.rs"),
    /fn __constructor\(\s*env: Env,\s*token: Address,\s*vault: Address,\s*salapi: Address,\s*attestor: BytesN<32>,\s*admin: Address,\s*\)/);
  assert.match(body, /ctor=\(-- --token "\$TOKEN" --vault "\$SALAPI_SECOND" --salapi "\$SALAPI" --attestor "\$ATTESTOR" --admin "\$ADMIN"\)/);
  // Never builds, skips checks, aliases, touches app config, writes a file or leaves Testnet.
  assert.doesNotMatch(body, /cargo |--ignore-checks|--alias|\.env|vercel|web\/lib|sed -i|\btee\b|mainnet|Public Global/i);
  for (const match of body.matchAll(/\d?>+(?:&\d+|[^\s;|)&]*)/g)) assert.match(match[0], /^(?:>&2|2>&1|>\/dev\/null)$/, match[0]);
  // Order: the pre-deploy checks, then the dry-run exit, then the upload, the fee cap and the only deploy.
  const dryExit = body.indexOf("exit 0", body.indexOf('if [[ "$EXECUTE" != "1" ]]; then'));
  const upload = body.indexOf('uploaded="$("${upload[@]}"');
  const cap = body.indexOf('if [[ "$fee" -gt $(( MAX_FEE_XLM * 10000000 )) ]]; then');
  const deploy = body.indexOf('output="$("${deploy[@]}")"');
  assert.match(body, /for receiver in "\$SALAPI" "\$SALAPI_SECOND"; do\s+node [^\n]+verify-usdc-deployments\.mts --preflight/, "both fee wallets are checked");
  assert.ok(body.indexOf("--preflight") < dryExit, "checks before the dry-run exit");
  assert.doesNotMatch(body, /CCYTNWES|USDC_VAULT/, "no Disaster Vault");
  assert.ok(dryExit < upload && upload < cap && cap < deploy, "upload, then the fee cap, then the deploy");
  // Printed once for the operator, run once.
  assert.equal(body.match(/"\$\{deploy\[@\]\}"/g)?.length, 2);
  assert.ok(body.includes("printf ' %q' \"${deploy[@]}\"; echo"), "the deploy command is printed");
  assert.match(body, /--send=no/);

  const bin = mkdtempSync(join(tmpdir(), "salapi-v5-wasm-"));
  try {
    const wasm = join(bin, "cause_campaign_v5.wasm");
    writeFileSync(wasm, "not a real wasm");
    const sha = "0".repeat(64);
    const good = { STELLAR_SOURCE: "salapi-cause-v5-deployer", USDC_CAUSE_SECOND_FEE_RECEIVER: pinned.SALAPI_SECOND,
      USDC_CAUSE_SALAPI_FEE_RECEIVER: pinned.SALAPI, USDC_CAUSE_ATTESTOR_HEX: pinned.ATTESTOR, CAUSE_V5_ADMIN_PUBLIC: pinned.ADMIN };
    const args = ["--wasm", wasm, "--wasm-sha256", sha];
    const cases: [Record<string, string>, string[], number, RegExp][] = [
      [{ ...good, STELLAR_SOURCE: account(9) }, args, 2, /must be a Stellar CLI alias, never a key/],
      [{ ...good, STELLAR_SOURCE: "ab".repeat(32) }, args, 2, /must be a Stellar CLI alias, never a key/],
      [{ ...good, USDC_CAUSE_SECOND_FEE_RECEIVER: pinned.SALAPI }, args, 2, /USDC_CAUSE_SECOND_FEE_RECEIVER is not the pinned/],
      [{ ...good, USDC_CAUSE_SALAPI_FEE_RECEIVER: account(5) }, args, 2, /USDC_CAUSE_SALAPI_FEE_RECEIVER is not the pinned/],
      [{ ...good, USDC_CAUSE_ATTESTOR_HEX: ATTESTOR.toUpperCase() }, args, 2, /not the pinned attestor/],
      [{ ...good, CAUSE_V5_ADMIN_PUBLIC: "GBZOL54MAORZJKEDFGRIK25QZWBXLO2B4FKSSIOOZAYU7E4XOKQ4OBN5" }, args, 2, /not the pinned admin/],
      [Object.fromEntries(Object.entries(good).filter(([name]) => name !== "CAUSE_V5_ADMIN_PUBLIC")), args, 1, /CAUSE_V5_ADMIN_PUBLIC/],
      [good, ["--wasm-sha256", sha], 2, /--wasm PATH is required/],
      [good, ["--wasm", wasm, "--wasm-sha256", "AB".repeat(32)], 2, /64 lowercase hex/],
      [good, [...args, "--execute"], 2, /--max-fee-xlm/],
      [good, [...args, "--execute", "--max-fee-xlm", "0"], 2, /--max-fee-xlm/],
      [good, args, 1, /is not the expected 0{64}/],
      [good, [...args, "--yes"], 2, /Unknown argument: --yes/],
    ];
    for (const [env, argv, status, message] of cases) {
      const result = runScript(path, env, argv);
      assert.equal(result.status, status, result.output);
      assert.match(result.output, message);
      assert.equal(result.stellarCalled, false, "refused before any CLI call");
      assert.doesNotMatch(result.output, /Commands:|PASS {2}/);
    }
  } finally { rmSync(bin, { recursive: true, force: true }); }
});
