// The USDC grant backfill script (scripts/backfill-usdc-grants.mts; DESIGN.md §1.6 "Backfill" and PR-15; CRITIQUE [C5]
// [C6] [C7]). The script runs against the app's real grant path (lib/server/usdcGrants.ts and the shared treasury
// module), a memory Supabase that enforces the usdc_grants constraints and a fake Testnet that applies what is
// submitted. No network, no database, no keys beyond random Testnet key pairs made here.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import * as money from "../lib/money.ts";
import { createMemorySupabase, createTestnet, FRIENDBOT, loadModule, plain, UNITS, USDC_ISSUER, USDC_SAC } from "./usdc-treasury-fixture.mts";
import {
  DEFAULT_BATCH_SIZE, MAX_CLOCK_SKEW_MS, USAGE, UsageError, envFileProblems, loadBackfillApp, main, maskAddress, parseBackfillArgs,
  parseExcludeList, projectHash, redactLine, runBackfill, supabaseProjectRef, type BackfillApp, type BackfillSummary,
} from "./backfill-usdc-grants.mts";

const USDC = new Asset("USDC", USDC_ISSUER);
const SINCE = "2026-12-01T00:00:00.000Z";
const OLD = (minute: number) => `2026-11-20T08:${String(minute).padStart(2, "0")}:00.000Z`;
const REF = "abcdefghijklmnopqrst";
const today = () => new Date().toISOString().slice(0, 10);
const nowSeconds = () => Math.floor(Date.now() / 1000);
const hex = (tx: Transaction) => Buffer.from(tx.hash()).toString("hex");
const APPLY = () => ["--project", REF, "--apply", "--owner-go", today(), "--treasury-production-only"];

type UserAccount = "native" | "trustline" | "unauthorized" | "full" | "missing";

type HarnessOptions = {
  env?: Record<string, string | undefined>; treasuryUsdc?: bigint; treasuryXlm?: bigint; skewMs?: number;
  /** Seconds Horizon's reported close time trails the moment a poll first sees the ledger (ingest delay). */
  closeLagSeconds?: number;
  /** The fresh test sign-up the runbook requires before the backfill (§1): its epoch is Production's. null: none. */
  signupEpoch?: number | null;
  /** A frozen local clock, 500 ms into a whole second (plus skewMs), and ledgers that close on that second: exact bounds. */
  frozenClock?: boolean;
};

