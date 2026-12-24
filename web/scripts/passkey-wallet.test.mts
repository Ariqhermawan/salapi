import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Account, Contract, Keypair, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr, type Transaction } from "@stellar/stellar-sdk";
import {
  passkeyWalletsConfigured, isPasskeyWalletHost, passkeyLinkMessage, passkeyWalletHostRoute, passkeyWalletLook, passkeyWalletOrigins,
  passkeyWalletUrl, turnkeySignatureBase64,
} from "../lib/passkey-wallet.ts";
import { describeTransaction, type PasskeyContracts } from "../lib/passkey-review.ts";
import { passkeyCopy, type PasskeyCopyKey } from "../lib/i18n/passkey-wallet.ts";
import { appRequire } from "./app-require.ts";
import { createMemorySupabase } from "./seed/memory-supabase.ts";

// Passkey wallets (docs/noncustodial-wallet/DESIGN.md), allowlist only. No request leaves the process and no key below
// is real.

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("origins: Production defaults, overrides parsed to an origin, junk falls back", () => {
  assert.deepEqual(passkeyWalletOrigins({}), { wallet: "https://wallet.salapi.app", app: "https://salapi.app" });
  assert.deepEqual(passkeyWalletOrigins({ NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN: "http://wallet.localhost:3000/x?y", NEXT_PUBLIC_PASSKEY_APP_ORIGIN: "http://localhost:3000" }),
    { wallet: "http://wallet.localhost:3000", app: "http://localhost:3000" });
  assert.deepEqual(passkeyWalletOrigins({ NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN: "not a url" }).wallet, "https://wallet.salapi.app");
});

test("wallet host: only its two pages and a few exact files; its pages are 404 on every other host", () => {
  const wallet = "https://wallet.salapi.app";
  assert.equal(isPasskeyWalletHost("WALLET.salapi.app", wallet), true);
  assert.equal(isPasskeyWalletHost("salapi.app", wallet), false);
  assert.equal(passkeyWalletHostRoute("wallet.salapi.app", "/", wallet), "setup");
  assert.equal(passkeyWalletHostRoute("wallet.salapi.app", "/sign", wallet), "sign");
  for (const path of ["/app", "/send", "/api/passkey-wallet", "/signin", "/sign/x", "/_next/../app", "/icon-192.png.map", "/illustrations/page-pattern-x.webp"])
    assert.equal(passkeyWalletHostRoute("wallet.salapi.app", path, wallet), "not-found", path);
  for (const path of ["/icon-192.png", "/salapi-mark-prototype.svg", "/illustrations/page-pattern-dark.webp"])
    assert.equal(passkeyWalletHostRoute("wallet.salapi.app", path, wallet), "pass", path);
  for (const host of ["salapi.app", "wallet.salapi.app"]) {
    assert.equal(passkeyWalletHostRoute(host, "/passkey-wallet", wallet), "not-found");
    assert.equal(passkeyWalletHostRoute(host, "/passkey-wallet/sign", wallet), "not-found");
  }
  assert.equal(passkeyWalletHostRoute("salapi.app", "/send", wallet), "pass");
});

test("link proof: K's signature over sha256 of the exact challenge; Turnkey's r and s become Stellar's 64-byte base64", () => {
  const message = passkeyLinkMessage({ userId: "u1", walletAddress: "GA", nonce: "n", expiresAt: "2026-12-19T00:00:00.000Z" });
  assert.equal(message, "salapi-wallet-link-v1\nu1\nGA\nn\n2026-12-19T00:00:00.000Z");
  const key = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));
  const digest = createHash("sha256").update(message).digest();
  const signature = Buffer.from(key.sign(digest));
  const r = signature.subarray(0, 32).toString("hex"), s = signature.subarray(32).toString("hex");
  const converted = turnkeySignatureBase64(r, "0x" + s);
  assert.equal(converted, signature.toString("base64"));
  assert.ok(key.verify(digest, Buffer.from(converted!, "base64")));
  assert.equal(turnkeySignatureBase64("zz", s), null);
  assert.equal(turnkeySignatureBase64(undefined, s), null);
});

test("wallet host: a link carries the language and look; without them the browser's language and Light", () => {
  assert.equal(passkeyWalletUrl("/sign", { lang: "id", theme: "dark" }), "https://wallet.salapi.app/sign?lang=id&theme=dark");
  const look = (query: string, accept: string | null = null) => passkeyWalletLook(new URLSearchParams(query), accept);
  assert.equal(look("lang=vi&theme=dark", "id"), "salapi_locale=vi; salapi-theme=dark");
  assert.equal(look("", "id-ID,id;q=0.9,en;q=0.8"), "salapi_locale=id; salapi-theme=light");
  // What a stranger puts in the link reaches the page only as one of our own words.
  assert.equal(look("lang=xx%3B%20a%3Db&theme=%3Cscript%3E"), "salapi_locale=en; salapi-theme=light");
});

