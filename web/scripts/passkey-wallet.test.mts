import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Account, Asset, Contract, Keypair, Memo, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr, type Transaction } from "@stellar/stellar-sdk";
import {
  PASSKEY_SIGNATURE_NEEDED, PASSKEY_WALLET_ONLY, passkeyWalletsConfigured, isPasskeyWalletHost, passkeyLinkMessage, passkeyWalletHostRoute, passkeyWalletLook, passkeyWalletOrigins,
  passkeyWalletUrl, turnkeySignatureBase64,
} from "../lib/passkey-wallet.ts";
import { describeTransaction, type PasskeyContracts } from "../lib/passkey-review.ts";
import { passkeyAppCopy } from "../lib/i18n/passkey-app.ts";
import { passkeyCopy, type PasskeyCopyKey } from "../lib/i18n/passkey-wallet.ts";
import { SPONSOR_REFUSAL_COPY } from "../lib/i18n/sponsor-refusals.ts";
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

test("API: a write is taken from wallet.salapi.app alone, the app only reads, and nothing is cached", async () => {
  const route = read("../app/api/passkey-wallet/route.ts");
  const asked: string[] = [];
  const step = (name: string) => async () => { asked.push(name); return { ok: true, stage: "none" }; };
  const load = (env: Record<string, string> = {}) => appRequire({ globals: { process: { env } }, stubs: {
    "@/lib/server/confirmationIntent": { attachPasskeySignature: async () => { asked.push("review"); return true; }, readPendingPasskeyReview: async () => null },
    "@/lib/server/stellar": { verifiesPreparedTransaction: () => true },
    "@/lib/server/passkeyWallet": { passkeyWalletStatus: async () => ({ ok: true, allowed: true, custody: "server", walletAddress: G, stage: "none" }),
      startPasskeySetup: step("start"), linkPasskeySetup: step("link"), addPasskeySigner: step("signer"), preparePasskeyMasterOff: step("master-prepare"),
      finishPasskeyMasterOff: step("master-submit"), undoPasskeySetup: step("undo") },
  } })<{ GET(request: Request): Promise<Response>; POST(request: Request): Promise<Response>; OPTIONS(request: Request): Response }>("@/app/api/passkey-wallet/route");
  const steps = ["start", "link", "signer", "master-prepare", "master-submit", "undo", "review"];
  const post = async (api: ReturnType<typeof load>, name: string, origin: string | null) =>
    (await api.POST(new Request(`https://salapi.app/api/passkey-wallet?step=${name}`, { method: "POST", body: "{}", headers: origin ? { origin } : {} }))).status;
  const api = load();
  for (const origin of ["https://salapi.app", "https://evil.test", "null", null])
    for (const name of steps) assert.equal(await post(api, name, origin), 403, `${name} from ${origin}`);
  assert.deepEqual(asked, [], "no step of a move is even read");
  for (const name of steps) assert.equal(await post(api, name, "https://wallet.salapi.app"), 200, name);
  assert.deepEqual(asked.splice(0), steps);
  // A development server names its own two origins (lib/passkey-wallet.ts).
  const local = load({ NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN: "http://wallet.localhost:3000", NEXT_PUBLIC_PASSKEY_APP_ORIGIN: "http://localhost:3000" });
  assert.equal(await post(local, "start", "http://wallet.localhost:3000"), 200); assert.equal(await post(local, "start", "http://localhost:3000"), 403);
  const status = await api.GET(new Request("https://salapi.app/api/passkey-wallet?step=status"));
  assert.equal(status.status, 200); assert.equal(status.headers.get("cache-control"), "private, no-store"); assert.equal(status.headers.get("access-control-allow-origin"), null);
  const preflight = (origin: string) => api.OPTIONS(new Request("https://salapi.app/api/passkey-wallet", { method: "OPTIONS", headers: { origin } })).status;
  assert.deepEqual([preflight("https://wallet.salapi.app"), preflight("https://evil.test")], [204, 403]);
  assert.doesNotMatch(read("../lib/passkey-approval.ts") + read("../components/screens/SecurityScreen.tsx"), /method: "POST"/, "the app only asks");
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
  const withdraw = between(read("../components/screens/UsdcWithdrawScreen.tsx"), "const confirm = async () => {", "await confirmWalletUsdcWithdrawal(");
  order(withdraw, "startPasskeyApproval(prepared.intentId)", "await approval.wait()", 'if (outcome !== "signed")', "return; }");
  assert.doesNotMatch(withdraw.slice(0, withdraw.indexOf("startPasskeyApproval(")), /await /, "the window opens in the tap");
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
  tipRouter: contractId(36), usdc: contractId(37), xlm: contractId(38),
  usdcIssuer: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 39)).publicKey(), withdrawalFee: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 40)).publicKey() };