function harness(options: HarnessOptions = {}) {
  const net = createTestnet();
  const db = createMemorySupabase();
  const treasury = Keypair.random();
  net.account(treasury.publicKey(), { usdc: net.usdcLine({ balance: options.treasuryUsdc ?? 16_000n * UNITS }),
    native: options.treasuryXlm ?? 7_100n * UNITS, subentries: 1 });
  const env: Record<string, string | undefined> = {
    USDC_GRANT_MODE: "signup", USDC_GRANT_SINCE: SINCE,
    REFERRAL_REWARD_TREASURY_SECRET: treasury.secret(), REFERRAL_REWARD_TREASURY_PUBLIC: treasury.publicKey(),
    NEXT_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`, NEXT_PUBLIC_SUPABASE_ANON_KEY: `anon-${randomUUID()}`,
    SUPABASE_SERVICE_ROLE_KEY: `service-role-${randomUUID()}`, WALLET_ENC_KEY: randomBytes(32).toString("base64"),
    ...options.env,
  };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  const wallets = new Map<string, Keypair>();
  const calls = { signers: 0, friendbot: 0, provisions: 0 };
  const globals = { fetch: net.fetch, process: { env } };
  const common = { "server-only": {}, "node:crypto": { randomUUID }, "@stellar/stellar-sdk": net.sdk, "@/lib/supabase/admin": { createSupabaseAdmin: () => db } };
  const usdcLib = loadModule("../lib/usdc.ts", { "./wallet-activity": { USDC_TESTNET_ISSUER: USDC_ISSUER, USDC_TESTNET_SAC: USDC_SAC } });
  const usdcWallet = loadModule<BackfillApp["wallet"]>("../lib/server/usdcWallet.ts", { "server-only": {}, "@stellar/stellar-sdk": net.sdk, "@/lib/money": money, "@/lib/usdc": usdcLib }, globals);
  const available = loadModule("../lib/available-balance.ts", { "./money": money });
  const treasuryModule = loadModule<BackfillApp["treasury"]>("../lib/server/usdcTreasury.ts", common, globals);
  const grants = loadModule<BackfillApp["grants"]>("../lib/server/usdcGrants.ts", {
    ...common,
    "@/lib/available-balance": available,
    "@/lib/server/usdcWallet": usdcWallet,
    "@/lib/server/usdcTreasury": treasuryModule,
    "@/lib/server/walletCrypto": {},
    "@/lib/server/userWallet": { async loadCustodialSigner(userId: string) {
      calls.signers++;
      const keypair = wallets.get(userId);
      if (!keypair) return { ok: false, reason: "no_wallet" };
      return { ok: true, signer: { publicKey: keypair.publicKey(), secret: keypair.secret(), demo: false }, createdAt: null };
    },
    async ensureWalletAccount(signer: { publicKey: string }) {
      calls.friendbot++;
      await net.fetch(`${FRIENDBOT}/?addr=${signer.publicKey}`);
      return net.accounts.get(signer.publicKey)!.native;
    } },
  }, globals);
  // Count every provision call the script makes, without changing what it does.
  const counted: BackfillApp["grants"] = { ...grants, async provisionUsdcGrant(userId, origin) { calls.provisions++; return grants.provisionUsdcGrant(userId, origin); } };
  const app: BackfillApp = { env, admin: () => db as unknown as ReturnType<BackfillApp["admin"]>, grants: counted, treasury: treasuryModule, wallet: usdcWallet };

  let minute = 0;
  function user(fields: { createdAt?: string; account?: UserAccount; anonymous?: boolean; auth?: boolean; publicKey?: string } = {}) {
    const id = randomUUID();
    const keypair = Keypair.random();
    if (fields.auth !== false) db.memory.addUser(id, { is_anonymous: fields.anonymous ?? false });
    wallets.set(id, keypair);
    db.memory.rows("wallets").push({ user_id: id, public_key: fields.publicKey ?? keypair.publicKey(), secret_cipher: "fixture",
      created_at: fields.createdAt ?? OLD(minute++) });
    const account = fields.account ?? "native";
    if (account !== "missing") net.account(keypair.publicKey(), {
      native: 10_000n * UNITS, subentries: account === "native" ? 0 : 1,
      usdc: account === "native" ? null : net.usdcLine(account === "unauthorized" ? { authorized: false }
        : account === "full" ? { limit: 150n * UNITS, balance: 60n * UNITS } : { balance: 5n * UNITS }),
    });
    return { id, keypair };
  }
  const grantRow = (id: string, epoch = Number(env.USDC_GRANT_EPOCH ?? "1")) =>
    db.memory.rows("usdc_grants").find(row => row.user_id === id && row.network_epoch === epoch) as Record<string, unknown> | undefined;
  // The fresh test sign-up of runbook §1, granted by the app a day ago (outside the daily cap's window).
  const signupEpoch = options.signupEpoch === undefined ? Number(env.USDC_GRANT_EPOCH ?? "1") : options.signupEpoch;
  if (signupEpoch !== null) {
    const day = new Date(Date.now() - 25 * 3_600_000).toISOString();
    db.memory.rows("usdc_grants").push({ user_id: randomUUID(), network_epoch: signupEpoch, wallet_public_key: Keypair.random().publicKey(),
      network: "testnet", asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "signup", status: "paid", skip_reason: null,
      with_trustline: true, attempt: 0, treasury_public_key: treasury.publicKey(), transaction_hash: randomBytes(32).toString("hex"),
      transaction_xdr: "AAAA", previous_hashes: [], lease_token: null, lease_until: null, submitted_at: day, created_at: day, updated_at: day });
  }
  const lock = () => db.memory.rows("referral_reward_treasury_lock")[0] as Record<string, unknown>;
  const usdcOf = (keypair: Keypair) => net.accounts.get(keypair.publicKey())?.usdc?.balance ?? null;
  const lines: string[] = [];
  const skewMs = { value: options.skewMs ?? 0 };
  const closeLag = options.closeLagSeconds ?? 0;
  const frozenSecond = Math.floor(Date.now() / 1000);
  async function run(args: string[], extra: { envProblems?: string[]; files?: Record<string, string> } = {}): Promise<{ summary: BackfillSummary; output: string }> {
    lines.length = 0;
    const summary = await runBackfill(parseBackfillArgs(args), {
      app,
      now: () => (options.frozenClock ? frozenSecond * 1000 + 500 : Date.now()) + skewMs.value,
      // A poll interval passes: the fake Testnet closes a new ledger now (real time, less the ingest lag), so the clock
      // check sees it.
      sleep: async () => { net.state.ledger += 1; net.state.closeTime = (options.frozenClock ? frozenSecond : nowSeconds()) - closeLag; },
      log: line => lines.push(line),
      envProblems: extra.envProblems,
      readFile: path => { if (!extra.files || !(path in extra.files)) throw new Error("ENOENT"); return extra.files[path]; },
    });
    return { summary, output: lines.join("\n") };
  }
  return { net, db, env, app, treasury, calls, user, grantRow, lock, usdcOf, run, skewMs };
}
type Harness = ReturnType<typeof harness>;

/** A grant envelope as the grant path builds it, signed by the treasury and the user. */
function craft(h: Harness, userKey: Keypair, options: { maxTime?: number; sequenceOffset?: bigint } = {}) {
  const treasury = h.net.accounts.get(h.treasury.publicKey())!;
  const tx = new TransactionBuilder(new Account(h.treasury.publicKey(), (treasury.sequence + (options.sequenceOffset ?? 0n)).toString()), {
    fee: "100", networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime: options.maxTime ?? nowSeconds() + 120 },
  }).addOperation(Operation.beginSponsoringFutureReserves({ sponsoredId: userKey.publicKey() }))
    .addOperation(Operation.changeTrust({ asset: USDC, source: userKey.publicKey() }))
    .addOperation(Operation.endSponsoringFutureReserves({ source: userKey.publicKey() }))
    .addOperation(Operation.payment({ destination: userKey.publicKey(), asset: USDC, amount: "100" })).build();
  tx.sign(h.treasury);
  tx.sign(userKey);
  return { tx, hash: hex(tx), xdr: tx.toXDR() };
}
function row(h: Harness, id: string, userKey: Keypair, fields: Record<string, unknown>) {
  h.db.memory.rows("usdc_grants").push({
    user_id: id, network_epoch: 1, wallet_public_key: userKey.publicKey(), network: "testnet", asset_issuer: USDC_ISSUER,
    amount_units: "1000000000", origin: "signup", status: "pending", skip_reason: null, with_trustline: null, attempt: 0,
    treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [], lease_token: null, lease_until: null,
    submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...fields,
  });
}
function submitted(h: Harness, id: string, userKey: Keypair, envelope: ReturnType<typeof craft>, fields: Record<string, unknown> = {}) {
  row(h, id, userKey, { status: "submitted", with_trustline: true, treasury_public_key: h.treasury.publicKey(), transaction_hash: envelope.hash,
    transaction_xdr: envelope.xdr, submitted_at: new Date().toISOString(), ...fields });
}
/** Nothing was written, sent, funded or leased. */
function assertUntouched(h: Harness, label: string) {
  assert.deepEqual(h.db.memory.log(), [], `${label}: no database write`);
  assert.equal(h.net.submissions.length, 0, `${label}: no submission`);
  assert.equal(h.calls.friendbot, 0, `${label}: no Friendbot`);
  assert.equal(h.calls.provisions, 0, `${label}: the grant path is never called`);
  assert.equal(h.lock()?.lease_token ?? null, null, `${label}: the treasury lease is untouched`);
}

// ── Arguments ────────────────────────────────────────────────────────────────────────────────────────────────────

test("arguments: dry run by default, strict flags, and the value checks", () => {
  assert.deepEqual(parseBackfillArgs(["--project", REF]), { apply: false, ownerGo: null, project: REF, treasuryProductionOnly: false,
    limit: null, batchSize: DEFAULT_BATCH_SIZE, after: null, user: null, excludeFile: null, help: false });
  const id = randomUUID();
  assert.deepEqual(parseBackfillArgs(["--apply", `--project=${REF}`, "--owner-go", "2026-12-05", "--treasury-production-only", "--limit", "5",
    "--batch-size=20", "--after", id.toUpperCase()]), { apply: true, ownerGo: "2026-12-05", project: REF, treasuryProductionOnly: true,
    limit: 5, batchSize: 20, after: id, user: null, excludeFile: null, help: false });
  for (const args of [["--bogus"], ["stray"], ["--project"], ["--project", "--apply"], ["--apply", "--apply"], ["--project", REF, "--project", REF],
    ["--owner-go", "2026-13-01"], ["--owner-go", "05-12-2026"], ["--owner-go", "2026-02-30"], ["--project", "https://x.supabase.co"],
    ["--limit", "0"], ["--limit", "1.5"], ["--limit", "10001"], ["--batch-size", "21"], ["--after", "nope"], ["--user", "1"],
    ["--after", randomUUID(), "--user", randomUUID()], ["--apply=yes"]])
    assert.throws(() => parseBackfillArgs(args), UsageError, args.join(" "));
});

test("--help and usage errors exit without loading the app or reading anything", async () => {
  const out: string[] = [];
  const io = { log: (line: string) => out.push(line), error: (line: string) => out.push(line) };
  assert.equal(await main(["--help"], io), 0);
  assert.equal(out[0], USAGE);
  out.length = 0;
  assert.equal(await main(["--apply", "--limit", "0"], io), 2);
  assert.match(out[0], /--limit must be a whole number/);
});

// ── Masking ──────────────────────────────────────────────────────────────────────────────────────────────────────

test("key masking: secret keys are redacted, addresses keep only a short prefix and suffix, the Supabase URL and ref never appear", () => {
  const secret = Keypair.random();
  const address = Keypair.random().publicKey();
  assert.equal(maskAddress(address), `${address.slice(0, 4)}…${address.slice(-4)}`);
  assert.equal(maskAddress("not an address"), "[address]");
  const line = redactLine(`key=${secret.secret()} wallet ${address} url https://${REF}.supabase.co/rest/v1 jwt eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl ref ${REF} role service-role-xyz123`,
    ["service-role-xyz123", REF]);
  assert.doesNotMatch(line, new RegExp(secret.secret()));
  assert.doesNotMatch(line, new RegExp(address));
  assert.doesNotMatch(line, new RegExp(REF));
  assert.doesNotMatch(line, /service-role-xyz123|eyJhbGciOi|supabase\.co/);
  assert.match(line, /\[secret key redacted\]/);
  assert.match(line, /url \[supabase url\] jwt \[token redacted\]/);
  assert.match(line, new RegExp(`${address.slice(0, 4)}…${address.slice(-4)}`));
  assert.equal(supabaseProjectRef(`https://${REF}.supabase.co`), REF);
  for (const url of [`http://${REF}.supabase.co`, "https://db.example.com", `https://${REF}.supabase.co.evil.com`, "", undefined])
    assert.equal(supabaseProjectRef(url), null, String(url));
  assert.match(projectHash(REF), /^#[0-9a-f]{8}$/);
});