test("API: answers only salapi.app and wallet.salapi.app, writes need one of them as Origin, nothing is cached", () => {
  const route = read("../app/api/passkey-wallet/route.ts");
  assert.match(route, /origin === wallet \|\| origin === app \? origin : null/);
  assert.match(route, /if \(!allowedOrigin\(request\)\) return new Response\(null, \{ status: 403/);
  assert.match(route, /"Access-Control-Allow-Origin": wallet, "Access-Control-Allow-Credentials": "true"/);
  assert.doesNotMatch(route, /Access-Control-Allow-Origin": "\*"/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /attachPasskeySignature\(body\.id, body\.signature, verifiesPreparedTransaction\)/);
});

test("proxy and layout: the wallet host gets its own CSP (Turnkey only, no framing) and a bare page", () => {
  const proxy = read("../proxy.ts");
  assert.match(proxy, /passkeyWalletHostRoute\(hostHeaderName/);
  assert.match(proxy, /"frame-ancestors 'none'"/);
  // The page that approves a payment reaches Turnkey's signing API and nothing more of Turnkey's.
  assert.match(proxy, /https:\/\/api\.turnkey\.com\$\{setup \? " https:\/\/authproxy\.turnkey\.com https:\/\/challenges\.cloudflare\.com" : ""\}/);
  assert.match(proxy, /buildWalletCsp\(nonce, walletRoute === "setup"\)/);
  assert.ok(proxy.indexOf("passkeyWalletHostRoute(") < proxy.indexOf("adminHostRoute("), "the wallet host is decided before anything else");
  const layout = read("../app/layout.tsx");
  assert.match(layout, /isPasskeyWalletHost\(hostHeaderName/);
});

test("Send and Donate: a passkey wallet opens the approval in the tap and confirms only once the review is signed", () => {
  for (const path of ["../components/screens/SendScreen.tsx", "../components/screens/CauseV2DonationScreen.tsx"]) {
    const screen = read(path);
    assert.match(screen, /usePasskeyCustody\(\);/, path);
    const wait = screen.indexOf("await approval.wait()");
    const confirm = screen.search(/await (confirmUsernameSend|causeV2ConfirmDonation)\(/);
    if (path.includes("CauseV2Donation")) {
      // K2: one Donate tap prepares and confirms, so the window opens in the tap, before the prepare's await, and is
      // pointed at the donation once it is prepared (lib/passkey-approval.ts openPasskeyApproval).
      const donate = screen.slice(screen.indexOf("const donate = async () => {"));
      const opened = donate.indexOf("const passkey = openPasskeyApproval();");
      assert.ok(opened > 0 && opened < donate.indexOf("await prepareDonation("), "the window opens before the prepare is awaited");
      assert.doesNotMatch(donate.slice(0, opened), /= await |await [a-zA-Z.]+\(/, "no await before it");
      assert.match(donate, /finally \{ if \(!prepared\) \{ passkey\?\.close\(\);/, "a donation that was not prepared closes it");
      assert.ok(screen.indexOf("const approval = passkey.approve(prepared.intentId);") < wait, path);
      // The tip's own tap opens its own window; its approval also comes before its confirm.
      assert.match(screen, /onClick=\{\(\) => void sendTip\(tip\.usd, openPasskeyApproval\(\)\)\}/);
      const tip = screen.slice(screen.indexOf("const sendTip = async"), screen.indexOf("const send = async"));
      assert.ok(tip.indexOf("await passkey.approve(prepared.intentId).wait()") < tip.indexOf("await confirmOrganizerTip("), "tip: approved, then confirmed");
    } else assert.ok(screen.indexOf("startPasskeyApproval(") > 0 && wait > screen.indexOf("startPasskeyApproval("), path);
    assert.ok(wait > 0 && confirm > wait, path);
    assert.match(screen.slice(wait, confirm), /if \(outcome !== "signed"\) \{[^}]*return; \}/, path);
  }
  const helper = read("../lib/passkey-approval.ts");
  // No Turnkey organization (every deployment until the owner sets it): no custody read, so no screen gains a request.
  assert.match(helper, /if \(!passkeyWalletsConfigured\(\)\) \{ custody = "server"; return Promise\.resolve\(\); \}/);
  assert.equal(passkeyWalletsConfigured(""), false); assert.equal(passkeyWalletsConfigured("  "), false);
  assert.equal(passkeyWalletsConfigured(undefined), false); assert.equal(passkeyWalletsConfigured("org-123"), true);
  assert.equal((helper.match(/if \(!signsWithPasskey\(\)\) return null;/g) ?? []).length, 2);
  assert.match(helper, /window\.open\(target, "salapi-passkey"/);
});

test("Tip, a refund and a rating ask the passkey in the tap, and confirm on the server with its signature", () => {
  const order = (text: string, ...parts: string[]) => parts.reduce((from, part) => {
    const at = text.indexOf(part, from);
    assert.ok(at >= from, part);
    return at + part.length;
  }, 0);
  const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
  const tip = between(read("../components/screens/TipScreen.tsx"), "function confirmTip()", "function checkSubmitted()");
  order(tip, "startPasskeyApproval(reviewed.intentId)", "start(async", "await approval.wait()", 'if (outcome !== "signed")', "return; }", "keepUnresolved(", "await confirmOrganizerTip(");
  assert.match(tip, /if \(!approval\) keepUnresolved\(/, "a tip that still waits for its passkey is not an unresolved one");
  const refund = between(read("../components/screens/CauseV2ManageScreen.tsx"), "async function confirm()", "async function checkReceipt()");
  order(refund, "startPasskeyApproval(review.value.intentId)", "await approval.wait()", 'if (outcome !== "signed")', "return; }", "causeV2ConfirmRefund(");
  const rating = between(read("../components/screens/CauseV2DetailScreen.tsx"), "async function sendRating()", "async function checkRating()");
  order(rating, "openPasskeyApproval()", "await causeV2PrepareRating(", "await passkey.approve(prepared.intentId).wait()", 'if (outcome !== "signed")', "return; }", "await causeV2ConfirmRating(", "passkey?.close()");
  const actions = read("../app/cause-v2-actions.ts");
  for (const name of ["causeV2ConfirmDonation", "causeV2ConfirmRating", "causeV2ConfirmRefund"]) {
    const body = between(actions, `export async function ${name}(`, "\nexport ");
    assert.match(body, /await getConfirmSigning\(intent\)/, name);
    assert.match(body, /preparedContractCallHashAs\(confirm\.signing/, name);
    assert.match(body, /submitPreparedContractCallAs\(confirm\.signing/, name);
    assert.doesNotMatch(body, /signer\.secret|getAuthenticatedSigner/, name);
  }
});

const contractId = (fill: number) => StrKey.encodeContract(Buffer.alloc(32, fill));
const KNOWN: PasskeyContracts = { causeV2: contractId(31), causeV3: contractId(32), causeV4: contractId(33), causeV5: contractId(34),
  tipRouter: contractId(36), usdc: contractId(37), xlm: contractId(38) };

test("approve page: a payment Salapi makes from this wallet reads in words, and any other call is shown raw", () => {
  const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey(), other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
  const unknown = contractId(35);
  const u64 = (value: bigint) => nativeToScVal(value, { type: "u64" }), i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
  const u32 = (value: number) => nativeToScVal(value, { type: "u32" }), none = nativeToScVal(null);
  const who = (address: string) => nativeToScVal(address, { type: "address" });
  // As the page gets it: a prepared transaction back from its XDR.
  const text = (...operations: Parameters<TransactionBuilder["addOperation"]>[0][]) => {
    const built = new TransactionBuilder(new Account(wallet, "1"), { fee: "100", networkPassphrase: Networks.TESTNET });
    for (const operation of operations) built.addOperation(operation);
    return describeTransaction(TransactionBuilder.fromXDR(built.setTimeout(60).build().toXDR(), Networks.TESTNET) as Transaction, KNOWN);
  };
  const call = (contract: string, name: string, ...args: xdr.ScVal[]) => new Contract(contract).call(name, ...args);
  /** The page's English, line by line. */
  const say = passkeyCopy("en");
  const lines = (...given: Parameters<typeof text>) => {
    const read = text(...given);
    if ("raw" in read) return assert.fail(`raw: ${read.raw.join(" / ")}`);
    const words = (value: string | { key: PasskeyCopyKey; vars?: Record<string, string | number> }) => typeof value === "string" ? value : say(value.key, value.vars);
    return [words(read.title), ...read.rows.map(row => `${say(row.label)}: ${words(row.value)}`)];
  };
  const to = `To: ${other.slice(0, 6)}…${other.slice(-6)}`;
  assert.deepEqual(lines(call(KNOWN.usdc, "transfer", who(wallet), who(other), i128(125_000_000n))), ["Send $12.50 USDC", to]);
  assert.deepEqual(lines(call(KNOWN.xlm, "transfer", who(wallet), who(other), i128(125_000_000n))), ["Send 12.5 XLM", to]);
  assert.deepEqual(lines(call(KNOWN.tipRouter, "tip", who(wallet), who(other), i128(100_000_000n))), ["Tip $10.00 USDC", to, "Organizer gets: $9.80 USDC"]);
  assert.deepEqual(lines(call(KNOWN.causeV5, "donate", u64(12n), who(wallet), i128(125_000_000n), i128(5_000_000n))),
    ["Donate $12.50 USDC", "Cause: #12", "Tip to the organizer: $0.50 USDC"]);
  // A small amount keeps every digit it has, and no tip is said, not left out.
  assert.deepEqual(lines(call(KNOWN.causeV5, "donate", u64(12n), who(wallet), i128(10_000_001n), i128(0n))),
    ["Donate $1.0000001 USDC", "Cause: #12", "Tip to the organizer: None"]);
  assert.deepEqual(lines(call(KNOWN.causeV4, "donate", u64(3n), who(wallet), i128(10_000_000n))), ["Donate $1.00 USDC", "Cause: #3"]);
  assert.deepEqual(lines(call(KNOWN.causeV2, "donate", u64(3n), who(wallet), i128(10_000_000n))), ["Donate 1 XLM", "Cause: #3"]);
  assert.deepEqual(lines(call(KNOWN.causeV3, "rate", u64(3n), who(wallet), u32(4), none)), ["Rate this organizer 4 of 5", "Cause: #3"]);
  for (const contract of [KNOWN.causeV2, KNOWN.causeV3, KNOWN.causeV4, KNOWN.causeV5])
    assert.deepEqual(lines(call(contract, "refund", u64(12n), who(wallet))), ["Take back your refund", "Cause: #12", "Amount: Worked out by the cause's contract"]);

  // The same call on another contract, from another wallet, with other values, another function, or more than one: raw.
  const send = call(KNOWN.usdc, "transfer", who(wallet), who(other), i128(125_000_000n));
  for (const [what, ...operations] of [
    ["another token", call(unknown, "transfer", who(wallet), who(other), i128(125_000_000n))],
    ["from another wallet", call(KNOWN.usdc, "transfer", who(other), who(wallet), i128(125_000_000n))],
    ["nothing", call(KNOWN.usdc, "transfer", who(wallet), who(other), i128(0n))],
    ["an allowance", call(KNOWN.usdc, "approve", who(wallet), who(other), i128(125_000_000n), u32(1))],
    ["another cause contract", call(unknown, "donate", u64(12n), who(wallet), i128(125_000_000n), i128(0n))],
    ["another donor", call(KNOWN.causeV5, "donate", u64(12n), who(other), i128(125_000_000n), i128(0n))],
    ["a negative gift", call(KNOWN.causeV5, "donate", u64(12n), who(wallet), i128(-125_000_000n), i128(0n))],
    ["v5 without its tip", call(KNOWN.causeV5, "donate", u64(12n), who(wallet), i128(125_000_000n))],
    ["v4 with a tip", call(KNOWN.causeV4, "donate", u64(12n), who(wallet), i128(125_000_000n), i128(1n))],
    ["another donor's refund", call(KNOWN.causeV5, "refund", u64(12n), who(other))],
    ["six stars", call(KNOWN.causeV3, "rate", u64(3n), who(wallet), u32(6), none)],
    ["an organizer's claim", call(KNOWN.causeV5, "claim_income", u64(12n))],
    ["two payments", send, send],
    ["account settings", Operation.setOptions({ masterWeight: 0 })],
  ] as Array<[string, ...Parameters<typeof text>]>) assert.ok("raw" in text(...operations), what);
  const raw = (...given: Parameters<typeof text>) => { const read = text(...given); return "raw" in read ? read.raw : []; };
  // Money is an i128: a long id or time is shown as it is.
  assert.deepEqual(raw(call(unknown, "pay", u64(1_798_761_600n), i128(500_000n))), [`pay · ${unknown}`, "1798761600", "0.05 (i128, 7 decimals)"]);
  assert.deepEqual(raw(Operation.setOptions({ masterWeight: 0 })), ["setOptions", "masterWeight: 0"]);
  assert.match(read("../app/passkey-wallet/sign/page.tsx"), /causeV5: CONTRACTS\.causeCampaignV5Usdc, tipRouter: CONTRACTS\.tipRouterUsdc/, "the contracts it knows are the pinned ones");
});

test("wallet pages' words: every line in four languages, with the same blanks, and none that belongs elsewhere", () => {
  for (const file of ["passkey-wallet", "passkey-app"]) {
    const source = read(`../lib/i18n/${file}.ts`);
    const rows = [...source.matchAll(/^ {2}(\w+): (\[".*"\]),$/gm)].map(([, key, row]) => [key, JSON.parse(row) as string[]] as const);
    assert.ok(rows.length >= 8, file);
    for (const [key, row] of rows) {
      assert.equal(row.length, 4, key);
      const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
      for (const text of row) {
        assert.ok(text.trim(), key); assert.equal(blanks(text), blanks(row[0]), key);
        assert.doesNotMatch(text, /[\u2013\u2014]|\bQA\b|non-custodial/i, key);
      }
      assert.doesNotMatch(row[2], /dompet/i, key);
    }
  }
});

// ---- The server's steps (lib/server/passkeyWallet.ts) over an in-memory row and account. ----

const OWNER = "00000000-0000-4000-8000-000000000001";
const G = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 21)).publicKey(), K = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 22));
const ORG = "11111111-2222-4333-8444-555555555555";
type Steps = typeof import("../lib/server/passkeyWallet.ts");

function world(t: { mock: { timers: { enable(options: { apis: ["Date"]; now: number }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T10:00:00.000Z") });
  const db = createMemorySupabase();
  db.memory.rows("wallets").push({ user_id: OWNER, public_key: G, custody: "server", signer_public_key: null, turnkey_sub_org_id: null, username: "maria" });
  const chain = { master: 1, weights: new Map<string, number>(), threshold: 0 };
  const state = { signedIn: true, causes: 0, usdc: true, horizon: true, sent: [] as string[],
    /** What the network does with the next transaction: takes it, takes it but the answer is lost, or drops it. */
    network: "ok" as "ok" | "lost" | "dropped",
    beforeSend: null as null | (() => Promise<unknown>), env: { NONCUSTODIAL_WALLET_MODE: "allowlist", NONCUSTODIAL_WALLET_OWNERS: ` x, ${OWNER}` } as Record<string, string> };
  const send = async (name: string, change: () => void) => {
    const before = state.beforeSend; state.beforeSend = null; await before?.();
    state.sent.push(name);
    if (state.network !== "dropped") change();
    return state.network === "ok" ? { ok: true as const, hash: "a".repeat(64) } : { ok: false as const, pending: true, error: "No answer" };
  };
  const steps = appRequire({
    globals: { process: { env: state.env }, console: { ...console, error() {} } },
    stubs: {
      "server-only": {}, "@/lib/local-preview": { isLocalPreview: false }, "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
      "@/lib/supabase/admin": { createSupabaseAdmin: () => db },
      "@/lib/server/accountWallet": { readAccountWallet: async () => state.signedIn ? { ok: true, ownerId: OWNER, address: G } : { ok: false, code: "guest" } },
      "@/lib/server/accountDeletion": { launchedCauseCount: async () => state.causes },
      "@/lib/server/userWallet": { getAuthenticatedSigner: async () => ({ publicKey: G, secret: "server-key", demo: false }) },
      "@/lib/server/usdcWallet": { readTestnetAccount: async () => ({}), testnetUsdcBalance: () => ({ authorized: state.usdc }) },
      "@/lib/server/stellar": {
        readPasskeyCustody: async (_account: string, signer: string) => state.horizon ? { masterWeight: chain.master, signerWeight: chain.weights.get(signer) ?? 0,
          maxThreshold: chain.threshold, otherSigners: [...chain.weights].filter(([key, weight]) => key !== signer && weight > 0).length } : null,
        addPasskeySignerAs: (_secret: string, key: string) => send("add", () => chain.weights.set(key, 1)),
        removePasskeySignerAs: (_secret: string, key: string) => send("remove", () => chain.weights.delete(key)),
        prepareMasterKeyOff: async () => ({ ok: true, transactionXdr: "master-off" }),
        submitMasterKeyOff: (_xdr: string, signing: { signer: string }) => { assert.equal(signing.signer, K.publicKey()); return send("master", () => { chain.master = 0; }); },
      },
    },
  })<Steps>("@/lib/server/passkeyWallet");
  const row = () => db.memory.rows("passkey_wallet_setups")[0];
  const wallet = () => db.memory.rows("wallets")[0];
  const prove = async (key = K, challenge?: { userId: string; walletAddress: string; nonce: string; expiresAt: string }) => {
    const start = challenge ?? await steps.startPasskeySetup();
    if ("ok" in start && !start.ok) return assert.fail(start.issue);
    const digest = createHash("sha256").update(passkeyLinkMessage(start as Exclude<typeof start, { ok: false }>)).digest();
    return { signer: key.publicKey(), subOrgId: ORG, signature: Buffer.from(key.sign(digest)).toString("base64") };
  };
  const link = async () => steps.linkPasskeySetup(await prove());
  const stage = async () => { const read = await steps.passkeyWalletStatus(); return read.ok ? `${read.stage}/${read.custody}` : read.issue; };
  const last = { transactionXdr: "master-off", signature: Buffer.alloc(64, 1).toString("base64") };
  return { steps, state, chain, row, wallet, prove, link, stage, last, tick: (ms: number) => t.mock.timers.tick(ms) };
}
const refused = (issue: string) => ({ ok: false, issue });

test("move: three steps, and custody changes only once the account itself says Salapi's key is off", async t => {
  const { steps, state, chain, wallet, link, stage, last } = world(t);
  assert.equal(await stage(), "none/server");
  assert.deepEqual(await link(), { ok: true, stage: "linked" });
  assert.deepEqual(await steps.addPasskeySigner(), { ok: true, stage: "signer_added" });
  assert.equal(await stage(), "signer_added/server");
  assert.deepEqual(await steps.preparePasskeyMasterOff(), { ok: true, transactionXdr: "master-off", signer: K.publicKey(), subOrgId: ORG });
  assert.equal(wallet().custody, "server");
  assert.deepEqual(await steps.finishPasskeyMasterOff(last), { ok: true, stage: "done" });
  assert.deepEqual([wallet().custody, wallet().signer_public_key, wallet().turnkey_sub_org_id], ["turnkey", K.publicKey(), ORG]);
  assert.equal(await stage(), "done/turnkey");
  assert.deepEqual(state.sent, ["add", "master"]);
  // Asked again (a second window, an old page): nothing is sent twice, and there is no way back from here.
  assert.deepEqual(await steps.finishPasskeyMasterOff(last), { ok: true, stage: "done" });
  assert.deepEqual(await steps.undoPasskeySetup(), refused("too_late"));
  for (const step of [steps.startPasskeySetup, steps.addPasskeySigner, steps.preparePasskeyMasterOff]) assert.deepEqual(await step(), refused("changed"));
  assert.deepEqual(state.sent, ["add", "master"]); assert.equal(chain.master, 0);
});

test("move: an answer that was lost is read from the account, never sent again", async t => {
  const { steps, state, wallet, row, link, stage, last } = world(t);
  await link();
  state.network = "lost";
  assert.deepEqual(await steps.addPasskeySigner(), refused("pending"));
  assert.equal(await stage(), "linked/server");
  state.network = "ok";
  assert.deepEqual(await steps.addPasskeySigner(), { ok: true, stage: "signer_added" });
  assert.deepEqual(state.sent, ["add"]);
  state.network = "lost";
  assert.deepEqual(await steps.finishPasskeyMasterOff(last), refused("pending"));
  // The page closed there: the next look at the wallet, in Security or on the page, finishes the move.
  assert.equal(wallet().custody, "server");
  assert.equal(await stage(), "done/turnkey");
  assert.equal(row().stage, "done"); assert.deepEqual(state.sent, ["add", "master"]);
});

test("link: only K's own signature over the newest challenge, and a linked passkey is never replaced", async t => {
  const { steps, row, prove, link, tick } = world(t);
  const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 23));
  const good = await prove();
  assert.deepEqual(await steps.linkPasskeySetup({ ...good, signer: other.publicKey() }), refused("expired"));
  assert.deepEqual(await steps.linkPasskeySetup({ ...good, signer: G }), refused("wrong_passkey"));
  assert.deepEqual(await steps.linkPasskeySetup({ ...good, signature: undefined }), refused("wrong_passkey"));
  assert.deepEqual(await steps.linkPasskeySetup({ ...good, subOrgId: "../x" }), refused("wrong_passkey"));
  // A newer challenge (another window) ends the one before it; a challenge ends by itself after 15 minutes.
  const newer = await prove();
  assert.deepEqual(await steps.linkPasskeySetup(good), refused("expired"));
  tick(15 * 60_000);
  assert.deepEqual(await steps.linkPasskeySetup(newer), refused("expired"));
  assert.deepEqual(await link(), { ok: true, stage: "linked" });
  const started = await steps.startPasskeySetup();
  assert.equal(started.ok && started.stage, "linked");
  assert.deepEqual(await steps.linkPasskeySetup(await prove(other, started as never)), refused("changed"));
  assert.equal(row().signer_public_key, K.publicKey());
});

test("undo: the passkey leaves the account before the setup is forgotten, and a step still on its way is waited for", async t => {
  const { steps, state, chain, row, link, stage, tick } = world(t);
  assert.deepEqual(await steps.undoPasskeySetup(), { ok: true, stage: "none" });
  await link(); await steps.addPasskeySigner();
  state.env.NONCUSTODIAL_WALLET_OWNERS = ""; // taken off the list halfway: undo is still theirs
  assert.deepEqual(await steps.undoPasskeySetup(), { ok: true, stage: "none" });
  assert.equal(chain.weights.size, 0); assert.equal(row(), undefined); assert.deepEqual(state.sent, ["add", "remove"]);

  state.env.NONCUSTODIAL_WALLET_OWNERS = OWNER;
  await link();
  state.network = "dropped"; // sent, not on the account yet: it could still land
  assert.deepEqual(await steps.addPasskeySigner(), refused("pending"));
  assert.deepEqual(await steps.undoPasskeySetup(), refused("pending"));
  tick(150_000);
  assert.deepEqual(await steps.undoPasskeySetup(), { ok: true, stage: "none" });
  assert.equal(await stage(), "none/server");
});

test("undo in one window while another adds the passkey: whichever is first wins, and no key is left behind unseen", async t => {
  const { steps, state, chain, row, link, tick } = world(t);
  await link();
  // Undo asked while the add is being sent: it sees the mark the add made and waits.
  state.beforeSend = async () => assert.deepEqual(await steps.undoPasskeySetup(), refused("pending"));
  assert.deepEqual(await steps.addPasskeySigner(), { ok: true, stage: "signer_added" });
  assert.equal(row().stage, "signer_added");
  // An add sent while undo is taking the key off: the setup stays, so the page still knows about the key.
  state.beforeSend = async () => { tick(1); chain.weights.delete(K.publicKey()); assert.deepEqual(await steps.addPasskeySigner(), { ok: true, stage: "signer_added" }); };
  await steps.undoPasskeySetup();
  assert.equal(row()?.signer_public_key, K.publicKey());
});

test("last step: not while the passkey is missing from the account, nor beside a key that is not ours", async t => {
  const { steps, chain, row, link, stage, tick } = world(t);
  await link(); await steps.addPasskeySigner();
  chain.weights.set("G-someone", 1);
  assert.deepEqual(await steps.preparePasskeyMasterOff(), refused("other_signer"));
  chain.weights.clear();
  assert.deepEqual(await steps.preparePasskeyMasterOff(), refused("pending"), "Horizon a moment behind");
  tick(150_000);
  assert.deepEqual(await steps.preparePasskeyMasterOff(), refused("changed"));
  assert.equal(await stage(), "linked/server", "back to adding it");
  await steps.addPasskeySigner();
  chain.threshold = 2;
  assert.notEqual((await steps.preparePasskeyMasterOff()).ok, true, "a passkey under the account's threshold could not sign alone");
  // Salapi's key off, but the passkey can't act alone: custody stays, whatever the row says.
  chain.master = 0;
  await stage();
  assert.equal(row().stage, "signer_added"); assert.equal(await stage(), "signer_added/server");
});

test("who may move: an owner on the list, without causes to run, with USDC on, and only from their own account", async t => {
  const { steps, state, row } = world(t);
  const writes = () => [steps.startPasskeySetup(), steps.linkPasskeySetup({ signer: "", subOrgId: "", signature: "" }), steps.addPasskeySigner(), steps.preparePasskeyMasterOff()];
  const all = async (issue: string) => { for (const answer of await Promise.all(writes())) assert.deepEqual(answer, refused(issue)); assert.equal(row(), undefined); };
  for (const env of [{ NONCUSTODIAL_WALLET_MODE: "on" }, { NONCUSTODIAL_WALLET_MODE: "" }, { NONCUSTODIAL_WALLET_MODE: "allowlist", NONCUSTODIAL_WALLET_OWNERS: "x" }]) {
    Object.assign(state.env, env);
    await all("not_allowed");
  }
  assert.equal(steps.passkeyWalletAllowed(OWNER, {}), false); assert.equal(steps.passkeyWalletAllowed(null, state.env), false);
  Object.assign(state.env, { NONCUSTODIAL_WALLET_OWNERS: OWNER });
  state.causes = 1; await all("organizer"); state.causes = 0;
  state.usdc = false; await all("usdc_off"); state.usdc = true;
  state.signedIn = false; await all("signin");
});

test("Security's row: the wallet's page is asked once in a while, and a parking page is not it", async () => {
  const asked: string[] = [];
  let answer: () => Promise<Response> = async () => { throw new TypeError("no such host"); };
  const reach = () => appRequire({ stubs: { "server-only": {} }, globals: { fetch: (url: string) => { asked.push(url); return answer(); } } })<Steps>("@/lib/server/passkeyWallet").passkeyPageReachable;
  const down = reach();
  assert.equal(await down(), false); assert.equal(await down(), false);
  assert.deepEqual(asked, ["https://wallet.salapi.app/sign"]);
  answer = async () => new Response(null, { status: 200 });
  assert.equal(await reach()(), false, "a page that is not ours");
  answer = async () => new Response(null, { status: 200, headers: { "Permissions-Policy": "publickey-credentials-get=(self)" } });
  assert.equal(await reach()(), true);
  const screen = read("../components/screens/SecurityScreen.tsx");
  assert.match(screen, /if \(row !== "rowMove" \|\| \(body\.allowed && reachable\)\) setPasskey/);
  assert.match(screen, /onClick=\{passkey\.reachable \? /);
});

// ---- One signature by the passkey (lib/passkey-sign.ts), with a stand-in authenticator and Turnkey. ----

test("signing: one passkey prompt over exactly the body Turnkey gets, and each refusal has its own words", async () => {
  type Sign = typeof import("../lib/passkey-sign.ts");
  class PublicKeyCredential {}
  const bytes = (text: string) => new TextEncoder().encode(text).buffer;
  const calls = { prompts: [] as { challenge: string; rpId: string }[], requests: [] as { url: string; init: RequestInit }[] };
  let prompt: () => unknown = () => ({ rawId: bytes("credential?>"), response: { authenticatorData: bytes("data"), clientDataJSON: bytes("client"), signature: bytes("sig") } });
  let turnkey: () => Response | Promise<Response> = () => Response.json({});
  const load = (globals: Record<string, unknown> = {}) => appRequire({ globals: {
    window: { location: { hostname: "wallet.salapi.app" } }, PublicKeyCredential,
    navigator: { credentials: { async get({ publicKey }: { publicKey: { challenge: Uint8Array; rpId: string } }) {
      calls.prompts.push({ challenge: new TextDecoder().decode(publicKey.challenge), rpId: publicKey.rpId }); return prompt();
    } } },
    fetch: async (url: string, init: RequestInit) => { calls.requests.push({ url, init }); return turnkey(); }, ...globals,
  } })<Sign>("@/lib/passkey-sign");
  const input = { key: K.publicKey(), subOrgId: ORG, hex: "ab".repeat(32) };
  const signature = Buffer.from(K.sign(Buffer.from(input.hex, "hex")));
  turnkey = () => Response.json({ activity: { status: "ACTIVITY_STATUS_COMPLETED", result: { signRawPayloadResult: { r: signature.subarray(0, 32).toString("hex"), s: signature.subarray(32).toString("hex") } } } });
  assert.equal(await load().signWithPasskey(input), signature.toString("base64"));
  const [{ url, init }] = calls.requests, body = String(init.body), sent = JSON.parse(body);
  assert.equal(url, "https://api.turnkey.com/public/v1/submit/sign_raw_payload");
  assert.equal(calls.prompts.length, 1); assert.equal(calls.prompts[0].rpId, "wallet.salapi.app");
  assert.equal(calls.prompts[0].challenge, createHash("sha256").update(body).digest("hex"));
  assert.deepEqual([sent.organizationId, sent.parameters.signWith, sent.parameters.payload, sent.parameters.hashFunction], [ORG, input.key, input.hex, "HASH_FUNCTION_NOT_APPLICABLE"]);
  const stamp = JSON.parse((init.headers as Record<string, string>)["X-Stamp-Webauthn"]);
  assert.deepEqual(Object.keys(stamp), ["authenticatorData", "clientDataJson", "credentialId", "signature"]);
  assert.equal(stamp.credentialId, Buffer.from("credential?>").toString("base64url"));
  assert.equal(init.credentials, "omit");

  const refusal = async (issue: string, globals?: Record<string, unknown>) =>
    assert.rejects(load(globals).signWithPasskey(input), (error: { issue?: string }) => { assert.equal(error.issue, issue); return true; });
  turnkey = () => Response.json({ message: "no credential" }, { status: 401 }); await refusal("wrong_passkey");
  turnkey = () => Response.json({ message: "Signing quota exceeded" }, { status: 429 }); await refusal("passkey_quota");
  turnkey = () => { throw new TypeError("offline"); }; await refusal("passkey_unavailable");
  turnkey = () => Response.json({ activity: { status: "ACTIVITY_STATUS_CONSENSUS_NEEDED" } }); await refusal("passkey_unavailable");
  const before = calls.requests.length;
  prompt = () => { throw new DOMException("closed", "NotAllowedError"); }; await refusal("passkey_cancelled");
  prompt = () => null; await refusal("passkey_cancelled");
  await refusal("passkey_unsupported", { PublicKeyCredential: undefined });
  assert.equal(calls.requests.length, before, "nothing is asked of Turnkey without the passkey");
});

test("Confirm: a wallet that signs with a passkey is known before the tap; an unread one is asked again", async () => {
  type Approval = typeof import("../lib/passkey-approval.ts");
  let answer: () => Promise<Response> = async () => { throw new TypeError("offline"); };
  const opened: string[] = [], reads: string[] = [];
  const popup = { closed: false, close() { popup.closed = true; }, location: { replace(url: string) { opened.push(url); } } };
  const approval = appRequire({ globals: {
    process: { env: { NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID: "org-1" } }, document: { documentElement: { lang: "id", dataset: { theme: "dark" } } },
    window: { open: (url: string) => { opened.push(url); return popup; } }, setTimeout: (run: () => void) => { run(); return 0; },
    fetch: (url: string) => { reads.push(url); return answer(); },
  }, stubs: { react: { useEffect() {} } } })<Approval>("@/lib/passkey-approval");
  await approval.primePasskeyCustody();
  assert.equal(approval.startPasskeyApproval("i1"), null, "not known: the server refuses it if a passkey is needed");
  await new Promise(setImmediate);
  answer = async () => Response.json({ ok: true, custody: "turnkey" });
  await approval.primePasskeyCustody();
  const before = reads.length;
  const waiting = approval.startPasskeyApproval("i1");
  assert.equal(reads.length, before); assert.deepEqual(opened, ["https://wallet.salapi.app/sign?lang=id&theme=dark#i1"]);
  answer = async () => Response.json({ ok: true, review: { signed: true } });
  assert.equal(await waiting!.wait(), "signed");
  answer = async () => Response.json({ ok: false, issue: "review_gone" }, { status: 404 });
  assert.equal(await approval.startPasskeyApproval("i2")!.wait(), "expired");
  popup.closed = true; answer = async () => Response.json({ ok: true, review: { signed: false } });
  const closed = await approval.startPasskeyApproval("i3")!.wait();
  assert.equal(closed, "closed");
  assert.match(approval.passkeyApprovalMessage("closed"), /belum|tidak/i, "in the screen's language");
});