test("approve page: a payment Salapi makes from this wallet reads in words, and any other call is shown raw", () => {
  const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey(), other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
  const unknown = contractId(35), contractFree = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 41)).publicKey();
  const u64 = (value: bigint) => nativeToScVal(value, { type: "u64" }), i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
  const u32 = (value: number) => nativeToScVal(value, { type: "u32" }), none = nativeToScVal(null);
  const who = (address: string) => nativeToScVal(address, { type: "address" });
  // As the page gets it: a prepared transaction back from its XDR.
  let memo: Memo = Memo.none();
  const text = (...operations: Parameters<TransactionBuilder["addOperation"]>[0][]) => {
    const built = new TransactionBuilder(new Account(wallet, "1"), { fee: "100", networkPassphrase: Networks.TESTNET, memo });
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

  // Withdraw is two classic payments: to the address, and Salapi's fee. The memo an exchange asks for is part of it.
  const usdc = new Asset("USDC", KNOWN.usdcIssuer), pay = (destination: string, amount: string, asset = usdc, source?: string) => Operation.payment({ destination, amount, asset, source });
  const out = pay(other, "4.75"), feeOut = pay(KNOWN.withdrawalFee, "0.25"), rest = ["Salapi withdrawal fee: $0.25 USDC", "They receive: $4.75 USDC"];
  assert.deepEqual(lines(out, feeOut), ["Withdraw $5.00 USDC", to, ...rest]);
  for (const [set, said] of [[Memo.text("Café 104729"), "Café 104729"], [Memo.id("18446744073709551615"), "18446744073709551615"]] as const) {
    memo = set; assert.deepEqual(lines(out, feeOut), ["Withdraw $5.00 USDC", to, `Memo: ${said}`, ...rest]);
  }
  memo = Memo.hash(Buffer.alloc(32, 1)); assert.ok("raw" in text(out, feeOut), "a memo Salapi never writes");
  memo = Memo.none();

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
    ["a withdrawal without the fee", out],
    ["a withdrawal whose fee goes elsewhere", out, pay(contractFree, "0.25")],
    ["a withdrawal with a third payment", out, feeOut, out],
    ["a withdrawal in another USDC", pay(other, "4.75", new Asset("USDC", other)), feeOut],
    ["a withdrawal in XLM", pay(other, "4.75", Asset.native()), pay(KNOWN.withdrawalFee, "0.25", Asset.native())],
    ["a withdrawal from another account", pay(other, "4.75", usdc, contractFree), feeOut],
    ["account settings", Operation.setOptions({ masterWeight: 0 })],
  ] as Array<[string, ...Parameters<typeof text>]>) assert.ok("raw" in text(...operations), what);
  const raw = (...given: Parameters<typeof text>) => { const read = text(...given); return "raw" in read ? read.raw : []; };
  // Money is an i128: a long id or time is shown as it is.
  assert.deepEqual(raw(call(unknown, "pay", u64(1_798_761_600n), i128(500_000n))), [`pay · ${unknown}`, "1798761600", "0.05 (i128, 7 decimals)"]);
  assert.deepEqual(raw(Operation.setOptions({ masterWeight: 0 })), ["setOptions", "masterWeight: 0"]);
  assert.match(read("../app/passkey-wallet/sign/page.tsx"), /causeV5: CONTRACTS\.causeCampaignV5Usdc, tipRouter: CONTRACTS\.tipRouterUsdc[^}]*usdcIssuer: STELLAR_TESTNET_USDC\.issuer, withdrawalFee: USDC_WITHDRAWAL_FEE_WALLET/, "the contracts it knows are the pinned ones");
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
  // Every screen that can meet a refusal looks its sentence up in SPONSOR_REFUSAL_COPY (spread into their dictionaries).
  for (const sentence of [PASSKEY_WALLET_ONLY, PASSKEY_SIGNATURE_NEEDED]) assert.equal(new Set([sentence, ...(SPONSOR_REFUSAL_COPY as Record<string, readonly string[]>)[sentence]]).size, 4, sentence);
  // What can't be undone is told before it: MoveWallet.tsx shows this on each step, the last one too.
  assert.match(passkeyCopy("en")("notYetText"), /start a cause, use savings or Arisan, top up or cash out in a local currency, rate or take a refund from an old campaign, claim a username or delete your account/);
  assert.doesNotMatch(passkeyCopy("en")("notYetText"), /withdraw/i, "Withdraw asks the passkey like Send");
});