test("key masking in a whole run: no secret, full wallet address, Supabase URL, project ref or service key is ever printed", async () => {
  const h = harness();
  const users = [h.user(), h.user({ account: "trustline" }), h.user({ account: "full" }), h.user({ anonymous: true })];
  const dry = await h.run(["--project", REF]);
  const applied = await h.run([...APPLY()]);
  assert.equal(applied.summary.exitCode, 0, applied.output);
  for (const output of [dry.output, applied.output]) {
    assert.doesNotMatch(output, /S[A-Z2-7]{55}/, "no Stellar secret key");
    assert.doesNotMatch(output, /G[A-Z2-7]{55}/, "no full account address");
    for (const value of [h.env.SUPABASE_SERVICE_ROLE_KEY!, h.env.WALLET_ENC_KEY!, h.env.NEXT_PUBLIC_SUPABASE_URL!, REF, h.treasury.secret(), h.treasury.publicKey()])
      assert.equal(output.includes(value), false, "a configured value leaked");
    for (const u of users) {
      assert.equal(output.includes(u.keypair.secret()), false);
      assert.equal(output.includes(u.keypair.publicKey()), false);
    }
    assert.match(output, new RegExp(projectHash(REF)));
    assert.match(output, new RegExp(maskAddress(h.treasury.publicKey())));
  }

  // An error message that carries a secret key, a full address, the Supabase URL and the service key is printed redacted.
  const leaky = harness();
  const victim = leaky.user();
  const leakyApp: BackfillApp = { ...leaky.app, wallet: { ...leaky.app.wallet, async readTestnetAccount() {
    throw new Error(`GET ${leaky.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1 for ${victim.keypair.publicKey()} with ${victim.keypair.secret()} and ${leaky.env.SUPABASE_SERVICE_ROLE_KEY}`);
  } } };
  const lines: string[] = [];
  const failed = await runBackfill(parseBackfillArgs(["--project", REF]), { app: leakyApp, now: () => Date.now(),
    sleep: async () => { leaky.net.state.ledger += 1; leaky.net.state.closeTime = nowSeconds(); }, log: line => lines.push(line) });
  const printed = lines.join("\n");
  assert.equal(failed.exitCode, 1);
  assert.match(printed, /ABORT  A read failed: GET \[supabase url\] for G.{3}….{4} with \[secret key redacted\] and \[redacted\]/);
  for (const value of [victim.keypair.secret(), victim.keypair.publicKey(), leaky.env.SUPABASE_SERVICE_ROLE_KEY!, REF])
    assert.equal(printed.includes(value), false);
  assertUntouched(leaky, "a failed read");
});

// ── --apply refusals ─────────────────────────────────────────────────────────────────────────────────────────────

