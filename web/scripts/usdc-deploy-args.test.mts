// Offline tests for the USDC deploy tooling. No RPC, Horizon, CLI identity or
// deploy: the shell scripts run only with inputs they must refuse before any
// network read, and a fake `stellar` on PATH proves the CLI is never invoked.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Asset, Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import {
  CAUSE_V2_WASM_HASH, LEGACY_XLM_CAUSE, LEGACY_XLM_VAULT, MIN_CODE_TTL_LEDGERS, TESTNET_HORIZON_URL, TESTNET_PASSPHRASE,
  TESTNET_RPC_URL, USDC_ISSUER, USDC_SAC, VAULT_V4_WASM_HASH, WARN_CODE_TTL_LEDGERS, XLM_SAC,
  attestorAccount, attestorError, causeChecks, codeTtlCheck, derivedUsdcSac, fundedAccountCheck, issuerFlagChecks,
  pairingCheck, parseVaultSigners, parseVerifyArgs, sourceAliasError, summarize, trustlineCheck,
  validateCauseDeployInput, vaultChecks, xlmToStroops,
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
  for (const value of [undefined, "", "   ", secret, ` ${secret} `, "word ".repeat(12).trim(), account(1), contract(1), "-flag", "a;rm", "x".repeat(65)]) {
    const error = sourceAliasError(value);
    assert.ok(error, `refuses ${JSON.stringify(value?.slice(0, 3))}`);
    assert.equal(error.includes(secret), false);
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
    { mode: "preflight", fresh: true, help: false, vault: undefined, cause: undefined, feeReceiver: FEE_RECEIVER, attestor: ATTESTOR });
  assert.deepEqual(value("--predeploy", "vault", "--signers", signers).signers, GUARDIANS);
  assert.equal(value("--predeploy", "cause", "--vault", NEW_VAULT, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR).mode, "predeploy-cause");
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
  assert.match(errors("--predeploy", "cause", "--vault", LEGACY_XLM_VAULT, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR), /stranded forever/);
  assert.match(errors("--predeploy", "cause", "--vault", NEW_VAULT, "--fee-receiver", FEE_RECEIVER, "--attestor", ATTESTOR, "--cause", NEW_CAUSE), /--cause is not used with --predeploy cause/);
  assert.match(errors("--predeploy", "vault", "--signers", signers, "--skip-fresh-state"), /--skip-fresh-state is not used/);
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

  assert.equal(xlmToStroops("10000.0000000"), 100_000_000_000n);
  assert.equal(xlmToStroops("0.5"), 5_000_000n);
  assert.equal(xlmToStroops("1"), 10_000_000n);
  for (const value of ["1.00000001", "-1", "1e3", "", 1, null]) assert.equal(xlmToStroops(value), null);
  const funded = (balance: string) => fundedAccountCheck("Attestor funded", account(2), ok({ balances: [{ asset_type: "native", balance }] }), 10_000_000n);
  assert.equal(funded("1.0000000").status, "PASS");
  assert.equal(funded("0.9999999").status, "FAIL");
  assert.equal(fundedAccountCheck("Attestor funded", account(2), ok(null), 1n).status, "FAIL");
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
});

const causeStorage = (patch: Record<string, unknown> = {}) => ({
  Token: USDC_SAC, Vault: NEW_VAULT, Salapi: FEE_RECEIVER, Attestor: Buffer.from(ATTESTOR, "hex"), NextId: 1n, ...patch,
});
const causeReads = (storage = causeStorage(), patch: Partial<Parameters<typeof causeChecks>[0]> = {}) => ({
  instance: ok({ wasmHash: CAUSE_V2_WASM_HASH, liveUntil: 9_000_000, storage } as InstanceRead),
  version: ok(2), token: ok(storage.Token), attestorKey: ok(Buffer.from(ATTESTOR, "hex")), ...patch,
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
  assert.match(cause, /--predeploy cause \\\n\s+--vault "\$USDC_VAULT_ID" \\\n\s+--fee-receiver "\$USDC_CAUSE_SALAPI_FEE_RECEIVER" \\\n\s+--attestor "\$USDC_CAUSE_ATTESTOR_HEX"/);
  assert.match(cause, /--token "\$TOKEN"\s+--vault "\$USDC_VAULT_ID"\s+--salapi "\$USDC_CAUSE_SALAPI_FEE_RECEIVER"\s+--attestor "\$USDC_CAUSE_ATTESTOR_HEX"\)/);
});

function runScript(path: string, env: Record<string, string>, args: string[] = []) {
  const bin = mkdtempSync(join(tmpdir(), "salapi-usdc-deploy-"));
  const log = join(bin, "stellar-calls.log");
  writeFileSync(join(bin, "stellar"), `#!/bin/sh\necho "$*" >> "${log}"\nexit 97\n`);
  chmodSync(join(bin, "stellar"), 0o755);
  try {
    const result = spawnSync("bash", [join(root, path), ...args], {
      cwd: web, encoding: "utf8", timeout: 30_000,
      // A minimal environment: no STELLAR_* or app variable leaks in from the caller.
      env: { PATH: [bin, dirname(process.execPath), process.env.PATH ?? ""].join(delimiter), HOME: process.env.HOME ?? bin, NODE_ENV: "test", ...env },
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}`, stellarCalled: existsSync(log) };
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
  const good = { STELLAR_SOURCE: "salapi-deployer", USDC_VAULT_ID: NEW_VAULT, USDC_CAUSE_SALAPI_FEE_RECEIVER: FEE_RECEIVER, USDC_CAUSE_ATTESTOR_HEX: ATTESTOR };
  const causeCases: [Record<string, string>, number, RegExp][] = [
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
    assert.doesNotMatch(result.output, /Command:|PASS {2}/);
  }
});

test("the verifier exits 2 on bad arguments without reading the network", () => {
  const run = (...argv: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", "scripts/verify-usdc-deployments.mts", ...argv],
    { cwd: web, encoding: "utf8", timeout: 30_000 });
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