// ---- The server's steps (lib/server/passkeyWallet.ts) over an in-memory row and account. ----

const OWNER = "00000000-0000-4000-8000-000000000001";
const G = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 21)).publicKey(), K = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 22));
const ORG = "11111111-2222-4333-8444-555555555555";
type Steps = typeof import("../lib/server/passkeyWallet.ts");
type OldCampaign = { id: bigint; escrow: bigint; approvals: string[]; config: { creator: string; review_deadline: bigint } };

function world(t: { mock: { timers: { enable(options: { apis: ["Date"]; now: number }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T10:00:00.000Z") });
  const db = createMemorySupabase();
  db.memory.rows("wallets").push({ user_id: OWNER, public_key: G, custody: "server", signer_public_key: null, turnkey_sub_org_id: null, username: "maria" });
  const chain = { master: 1, weights: new Map<string, number>(), threshold: 0 };
  const state = { signedIn: true, causes: 0, usdc: true, order: "" as "" | "on its way" | "unread", horizon: true, sent: [] as string[],
    /** Money in contracts: a savings goal, Arisan rooms, old campaigns newest first; `unread` names a contract that doesn't answer. */
    saved: null as bigint | null, rooms: [] as { status: string; locked: bigint }[], old: { D4: [], D5: [] } as Record<string, OldCampaign[]>, unread: "",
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
      "@/lib/server/arisanGatherings": { arisanGatheringContract: (kind: string) => kind === "installments" ? null : kind },
      "@/lib/server/rampOrders": { rampOrderUnderWay: async () => { if (state.order === "unread") throw new Error("unread"); return state.order === "on its way"; } },
      "@/lib/server/stellar": {
        sc: { addr: (value: string) => value, u32: (value: number) => value, u64: (value: bigint) => value },
        smartSavingsId: () => "SAVINGS", arisanRoomsV42Id: () => null, donationCampaignId: () => "D4", recurringCampaignId: () => "D5",
        async readContract(contract: string, method: string, [first, second]: [never, never]) {
          if (state.unread === contract) throw new Error("No answer");
          if (method === "goal_of") { assert.equal(first, G); if (state.saved === null) throw new Error("HostError: Error(Contract, #5)"); return { saved: state.saved }; }
          if (method === "room_count") return contract === "scheduled" ? state.rooms.length : 0;
          if (method === "locked_of") { assert.equal(second, G); return state.rooms[first - 1].locked; }
          if (method === "get_room") return { status: [state.rooms[first - 1].status] };
          assert.equal(method, "campaigns");
          return state.old[contract].filter(campaign => first === 0n || campaign.id < first).slice(0, second);
        },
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

test("who may move: not while money sits where a passkey can't take it out, and a read that fails refuses", async t => {
  const { steps, state, link, last } = world(t);
  const now = BigInt(Date.now()) / 1000n, campaign = (id: number, more: Partial<OldCampaign> = {}, creator = G, until = now + 60n): OldCampaign =>
    ({ id: BigInt(id), escrow: 0n, approvals: [], config: { creator, review_deadline: until }, ...more });
  const start = async () => { const answer = await steps.startPasskeySetup(); return answer.ok ? "ok" : answer.issue; };
  state.saved = 1n; assert.equal(await start(), "savings");
  state.saved = 0n; assert.equal(await start(), "ok", "an empty goal holds nothing");
  state.order = "on its way"; assert.equal(await start(), "local_order"); state.order = "unread"; assert.equal(await start(), "account_unread"); state.order = "";
  for (const [status, issue] of [["Open", "arisan"], ["Active", "arisan"], ["Done", "ok"], ["Dissolved", "ok"]] as const) {
    state.rooms = [{ status: "Active", locked: 0n }, { status, locked: 5n }];
    assert.equal(await start(), issue, status);
  }
  for (const contract of ["D4", "D5"]) {
    // Theirs is on the second page, behind ten of other people's.
    const others = Array.from({ length: 10 }, (_, index) => campaign(12 - index, { escrow: 9n }, "G-someone"));
    for (const [what, mine, issue] of [
      ["still collecting or in review", campaign(1, { escrow: 5n }), "old_campaign"],
      ["approved, not paid out yet", campaign(1, { escrow: 5n, approvals: ["a", "b"] }, G, now - 1n), "old_campaign"],
      ["ended unpaid: only its donors can take that back", campaign(1, { escrow: 5n, approvals: ["a"] }, G, now - 1n), "ok"],
      ["paid out", campaign(1), "ok"],
    ] as const) { state.old[contract] = [...others, mine]; assert.equal(await start(), issue, `${contract}: ${what}`); }
    state.old[contract] = [{ ...campaign(1), escrow: undefined as never }];
    assert.equal(await start(), "account_unread", "an answer that is not a campaign");
    state.old[contract] = [];
  }
  for (const contract of ["SAVINGS", "upfront", "scheduled", "D4", "D5"]) {
    state.unread = contract; assert.equal(await start(), "account_unread", contract);
  }
  state.unread = "";
  // Asked again before the step that can't be undone: money saved after the first ones stops it there.
  await link(); await steps.addPasskeySigner();
  state.saved = 7n;
  assert.deepEqual(await steps.preparePasskeyMasterOff(), refused("savings"));
  assert.deepEqual(await steps.finishPasskeyMasterOff(last), refused("savings"));
  assert.deepEqual(state.sent, ["add"]);
  assert.deepEqual(await steps.undoPasskeySetup(), { ok: true, stage: "none" }, "stopping stays possible");
});

test("Confirm: what a passkey wallet can't sign is refused before a review is saved or used up", async () => {
  const db = createMemorySupabase(), key = K.publicKey();
  const walletRow = (user_id: string, public_key: string) => ({ user_id, public_key, custody: "turnkey", signer_public_key: key, turnkey_sub_org_id: ORG });
  db.memory.rows("wallets").push(walletRow(OWNER, G));
  let passkey = true, me = { ownerId: OWNER, address: G };
  const service = appRequire({ stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => db },
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ...me, ...(passkey ? { passkey } : {}) }) },
  } })<typeof import("../lib/server/confirmationIntent.ts")>("@/lib/server/confirmationIntent");
  const rows = () => db.memory.rows("wallet_confirmation_intents");
  const review = (action: Parameters<typeof service.createConfirmationIntent>[0]["action"]) => service.createConfirmationIntent({ action, payload: {}, transactionXdr: "xdr", feeStroops: "100" });
  for (const action of ["campaign_refund", "campaign_create", "cause_v1_refund", "cause_v2_create", "cause_v5_create", "cause_v5_withdraw", "cause_v5_claim"] as const) {
    await assert.rejects(review(action), { message: PASSKEY_WALLET_ONLY }, action);
    // A review opened just before the wallet moved.
    passkey = false; const { id } = await review(action); passkey = true;
    await assert.rejects(service.consumeConfirmationIntent(id, action), { message: PASSKEY_WALLET_ONLY }, action);
    assert.equal(rows().splice(0)[0].consumed_at, null, `${action} is not used up`);
  }
  for (const action of ["username_send", "wallet_usdc_withdrawal", "cause_v2_donate", "cause_v2_rate", "cause_v2_refund", "cause_v5_donate"] as const) {
    const { id } = await review(action);
    await assert.rejects(service.consumeConfirmationIntent(id, action), { message: PASSKEY_SIGNATURE_NEEDED }, action);
    assert.equal(rows()[0].consumed_at, null, `${action} waits for the passkey`);
    assert.equal(await service.attachPasskeySignature(id, "signature", () => true), true);
    assert.deepEqual((({ userSignature, userSigner }) => [userSignature, userSigner])(await service.consumeConfirmationIntent(id, action)), ["signature", key]);
    await assert.rejects(service.consumeConfirmationIntent(id, action), /expired or was already used/);
    rows().splice(0);
  }
  // Another passkey wallet neither reads nor signs it: the same address under another account, then the same account with another address.
  for (const other of [{ ownerId: "00000000-0000-4000-8000-0000000000ff", address: G }, { ownerId: OWNER, address: key }]) {
    const { id } = await review("username_send");
    assert.equal((await service.readPendingPasskeyReview(id))?.id, id);
    const [own] = db.memory.rows("wallets").splice(0, 1, walletRow(other.ownerId, other.address));
    me = other;
    assert.equal(await service.readPendingPasskeyReview(id), null);
    assert.equal(await service.attachPasskeySignature(id, "signature", () => true), false);
    db.memory.rows("wallets").splice(0, 1, own); me = { ownerId: OWNER, address: G };
    assert.equal((await service.readPendingPasskeyReview(id))?.signed, false, "nothing was signed for it");
    rows().splice(0);
  }
  // A server wallet: every action, and no passkey asked.
  passkey = false;
  const { id } = await review("cause_v5_create");
  assert.equal((await service.consumeConfirmationIntent(id, "cause_v5_create")).userSignature, null);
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
  // A wallet that has not moved is invited to; the row must not say its passkey already guards it.
  assert.deepEqual((["en", "tl", "id", "vi"] as const).map(locale => passkeyAppCopy(locale)("rowMove")),
    ["Move your wallet to a passkey", "Ilipat ang wallet mo sa passkey", "Pindahkan wallet kamu ke passkey", "Chuyển ví của bạn sang passkey"]);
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
    process: { env: { NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID: "org-1" } }, document: { documentElement: { lang: "id", dataset: { theme: "dark" } }, addEventListener() {} },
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

test("Confirm: a wallet moved in another tab is noticed on coming back, and by the tap after a refused one", async () => {
  type Approval = typeof import("../lib/passkey-approval.ts");
  let status: Record<string, unknown> = {}, reads = 0, shown = () => {};
  const page = { visibilityState: "visible", documentElement: { lang: "en", dataset: {} }, addEventListener(name: string, run: () => void) { assert.equal(name, "visibilitychange"); shown = run; } };
  const load = () => appRequire({ globals: { process: { env: { NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID: "org-1" } }, document: page,
    window: { open: () => ({ closed: false }) }, fetch: async () => { reads++; return Response.json({ ok: true, ...status }); } }, stubs: { react: { useEffect() {} } } })<Approval>("@/lib/passkey-approval");
  const settled = () => new Promise(setImmediate).then(() => new Promise(setImmediate));
  const server = { custody: "server", allowed: false, stage: "none" }, moved = { custody: "turnkey", allowed: true, stage: "done" };

  // Hidden while the wallet moves, then shown again.
  status = { ...server, allowed: true }; let approval = load(); await approval.primePasskeyCustody();
  await approval.primePasskeyCustody(); assert.equal(reads, 1, "one read for a page, however many screens open");
  page.visibilityState = "hidden"; shown(); assert.equal(reads, 1);
  status = moved; page.visibilityState = "visible"; shown(); await settled();
  assert.equal(reads, 2); assert.ok(approval.startPasskeyApproval("i1"), "the next tap asks the passkey");
  shown(); await settled(); assert.equal(reads, 2, "a passkey wallet never goes back, so it is not asked again");

  // Two windows side by side: this one stays visible. The refused Confirm's own tap has already asked again.
  status = { ...server, allowed: true }; approval = load(); await approval.primePasskeyCustody();
  status = moved;
  assert.equal(approval.startPasskeyApproval("i2"), null, "refused by the server, nothing sent");
  await settled(); assert.ok(approval.startPasskeyApproval("i2"));

  // An account that can't move asks nothing more, however often it confirms or comes back.
  status = server; approval = load(); await approval.primePasskeyCustody(); reads = 0;
  for (let tap = 0; tap < 3; tap++) { assert.equal(approval.startPasskeyApproval("i3"), null); shown(); }
  await settled(); assert.equal(reads, 0);
});