test("--apply is refused without --owner-go equal to today's UTC date, before any read", async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  for (const [label, args, pattern] of [
    ["missing", ["--project", REF, "--apply", "--treasury-production-only"], /--owner-go is missing/],
    ["yesterday", ["--project", REF, "--apply", "--owner-go", yesterday, "--treasury-production-only"], /is not today's UTC date/],
    ["tomorrow", ["--project", REF, "--apply", "--owner-go", tomorrow, "--treasury-production-only"], /is not today's UTC date/],
  ] as const) {
    const h = harness();
    h.user();
    const { summary, output } = await h.run([...args]);
    assert.equal(summary.exitCode, 1, label);
    assert.match(summary.refusals.join(" "), pattern, label);
    assert.match(output, /--apply refused/, label);
    assertUntouched(h, label);
    assert.deepEqual(h.net.calls, [], `${label}: not even a Horizon read`);
    assert.deepEqual(h.db.memory.queried(), [], `${label}: not even a database read`);
  }
});

test("[C6] --project is required and must be the env file's Supabase project (any run, before any read)", async () => {
  for (const [label, args, pattern] of [
    ["apply without --project", ["--apply", "--owner-go", today(), "--treasury-production-only"], /--project <ref> is required/],
    ["dry run without --project", [], /--project <ref> is required/],
    ["another project", ["--project", "zyxwvutsrqponmlkjihg", ...APPLY().slice(2)], /is not the env file's Supabase project/],
  ] as const) {
    const h = harness();
    h.user();
    const { summary, output } = await h.run([...args]);
    assert.equal(summary.exitCode, 1, label);
    assert.match(summary.aborted.join(" "), pattern, label);
    assert.match(output, /Nothing was sent and nothing was written/, label);
    assert.equal(output.includes("zyxwvutsrqponmlkjihg"), false, `${label}: the given ref is printed as a hash only`);
    assertUntouched(h, label);
    assert.deepEqual(h.net.calls, [], label);
    assert.deepEqual(h.db.memory.queried(), [], label);
  }
  const custom = harness({ env: { NEXT_PUBLIC_SUPABASE_URL: "https://db.example.com" } });
  const { summary } = await custom.run([...APPLY()]);
  assert.match(summary.aborted.join(" "), /cannot be checked/);
});

test("[C6] --apply is refused without --treasury-production-only, before any read", async () => {
  const h = harness();
  h.user();
  const { summary } = await h.run(["--project", REF, "--apply", "--owner-go", today()]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.refusals.length, 1);
  assert.match(summary.refusals[0], /--treasury-production-only is missing/);
  assertUntouched(h, "no flag");
  assert.deepEqual(h.net.calls, []);
});

test("[C6] --apply is refused unless the clock's offset from Horizon's ledger close is bounded within 5 s, either way", async () => {
  for (const skew of [MAX_CLOCK_SKEW_MS + 1_000, -(MAX_CLOCK_SKEW_MS + 1_000)]) {
    const h = harness({ skewMs: skew });
    h.user();
    const { summary, output } = await h.run([...APPLY()]);
    assert.equal(summary.exitCode, 1, String(skew));
    assert.match(summary.refusals.join(" "), /both must be within 5 s \[C6\]/, String(skew));
    assert.match(output, /--apply refused/);
    assertUntouched(h, `skew ${skew}`);
    assert.equal(h.db.memory.queried().length, 0, "refused before the database is read");
    // A dry run with the same clock reads, reports and refuses nothing (it sends nothing either way).
    const dry = await h.run(APPLY().filter(arg => arg !== "--apply"));
    assert.equal(dry.summary.exitCode, 0);
    assert.match(dry.output, /--apply would be refused: The local clock is between/);
    assertUntouched(h, "dry run");
  }
  // Within the bounds, either way, passes.
  for (const skew of [3_000, -3_000, 0]) {
    const h = harness({ skewMs: skew });
    h.user();
    const { summary, output } = await h.run([...APPLY()]);
    assert.equal(summary.exitCode, 0, `${skew}: ${output}`);
    assert.deepEqual(summary.results.map(result => result.status), ["paid"]);
    assert.match(output, /clock between [+-]\d+\.\d s and [+-]\d+\.\d s from Horizon's ledger close/);
  }
  // Horizon that does not advance is an error, not a pass.
  const stuck = harness();
  stuck.user();
  const parked = await runBackfill(parseBackfillArgs([...APPLY()]), { app: stuck.app, now: () => Date.now(), sleep: async () => {}, log: () => {} });
  assert.match(parked.aborted.join(" "), /did not advance in 15 s/);
  assertUntouched(stuck, "stuck ledger");
});

test("[C6] review round 1: the clock bounds count the whole-second close time and the poll gap, and a lagging close time never hides a fast clock", async () => {
  // Frozen clocks, 500 ms into the second a ledger closes on: low = skew − 0.5 s, high = skew + 0.5 s (+ the lag).
  // A clock 5.3 s slow: one reading taken as the new ledger appears says −4.8 s and would pass; the lower bound (the last
  // old poll against the close's last possible moment) says −5.8 s and refuses.
  const slow = harness({ skewMs: -5_300, frozenClock: true });
  slow.user();
  const refused = await slow.run([...APPLY()]);
  assert.equal(refused.summary.exitCode, 1);
  assert.match(refused.summary.refusals.join(" "), /The local clock is between -5\.8 s and -4\.8 s from Horizon's ledger close time: both must be within 5 s/);
  assertUntouched(slow, "slow clock");
  // Horizon reporting the close 3 s late (ingest lag): a correct clock still passes ...
  const lagging = harness({ closeLagSeconds: 3, frozenClock: true });
  lagging.user();
  const passed = await lagging.run([...APPLY()]);
  assert.equal(passed.summary.exitCode, 0, passed.output);
  assert.match(passed.output, /clock between \+2\.5 s and \+3\.5 s/);
  // ... but the lag adds to a fast clock's offset instead of hiding it: 2 s fast with 3 s of lag is refused.
  const fast = harness({ closeLagSeconds: 3, skewMs: 2_000, frozenClock: true });
  fast.user();
  const fastRun = await fast.run([...APPLY()]);
  assert.equal(fastRun.summary.exitCode, 1);
  assert.match(fastRun.summary.refusals.join(" "), /between \+4\.5 s and \+5\.5 s .*both must be within 5 s/);
  assertUntouched(fast, "fast clock with lag");
});

test("--apply is refused unless the grant path is on (USDC_GRANT_MODE=signup, not a Preview VERCEL_ENV); the script never turns it on", async () => {
  for (const env of [{ USDC_GRANT_MODE: undefined }, { USDC_GRANT_MODE: "off" }, { VERCEL_ENV: "preview" }]) {
    const h = harness({ env });
    h.user();
    const mode = h.env.USDC_GRANT_MODE;
    const { summary } = await h.run([...APPLY()]);
    assert.equal(summary.exitCode, 1, JSON.stringify(env));
    assert.match(summary.refusals.join(" "), /USDC_GRANT_MODE is not signup/);
    assertUntouched(h, JSON.stringify(env));
    assert.equal(h.env.USDC_GRANT_MODE, mode, "the env is left as it was");
  }
});

test("--apply is refused when the treasury or the daily cap cannot cover the planned grants (lower --limit)", async () => {
  // 200 reserve + 2 × 100 = two grants of USDC headroom.
  const h = harness({ treasuryUsdc: 400n * UNITS });
  for (let i = 0; i < 3; i++) h.user();
  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 1);
  assert.equal(summary.headroom, 2n);
  assert.match(summary.refusals.join(" "), /headroom \(2 grants\) does not cover the 3 planned/);
  assert.match(output, /Headroom      2 grants: USDC 2/);
  assert.match(output, /WARNING       Headroom \(2 grants\) covers fewer than the 3 wallets left/);
  assertUntouched(h, "short treasury");
  const limited = await h.run([...APPLY(), "--limit", "2"]);
  assert.equal(limited.summary.exitCode, 0, limited.output);
  assert.deepEqual(limited.summary.results.map(result => result.status), ["paid", "paid"]);
  // The daily cap counts the same way: one more grant fits today.
  const capped = harness({ env: { USDC_GRANT_DAILY_CAP: "1" } });
  capped.user(); capped.user();
  const refused = await capped.run([...APPLY()]);
  assert.match(refused.summary.refusals.join(" "), /headroom \(1 grants\) does not cover the 2 planned/);
});

test("environment preflight: Horizon and RPC on Testnet, a valid treasury key, WALLET_ENC_KEY, USDC_GRANT_SINCE and the lock row", async () => {
  const cases: [string, (h: Harness) => void, RegExp][] = [
    ["horizon down", h => { h.net.state.horizonDown = true; }, /Horizon is unreachable/],
    ["horizon not testnet", h => { h.net.state.passphrase = Networks.PUBLIC; }, /Horizon is unreachable or is not Stellar Testnet/],
    ["rpc down", h => { h.net.state.rpcDown = true; }, /Stellar RPC is unreachable/],
    ["no lock row", h => { h.db.memory.rows("referral_reward_treasury_lock").splice(0); }, /lock row/],
  ];
  for (const [label, breakIt, pattern] of cases) {
    const h = harness();
    h.user();
    breakIt(h);
    const { summary } = await h.run([...APPLY()]);
    assert.equal(summary.exitCode, 1, label);
    assert.match(summary.aborted.join(" "), pattern, label);
    assertUntouched(h, label);
  }
  for (const [label, env, pattern] of [
    ["treasury mismatch", { REFERRAL_REWARD_TREASURY_PUBLIC: Keypair.random().publicKey() }, /does not derive the public key/],
    ["wallet key short", { WALLET_ENC_KEY: randomBytes(16).toString("base64") }, /WALLET_ENC_KEY does not decode to 32 bytes/],
    ["no since", { USDC_GRANT_SINCE: undefined }, /USDC_GRANT_SINCE is not set/],
    ["bad epoch", { USDC_GRANT_EPOCH: "0" }, /USDC_GRANT_\* value is malformed/],
    ["no service role", { SUPABASE_SERVICE_ROLE_KEY: undefined }, /SUPABASE_SERVICE_ROLE_KEY is not set/],
  ] as const) {
    const h = harness({ env });
    h.user();
    const { summary } = await h.run(["--project", REF]);
    assert.equal(summary.exitCode, 1, label);
    assert.match(summary.aborted.join(" "), pattern, label);
    assert.deepEqual(h.net.calls, [], `${label}: offline`);
    assertUntouched(h, label);
  }
});

// ── The dry run ──────────────────────────────────────────────────────────────────────────────────────────────────

test("the dry run writes nothing, and prints eligible and skipped counts with reasons, headroom and batches", async () => {
  const h = harness();
  const fresh = [h.user(), h.user(), h.user({ account: "missing" }), h.user({ account: "trustline" })];
  const paid = h.user();
  row(h, paid.id, paid.keypair, { status: "paid", with_trustline: true, treasury_public_key: h.treasury.publicKey(),
    transaction_hash: "a".repeat(64), transaction_xdr: "AAAA", submitted_at: new Date().toISOString() });
  const skipped = h.user();
  row(h, skipped.id, skipped.keypair, { status: "skipped", skip_reason: "line_full" });
  const failed = h.user();
  row(h, failed.id, failed.keypair, { status: "failed", attempt: 5, with_trustline: true, treasury_public_key: h.treasury.publicKey(),
    transaction_hash: "b".repeat(64), transaction_xdr: "AAAA", submitted_at: new Date().toISOString() });
  const inFlight = h.user();
  submitted(h, inFlight.id, inFlight.keypair, craft(h, inFlight.keypair));
  const resume = h.user();
  row(h, resume.id, resume.keypair, { origin: "backfill" });
  h.user({ anonymous: true });
  h.user({ auth: false });
  h.user({ account: "unauthorized" });
  h.user({ account: "full" });
  h.user({ publicKey: "GNOTAKEY" });
  h.user({ createdAt: "2026-12-03T00:00:00.000Z" }); // since USDC_GRANT_SINCE: the app's, not listed at all
  const balancesBefore = fresh.map(u => h.usdcOf(u.keypair));
  const lockBefore = structuredClone(h.lock());

  const { summary, output } = await h.run(["--project", REF, "--batch-size", "3"]);
  assert.equal(summary.exitCode, 0, output);
  assert.equal(summary.mode, "dry-run");
  assertUntouched(h, "dry run");
  assert.deepEqual(h.lock(), lockBefore);
  assert.equal(h.db.memory.rows("usdc_grants").length, 6, "no row added (5 here and the fresh test sign-up)");
  assert.deepEqual(fresh.map(u => h.usdcOf(u.keypair)), balancesBefore);
  assert.ok(!h.net.calls.some(call => call.startsWith("friendbot")), "a missing account is predicted, never funded");
  assert.equal(h.calls.signers, 0, "no custodial key is decrypted in a dry run");

  assert.equal(summary.scanned, 14);
  assert.equal(summary.eligible, 6);
  assert.deepEqual(summary.skipped, {
    already_paid: 1, "already_skipped:line_full": 1, failed_needs_review: 1, ineligible_user: 1, no_auth_user: 1,
    trustline_unauthorized: 1, line_full: 1, wallet_malformed: 1,
  });
  // Every wallet without a settled row goes to the grant path (it decides each): 6 predicted grants + 4 predicted skips.
  assert.equal(summary.planned, 10);
  assert.equal(summary.batches, 4);
  assert.equal(summary.headroom, 158n);
  assert.match(output, /Eligible      6 \(predicted\): new:needs_friendbot 1 · new:payment_only 1 · new:sponsored_trustline 2 · reconcile 1 · resume:sponsored_trustline 1/);
  assert.match(output, /Skipped       8: already_paid 1 · already_skipped:line_full 1 · failed_needs_review 1 · ineligible_user 1 · line_full 1 · no_auth_user 1 · trustline_unauthorized 1 · wallet_malformed 1/);
  assert.match(output, /Headroom      158 grants: USDC 158 · XLM \d+ · daily cap 198 \(2 of 200 used in 24 h\)/);
  assert.match(output, /Plan          10 wallet\(s\) to the grant path in 4 batch\(es\) of up to 3/);
  assert.match(output, /Rows          epoch 1 \(this run\): failed 1 · paid 2 · pending 1 · skipped 1 · submitted 1/);
  assert.match(output, /Apply gate    --apply would be refused: --owner-go is missing/);
  assert.match(output, new RegExp(`skip  ${maskAddress(paid.keypair.publicKey())}  user ${paid.id}  already_paid`));
  assert.match(output, /skip  \[address\]  user [0-9a-f-]+  wallet_malformed/);
  assert.match(output, /Cursor        unchanged/);

  // With every apply check met, the dry run says so, and still sends nothing.
  const ready = await h.run([...APPLY()].filter(arg => arg !== "--apply"));
  assert.match(ready.output, /--apply would pass these checks/);
  assertUntouched(h, "dry run with the apply flags");
});

// ── Apply ────────────────────────────────────────────────────────────────────────────────────────────────────────

test("apply grants every eligible old wallet once through the grant path, in batches, and prints the cursor", async () => {
  const h = harness();
  const users = [h.user(), h.user({ account: "missing" }), h.user({ account: "trustline" }), h.user(), h.user()];
  const recent = h.user({ createdAt: "2026-12-02T00:00:00.000Z" });
  const { summary, output } = await h.run([...APPLY(), "--batch-size", "2"]);
  assert.equal(summary.exitCode, 0, output);
  assert.deepEqual(summary.results.map(result => result.status), ["paid", "paid", "paid", "paid", "paid"]);
  for (const u of users) {
    const grant = h.grantRow(u.id)!;
    assert.deepEqual({ status: grant.status, origin: grant.origin, attempt: grant.attempt }, { status: "paid", origin: "backfill", attempt: 0 });
  }
  assert.deepEqual(users.map(u => h.usdcOf(u.keypair)), [100n * UNITS, 100n * UNITS, 105n * UNITS, 100n * UNITS, 100n * UNITS]);
  assert.equal(h.grantRow(recent.id), undefined, "a wallet created since USDC_GRANT_SINCE is left to the app");
  assert.equal(h.net.submissions.length, 5, "one envelope per wallet");
  assert.equal(h.calls.friendbot, 1, "Friendbot only for the account Horizon did not know");
  assert.equal(summary.batches, 3);
  assert.match(output, /Batch 1\/3 · headroom 158 grants/);
  assert.match(output, new RegExp(`Batch 1/3 done · cursor --after ${users[1].id}`));
  assert.match(output, new RegExp(`Batch 3/3 done · cursor --after ${users[4].id}`));
  assert.match(output, new RegExp(`1/5  ${maskAddress(users[0].keypair.publicKey())}  paid  tx ${h.grantRow(users[0].id)!.transaction_hash}`));
  assert.equal(summary.cursor, users[4].id);
  assert.match(output, /Result        paid 5 · skipped none · not yet processed 0/);
  assert.equal(h.lock().lease_token, null, "the lease is released after each grant");

  // A second run finds nothing to do and sends nothing.
  const again = await h.run([...APPLY()]);
  assert.equal(again.summary.exitCode, 0);
  assert.equal(again.summary.planned, 0);
  assert.equal(h.net.submissions.length, 5);
  assert.deepEqual(again.summary.skipped, { already_paid: 5 });
});

test("no second grant: a paid row is never sent again, and a submitted row is only reconciled by its saved hash", async () => {
  const h = harness();
  const paid = h.user({ account: "trustline" });
  row(h, paid.id, paid.keypair, { status: "paid", with_trustline: false, treasury_public_key: h.treasury.publicKey(),
    transaction_hash: "c".repeat(64), transaction_xdr: "AAAA", submitted_at: new Date().toISOString() });
  // Submitted, and it landed: it becomes paid without a new submission.
  const landed = h.user();
  const landedEnvelope = craft(h, landed.keypair);
  submitted(h, landed.id, landed.keypair, landedEnvelope);
  h.net.land(landedEnvelope.tx);
  // Submitted, still valid, not landed: only the identical saved envelope is sent.
  const waiting = h.user();
  const waitingEnvelope = craft(h, waiting.keypair);
  submitted(h, waiting.id, waiting.keypair, waitingEnvelope);

  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 0, output);
  assert.equal(summary.skipped.already_paid, 1);
  assert.equal(summary.results.some(result => result.userId === paid.id), false, "the paid row never reaches the grant path");
  assert.equal(h.usdcOf(paid.keypair), 5n * UNITS, "nothing more for the paid wallet");
  assert.deepEqual(summary.results.map(result => [result.userId, result.status]), [[landed.id, "paid"], [waiting.id, "paid"]]);
  assert.deepEqual(h.net.submissions.map(item => item.hash), [waitingEnvelope.hash], "only the saved envelope, once");
  assert.equal(h.grantRow(landed.id)!.transaction_hash, landedEnvelope.hash);
  assert.equal(h.grantRow(waiting.id)!.transaction_hash, waitingEnvelope.hash);
  assert.equal(h.usdcOf(landed.keypair), 100n * UNITS);
  assert.equal(h.usdcOf(waiting.keypair), 100n * UNITS);

  // Run again: all three are settled; nothing is sent.
  const again = await h.run([...APPLY()]);
  assert.deepEqual(again.summary.skipped, { already_paid: 3 });
  assert.equal(h.net.submissions.length, 1);
});

test("skip results from the grant path are listed and the run goes on", async () => {
  const h = harness();
  const a = h.user({ account: "unauthorized" });
  const b = h.user({ anonymous: true });
  const c = h.user();
  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 0, output);
  assert.deepEqual(summary.results.map(result => [result.status, result.skipReason ?? null]),
    [["skipped", "trustline_unauthorized"], ["skipped", "ineligible_user"], ["paid", null]]);
  assert.equal(h.grantRow(a.id)!.status, "skipped");
  assert.equal(h.grantRow(b.id)!.skip_reason, "ineligible_user");
  assert.equal(h.usdcOf(c.keypair), 100n * UNITS);
  assert.match(output, /skipped \(trustline_unauthorized\)/);
  assert.deepEqual(summary.skipped, { ineligible_user: 1, trustline_unauthorized: 1 });
});

// ── Stop rules ───────────────────────────────────────────────────────────────────────────────────────────────────

test("stop rule: an unknown outcome stops the run at that wallet; resuming reconciles the same envelope, never a second grant", async () => {
  const h = harness();
  const [first, second, third] = [h.user(), h.user(), h.user()];
  h.net.onSubmit(tx => { if (hex(tx) && h.net.submissions.length === 2) h.net.state.submitMode = "drop"; });
  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.results.map(result => result.status), ["paid", "pending"]);
  assert.deepEqual(summary.stop && { userId: summary.stop.userId, status: summary.stop.status }, { userId: second.id, status: "pending" });
  assert.match(output, new RegExp(`STOP  ${maskAddress(second.keypair.publicKey())}  user ${second.id}: pending: the outcome is unknown`));
  assert.equal(h.grantRow(third.id), undefined, "nothing after the stop");
  assert.equal(summary.cursor, first.id, "the cursor is the last wallet settled, so the stopped one is retried first");
  assert.match(output, new RegExp(`Cursor        --after ${first.id} \\(the stopped wallet is retried first\\)`));
  const saved = h.grantRow(second.id)!.transaction_hash;
  assert.equal(h.grantRow(second.id)!.status, "submitted");

  // The lease the lost submission kept expires; then the run resumes from the cursor.
  h.net.state.submitMode = "apply";
  h.lock().lease_until = new Date(Date.now() - 1_000).toISOString();
  const resumed = await h.run([...APPLY(), "--after", summary.cursor!]);
  assert.equal(resumed.summary.exitCode, 0, resumed.output);
  assert.deepEqual(resumed.summary.results.map(result => [result.userId, result.status]), [[second.id, "paid"], [third.id, "paid"]]);
  assert.equal(h.grantRow(second.id)!.transaction_hash, saved, "the saved envelope, not a new one");
  assert.deepEqual(h.net.submissions.filter(item => item.hash === saved).length, 2, "the identical envelope was resent");
  assert.equal(h.grantRow(second.id)!.attempt, 0);
  assert.equal(h.usdcOf(second.keypair), 100n * UNITS, "100 USDC, once");
  assert.equal(h.usdcOf(first.keypair), 100n * UNITS);
  assert.equal(h.usdcOf(third.keypair), 100n * UNITS);
});

test("stop rule: a grant that ends failed stops the run", async () => {
  const h = harness();
  const doomed = h.user();
  const next = h.user();
  // Its fifth envelope failed on chain (a used sequence number): the grant path makes the row failed.
  const envelope = craft(h, doomed.keypair, { sequenceOffset: 5n });
  submitted(h, doomed.id, doomed.keypair, envelope, { attempt: 4, previous_hashes: ["1".repeat(64), "2".repeat(64), "3".repeat(64), "4".repeat(64)] });
  h.net.land(envelope.tx);
  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.stop && [summary.stop.userId, summary.stop.status], [doomed.id, "failed"]);
  assert.match(output, /failed: the grant failed five times and needs a person/);
  assert.equal(h.grantRow(doomed.id)!.status, "failed");
  assert.equal(h.grantRow(next.id), undefined);
  assert.equal(h.net.submissions.length, 0);
});

test("stop rule: the treasury floor, reached mid-run, stops the run before the next envelope", async () => {
  const h = harness();
  const users = [h.user(), h.user(), h.user()];
  // Another flow spends the treasury down to the referral reserve while the first grant lands.
  h.net.onSubmit(() => { const t = h.net.accounts.get(h.treasury.publicKey())!; if (t.usdc) t.usdc.balance = 250n * UNITS; });
  const { summary, output } = await h.run([...APPLY(), "--batch-size", "5"]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.results.map(result => result.status), ["paid", "treasury_unfunded"]);
  assert.match(output, /treasury_unfunded: the treasury floor was reached/);
  assert.equal(h.grantRow(users[1].id)!.status, "pending", "reverted to pending by the grant path, nothing sent");
  assert.equal(h.grantRow(users[2].id), undefined);
  assert.equal(h.net.submissions.length, 1);
  assert.equal(summary.cursor, users[0].id);

  // Before a batch, too: with headroom below the next batch, the batch never starts.
  const tight = harness();
  const tightUsers = [tight.user(), tight.user(), tight.user()];
  tight.net.onSubmit(() => { const t = tight.net.accounts.get(tight.treasury.publicKey())!; if (t.usdc) t.usdc.balance = 300n * UNITS; });
  const batched = await tight.run([...APPLY(), "--batch-size", "1"]);
  assert.equal(batched.summary.exitCode, 1);
  assert.deepEqual(batched.summary.results.map(result => result.status), ["paid"]);
  assert.match(batched.output, new RegExp(`STOP  ${maskAddress(tightUsers[1].keypair.publicKey())}  user ${tightUsers[1].id}: treasury_unfunded: the treasury floor was reached .*: headroom 0 is less than this batch of 1`));
  assert.equal(tight.grantRow(tightUsers[1].id), undefined, "the next batch never reached the grant path");
  assert.equal(batched.summary.cursor, tightUsers[0].id);
});

test("stop rule: the daily cap, reached mid-run (the app's own sign-up grants count), stops the run", async () => {
  const h = harness({ env: { USDC_GRANT_DAILY_CAP: "3" } });
  const users = [h.user(), h.user(), h.user()];
  // While the backfill runs, two sign-up grants are submitted by the app.
  let added = false;
  h.net.onSubmit(() => {
    if (added) return;
    added = true;
    for (let i = 0; i < 2; i++) {
      const other = Keypair.random();
      row(h, randomUUID(), other, { status: "paid", with_trustline: true, treasury_public_key: h.treasury.publicKey(),
        transaction_hash: randomBytes(32).toString("hex"), transaction_xdr: "AAAA", submitted_at: new Date().toISOString() });
    }
  });
  const { summary, output } = await h.run([...APPLY(), "--batch-size", "5"]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.results.map(result => result.status), ["paid", "daily_cap"]);
  assert.match(output, /daily_cap: the daily cap of grants submitted or paid in 24 h was reached/);
  assert.equal(h.grantRow(users[2].id), undefined);
  assert.equal(h.net.submissions.length, 1);
});

test("stop rule: a Horizon or RPC error mid-run stops the run (the grant path answers unavailable)", async () => {
  const h = harness();
  const users = [h.user(), h.user(), h.user()];
  h.net.onSubmit(() => { h.net.state.horizonDown = true; });
  const { summary, output } = await h.run([...APPLY(), "--batch-size", "5"]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.results.map(result => result.status), ["paid", "unavailable"]);
  assert.match(output, /unavailable: an RPC, Horizon or database error/);
  assert.equal(h.grantRow(users[2].id), undefined);
  assert.equal(h.calls.friendbot, 0, "an outage is never a missing account");

  // Between batches the headroom read fails: the next batch never starts.
  const between = harness();
  between.user(); between.user();
  between.net.onSubmit(() => { between.net.state.horizonDown = true; });
  const stopped = await between.run([...APPLY(), "--batch-size", "1"]);
  assert.deepEqual(stopped.summary.results.map(result => result.status), ["paid"]);
  assert.equal(stopped.summary.stop?.status, "unavailable");
  assert.equal(between.net.submissions.length, 1);
});

test("stop rule: a busy treasury lease (a referral payout or the cron) stops the run", async () => {
  const h = harness();
  const u = h.user();
  h.user();
  Object.assign(h.lock(), { lease_token: randomUUID(), lease_until: new Date(Date.now() + 60_000).toISOString() });
  const { summary, output } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.results.map(result => result.status), ["busy"]);
  assert.match(output, /busy: the treasury lease is held by another flow/);
  assert.equal(h.grantRow(u.id)!.status, "pending");
  assert.equal(h.net.submissions.length, 0);
  assert.equal(summary.cursor, null, "nothing settled: start from the beginning");
  assert.match(output, /Cursor        none: start from the beginning/);
});

// ── Cursor and resume ────────────────────────────────────────────────────────────────────────────────────────────

test("cursor: --limit stops after N with a cursor; --after resumes there; settled wallets before it are passed over", async () => {
  const h = harness();
  const a = h.user();
  const settled = h.user();
  row(h, settled.id, settled.keypair, { status: "skipped", skip_reason: "line_full" });
  const b = h.user();
  const anonymous = h.user({ auth: false });
  const c = h.user();
  const d = h.user();

  const first = await h.run([...APPLY(), "--limit", "2"]);
  assert.equal(first.summary.exitCode, 0, first.output);
  assert.deepEqual(first.summary.results.map(result => result.userId), [a.id, b.id]);
  assert.equal(first.summary.cursor, b.id);
  assert.match(first.output, /not yet processed 3/);

  const second = await h.run([...APPLY(), "--after", first.summary.cursor!, "--limit", "2"]);
  assert.deepEqual(second.summary.results.map(result => [result.userId, result.status]), [[anonymous.id, "not_eligible"], [c.id, "paid"]]);
  assert.equal(second.summary.cursor, c.id);
  assert.equal(second.summary.scanned, 3, "only wallets after the cursor are read");

  const third = await h.run([...APPLY(), "--after", second.summary.cursor!]);
  assert.deepEqual(third.summary.results.map(result => result.userId), [d.id]);
  assert.equal(third.summary.cursor, d.id);
  assert.deepEqual([a, b, c, d].map(u => h.usdcOf(u.keypair)), [100n * UNITS, 100n * UNITS, 100n * UNITS, 100n * UNITS]);
  assert.equal(h.net.submissions.length, 4);

  // A full rerun without --after is always safe: settled rows are passed over.
  const rerun = await h.run([...APPLY()]);
  assert.equal(rerun.summary.planned, 1, "only the wallet without an Auth user is sent again (it has no row)");
  assert.equal(h.net.submissions.length, 4);

  const unknown = await h.run([...APPLY(), "--after", randomUUID()]);
  assert.match(unknown.summary.aborted.join(" "), /--after names no wallet/);
});

test("--user runs one wallet only; a wallet created since USDC_GRANT_SINCE is the app's", async () => {
  const h = harness();
  const a = h.user();
  const b = h.user();
  const recent = h.user({ createdAt: "2026-12-02T00:00:00.000Z" });
  const { summary } = await h.run([...APPLY(), "--user", b.id]);
  assert.equal(summary.exitCode, 0);
  assert.deepEqual(summary.results.map(result => result.userId), [b.id]);
  assert.equal(h.grantRow(a.id), undefined);
  assert.equal(summary.cursor, null);
  const mine = await h.run([...APPLY(), "--user", recent.id]);
  assert.deepEqual(mine.summary.skipped, { created_since: 1 });
  assert.equal(h.grantRow(recent.id), undefined);
});

// ── Headroom matches the grant path ──────────────────────────────────────────────────────────────────────────────

test("the headroom read uses the grant path's own floors: exactly that many grants pass, then treasury_unfunded", async () => {
  // USDC: 200 reserve + 3 × 100 → 3 grants.
  const usdc = harness({ treasuryUsdc: 500n * UNITS });
  const headroom = await usdc.app.grants.usdcGrantTreasuryHeadroom(usdc.db as never);
  assert.equal(headroom.ok && headroom.byUsdc, 3n);
  const users = [usdc.user(), usdc.user(), usdc.user(), usdc.user()];
  const results = [];
  for (const u of users) results.push((await usdc.app.grants.provisionUsdcGrant(u.id, "backfill")).status);
  assert.deepEqual(results, ["paid", "paid", "paid", "treasury_unfunded"]);

  // XLM: available above the 50 XLM floor covers two sponsored grants (0.5 XLM reserve + 4 × 100 stroops each).
  const reserveUnits = 2n + 1n; // the treasury's own account and its USDC line
  const xlm = harness({ treasuryXlm: reserveUnits * 5_000_000n + 50n * UNITS + 2n * (5_000_000n + 400n) + 399n });
  const xlmHeadroom = await xlm.app.grants.usdcGrantTreasuryHeadroom(xlm.db as never);
  assert.equal(xlmHeadroom.ok && xlmHeadroom.byXlm, 2n);
  const xlmResults = [];
  for (const u of [xlm.user(), xlm.user(), xlm.user()]) xlmResults.push((await xlm.app.grants.provisionUsdcGrant(u.id, "backfill")).status);
  assert.deepEqual(xlmResults, ["paid", "paid", "treasury_unfunded"]);
});

// ── Review round 1 ───────────────────────────────────────────────────────────────────────────────────────────────

test("[C7] review round 1 (major): a wrong USDC_GRANT_EPOCH in the env file never pays a second 100 USDC", async () => {
  const h = harness();
  const u = h.user();
  const first = await h.run([...APPLY()]);
  assert.deepEqual(first.summary.results.map(result => result.status), ["paid"]);
  const paidHash = h.grantRow(u.id, 1)!.transaction_hash as string;
  assert.equal(h.usdcOf(u.keypair), 100n * UNITS);

  // A stray epoch 2 (an exported shell variable, or a typo in the file): Production's newest sign-up grant is in
  // epoch 1, so --apply is refused before any wallet is read.
  h.env.USDC_GRANT_EPOCH = "2";
  const second = await h.run([...APPLY()]);
  assert.equal(second.summary.exitCode, 1);
  assert.match(second.summary.refusals.join(" "), /USDC_GRANT_EPOCH 2 is not the epoch of Production's newest sign-up grant \(1\) \[C7\]/);
  assert.equal(h.net.submissions.length, 1);
  assert.equal(h.grantRow(u.id, 2), undefined);
  assert.equal(h.calls.provisions, 1, "the grant path was not called again");
  // The dry run shows the rows per epoch and the refusal.
  const dry = await h.run(APPLY().filter(arg => arg !== "--apply"));
  assert.match(dry.output, /Rows          epoch 1: paid 2/);
  assert.match(dry.output, /--apply would be refused: USDC_GRANT_EPOCH 2 is not the epoch/);

  // Even with Production's epoch bumped as well (a sign-up grant in epoch 2) but no Testnet reset, the grant path itself
  // refuses: this network still has the epoch-1 grant. Nothing is written in epoch 2 and the run stops.
  h.db.memory.rows("usdc_grants").push({ user_id: randomUUID(), network_epoch: 2, wallet_public_key: Keypair.random().publicKey(),
    network: "testnet", asset_issuer: USDC_ISSUER, amount_units: "1000000000", origin: "signup", status: "pending", skip_reason: null,
    with_trustline: null, attempt: 0, treasury_public_key: null, transaction_hash: null, transaction_xdr: null, previous_hashes: [],
    lease_token: null, lease_until: null, submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  const predicted = await h.run(APPLY().filter(arg => arg !== "--apply"));
  assert.match(predicted.output, new RegExp(`skip  ${maskAddress(u.keypair.publicKey())}  user ${u.id}  paid_in_epoch_1_apply_stops \\(predicted\\)`));
  const third = await h.run([...APPLY()]);
  assert.equal(third.summary.exitCode, 1);
  assert.deepEqual(third.summary.stop && [third.summary.stop.userId, third.summary.stop.status], [u.id, "paid_earlier_epoch"]);
  assert.match(third.output, /paid_earlier_epoch: this user was paid in another network epoch and this Testnet still has that transaction/);
  assert.equal(h.net.submissions.length, 1);
  assert.equal(h.grantRow(u.id, 2), undefined);
  assert.equal(h.usdcOf(u.keypair), 100n * UNITS);

  // After a genuine Testnet reset Horizon no longer knows the epoch-1 hash, and the new epoch's grant goes ahead [C7].
  h.net.transactions.delete(paidHash);
  const fourth = await h.run([...APPLY()]);
  assert.equal(fourth.summary.exitCode, 0, fourth.output);
  assert.equal(h.grantRow(u.id, 2)!.status, "paid");
  assert.equal(h.grantRow(u.id, 1)!.status, "paid", "the earlier epoch's row stays as the audit trail");
});

test("[C7] review round 1: --apply is refused while no sign-up grant row exists to confirm the epoch", async () => {
  const h = harness({ signupEpoch: null });
  h.user();
  const { summary } = await h.run([...APPLY()]);
  assert.equal(summary.exitCode, 1);
  assert.match(summary.refusals.join(" "), /No sign-up grant row exists yet/);
  assertUntouched(h, "no sign-up row");
});

test("review round 1: the cursor never passes a wallet whose other-epoch envelope is still in flight (A/B/C, --limit 1)", async () => {
  const h = harness({ env: { USDC_GRANT_EPOCH: "2" } });
  const [a, b, c] = [h.user(), h.user(), h.user()];
  // A's epoch-1 envelope is still submitted: A waits, but it comes first in the scan.
  submitted(h, a.id, a.keypair, craft(h, a.keypair), { network_epoch: 1, origin: "backfill" });
  const first = await h.run([...APPLY(), "--limit", "1"]);
  assert.equal(first.summary.exitCode, 0, first.output);
  assert.deepEqual(first.summary.results.map(result => result.userId), [b.id]);
  assert.equal(first.summary.skipped.other_epoch_in_flight, 1);
  assert.equal(first.summary.cursor, null, "the cursor stays before A, so a resume reads A again");
  assert.match(first.output, /Waiting       1 wallet\(s\) with another epoch's envelope in flight/);
  assert.match(first.output, /Cursor        none: start from the beginning/);
  const second = await h.run([...APPLY(), "--limit", "1"]);
  assert.deepEqual(second.summary.results.map(result => result.userId), [c.id]);
  assert.equal(second.summary.cursor, null);
  assert.equal(h.grantRow(a.id, 2), undefined, "A is never sent while its other envelope is in flight");
  assert.equal(h.net.submissions.length, 2);
});

test("review round 1: the cron sweep only reconciles a backfill row; it never builds a new envelope without the owner's go", async () => {
  const h = harness();
  const sweep = (h.app.grants as unknown as { sweepUsdcGrants(): Promise<{ results: Record<string, number> } | null> }).sweepUsdcGrants;
  // A backfill envelope that failed on chain (its sequence was used): the sweep retires it and stops there.
  const u = h.user();
  const failed = craft(h, u.keypair, { sequenceOffset: 5n });
  submitted(h, u.id, u.keypair, failed, { origin: "backfill" });
  h.net.land(failed.tx);
  const run = await sweep();
  assert.deepEqual(plain(run?.results), { pending: 1 });
  assert.deepEqual({ status: h.grantRow(u.id)!.status, attempt: h.grantRow(u.id)!.attempt, previous: h.grantRow(u.id)!.previous_hashes },
    { status: "pending", attempt: 1, previous: [failed.hash] });
  assert.equal(h.net.submissions.length, 0, "no new envelope from the cron");
  assert.equal(await sweep(), null, "a pending backfill row is the script's, not the sweep's");
  // A backfill envelope that landed is still settled by the sweep.
  const v = h.user();
  const landed = craft(h, v.keypair);
  submitted(h, v.id, v.keypair, landed, { origin: "backfill" });
  h.net.land(landed.tx);
  assert.deepEqual(plain((await sweep())?.results), { paid: 1 });
  assert.equal(h.grantRow(v.id)!.status, "paid");
  // The script, with the owner's go, then builds the retired row's next envelope.
  const resumed = await h.run([...APPLY()]);
  assert.deepEqual(resumed.summary.results.map(result => [result.userId, result.status]), [[u.id, "paid"]]);
  assert.equal(h.grantRow(u.id)!.attempt, 1);
});

test("review round 1: a grant variable set in the shell, not taken from the env file, refuses --apply (names only, never values)", async () => {
  const files: Record<string, string> = {
    ".env.backfill": "USDC_GRANT_MODE=signup\nUSDC_GRANT_EPOCH=1\nSUPABASE_SERVICE_ROLE_KEY=role-from-file\n",
    ".env.second": "USDC_GRANT_EPOCH=2\n",
  };
  const read = (path: string) => { if (!(path in files)) throw new Error("ENOENT"); return files[path]; };
  const env = { PATH: "/bin", HOME: "/home/x", USDC_GRANT_MODE: "signup", USDC_GRANT_EPOCH: "1", SUPABASE_SERVICE_ROLE_KEY: "role-from-file" };
  assert.deepEqual(envFileProblems(["--env-file=.env.backfill"], env, read), []);
  const shellEpoch = envFileProblems(["--env-file", ".env.backfill"], { ...env, USDC_GRANT_EPOCH: "2" }, read);
  assert.deepEqual(shellEpoch, ["USDC_GRANT_EPOCH in the shell overrides the env file (node --env-file never replaces a variable already set)."]);
  assert.deepEqual(envFileProblems(["--env-file=.env.backfill"], { ...env, VERCEL_ENV: "preview" }, read), ["VERCEL_ENV is set in the shell, not in the env file."]);
  assert.deepEqual(envFileProblems(["--env-file=.env.backfill", "--env-file=.env.second"], { ...env, USDC_GRANT_EPOCH: "2" }, read), [], "a later file wins, as in Node");
  assert.match(envFileProblems([], env, read)[0], /not started with --env-file/);
  assert.match(envFileProblems(["--env-file=.env.missing"], env, read)[0], /could not be read/);
  assert.deepEqual(envFileProblems(["--env-file=.env.backfill", "--env-file-if-exists=.env.missing"], env, read), []);
  for (const line of shellEpoch) assert.doesNotMatch(line, /role-from-file|=2|=1/);

  const h = harness();
  h.user();
  const refused = await h.run([...APPLY()], { envProblems: shellEpoch });
  assert.equal(refused.summary.exitCode, 1);
  assert.match(refused.summary.refusals.join(" "), /USDC_GRANT_EPOCH in the shell overrides the env file.*env -i/);
  assertUntouched(h, "shell override");
  assert.deepEqual(h.net.calls, [], "refused before any read");
  const dry = await h.run(["--project", REF], { envProblems: shellEpoch });
  assert.match(dry.output, /WARNING       USDC_GRANT_EPOCH in the shell overrides the env file/);
});

test("Q5: --exclude-file keeps the owner's excluded user ids away from the grant path", async () => {
  assert.deepEqual([...parseExcludeList("# QA\n\nAAAAAAAA-0000-4000-8000-000000000000  # one\n")], ["aaaaaaaa-0000-4000-8000-000000000000"]);
  assert.throws(() => parseExcludeList("aaaaaaaa-0000-4000-8000-000000000000\nqa_user\n"), /line 2 of the exclude file is not a user id/);
  const h = harness();
  const [a, b, c] = [h.user(), h.user(), h.user()];
  const files = { "/ops/exclude.txt": `# QA, e2e and simulation accounts (owner, Q5)\n${b.id.toUpperCase()}\n\n${randomUUID()}  # not a wallet here\n` };
  const dry = await h.run(["--project", REF, "--exclude-file", "/ops/exclude.txt"], { files });
  assert.match(dry.output, /Excluded      2 user id\(s\) from exclude\.txt: never sent to the grant path/);
  assert.equal(dry.summary.skipped.excluded, 1);
  assert.match(dry.output, new RegExp(`skip  ${maskAddress(b.keypair.publicKey())}  user ${b.id}  excluded`));
  const applied = await h.run([...APPLY(), "--exclude-file", "/ops/exclude.txt"], { files });
  assert.equal(applied.summary.exitCode, 0, applied.output);
  assert.deepEqual(applied.summary.results.map(result => result.userId), [a.id, c.id]);
  assert.equal(h.grantRow(b.id), undefined);
  assert.equal(h.usdcOf(b.keypair), null);
  for (const [label, args, extra, pattern] of [
    ["malformed", ["--exclude-file", "/ops/bad.txt"], { files: { "/ops/bad.txt": "qa_user\n" } }, /line 1 of the exclude file is not a user id/],
    ["missing", ["--exclude-file", "/ops/none.txt"], {}, /exclude-file none\.txt: could not be read/],
  ] as const) {
    const fresh = harness();
    fresh.user();
    const { summary } = await fresh.run([...APPLY(), ...args], extra);
    assert.equal(summary.exitCode, 1, label);
    assert.match(summary.aborted.join(" "), pattern, label);
    assertUntouched(fresh, label);
  }
});

// ── Wiring ───────────────────────────────────────────────────────────────────────────────────────────────────────

test("the command line loads the app's own grant modules (not copies) without any network or database access", () => {
  const app = loadBackfillApp({});
  for (const name of ["provisionUsdcGrant", "usdcGrantMode", "grantSettings", "usdcGrantTreasuryHeadroom", "authEligibility", "grantPaidInAnotherEpoch"] as const)
    assert.equal(typeof app.grants[name], "function", name);
  assert.equal(app.grants.USDC_GRANT_UNITS, 1_000_000_000n);
  for (const name of ["treasuryConfig", "verifyTestnet", "latestLedgerRecord", "rpcTransactionStatus"] as const)
    assert.equal(typeof app.treasury[name], "function", name);
  const source = readFileSync(new URL("./backfill-usdc-grants.mts", import.meta.url), "utf8");
  assert.match(source, /provisionUsdcGrant\(item\.wallet\.userId, "backfill"\)/, "every grant goes through the app's grant path");
  assert.doesNotMatch(source, /submitTransaction|TransactionBuilder|Keypair\.fromSecret|env\.USDC_GRANT_MODE\s*=(?!=)|\.(?:insert|update|upsert|delete)\(\s*\{/,
    "the script builds, signs, submits and writes nothing itself, and never sets the mode");
});

test("CI runs this suite, and the runbook carries the dry run first, the apply flags, resume and stop", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  assert.match(pkg.scripts["test:usdc"], /scripts\/usdc-backfill\.test\.mts/);
  const runbook = readFileSync(new URL("../../docs/operations/usdc-backfill.md", import.meta.url), "utf8");
  for (const pattern of [/scripts\/backfill-usdc-grants\.mts --project/, /--apply --owner-go/, /--treasury-production-only/, /--after/,
    /USDC_GRANT_MODE=signup/, /## .*[Ss]top/, /## .*[Rr]esume/, /## .*[Aa]fter/, /--exclude-file/, /env -i PATH="\$PATH" HOME="\$HOME"/,
    /join wallets/, /wait 3 minutes/i])
    assert.match(runbook, pattern, String(pattern));
});
