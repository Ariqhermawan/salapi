import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Account, Contract, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, type Transaction, type xdr } from "@stellar/stellar-sdk";
import {
  passkeyWalletsConfigured, isPasskeyWalletHost, passkeyLinkMessage, passkeyWalletHostRoute, passkeyWalletOrigins, turnkeySignatureBase64,
} from "../lib/passkey-wallet.ts";
import { describeTransaction } from "../lib/passkey-review.ts";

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
  for (const path of ["/app", "/send", "/api/passkey-wallet", "/signin", "/sign/x", "/_next/../app", "/icon-192.png.map"])
    assert.equal(passkeyWalletHostRoute("wallet.salapi.app", path, wallet), "not-found", path);
  assert.equal(passkeyWalletHostRoute("wallet.salapi.app", "/icon-192.png", wallet), "pass");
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

test("server: the allowlist flag is off unless mode is allowlist and the owner is listed; custody flips only after Horizon", () => {
  const source = read("../lib/server/passkeyWallet.ts");
  assert.match(source, /import "server-only"/);
  assert.match(source, /NONCUSTODIAL_WALLET_MODE \?\? ""\)\.trim\(\) !== "allowlist"\) return false/);
  assert.match(source, /NONCUSTODIAL_WALLET_OWNERS/);
  // Every write step goes through movable(): signed in, allowed, wallet still on the server.
  for (const step of ["startPasskeySetup", "linkPasskeySetup", "addPasskeySigner", "preparePasskeyMasterOff", "finishPasskeyMasterOff"]) {
    const body = source.slice(source.indexOf(`export async function ${step}`));
    assert.match(body.slice(0, 400), /await movable\(\)/, step);
  }
  const finish = source.slice(source.indexOf("export async function finishPasskeyMasterOff"));
  assert.ok(finish.indexOf("readPasskeyCustody") < finish.indexOf('custody: "turnkey"'), "Horizon is read before custody changes");
  assert.match(finish, /custody\.masterWeight !== 0 \|\| custody\.signerWeight < 1 \|\| custody\.signerWeight < custody\.maxThreshold/);
  // The link proof is checked on the server, against the saved nonce and expiry.
  assert.match(source, /Keypair\.fromPublicKey\(signer\)\.verify\(digest/);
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
  assert.match(proxy, /https:\/\/api\.turnkey\.com https:\/\/authproxy\.turnkey\.com/);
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
  assert.match(helper, /if \(custody !== "turnkey"\) return null;/);
  assert.match(helper, /window\.open\(target, "salapi-passkey"/);
});

test("wallet pages: every signature asks the passkey, and the approve page reads the transaction itself", () => {
  const page = read("../components/passkey-wallet/PasskeyWallet.tsx");
  assert.match(page, /StamperType\.Passkey\)/);
  assert.doesNotMatch(page, /StamperType\.ApiKey/);
  assert.match(page, /TransactionBuilder\.fromXDR\(review\.transactionXdr, Networks\.TESTNET\)/);
  assert.match(page, /operation\.masterWeight !== 0 \|\| operation\.signer !== undefined/);
});

test("approve page: a Cause v5 gift or refund reads in words, and any other call is shown raw", () => {
  const wallet = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey(), other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
  const v5 = StrKey.encodeContract(Buffer.alloc(32, 34)), unknown = StrKey.encodeContract(Buffer.alloc(32, 35));
  const u64 = (value: bigint) => nativeToScVal(value, { type: "u64" }), i128 = (value: bigint) => nativeToScVal(value, { type: "i128" });
  const who = (address: string) => nativeToScVal(address, { type: "address" });
  // As the page gets it: a prepared transaction back from its XDR.
  const lines = (contract: string, name: string, ...args: xdr.ScVal[]) => {
    const built = new TransactionBuilder(new Account(wallet, "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract(contract).call(name, ...args)).setTimeout(60).build();
    return describeTransaction(TransactionBuilder.fromXDR(built.toXDR(), Networks.TESTNET) as Transaction, v5);
  };
  const short = `Cause contract ${v5.slice(0, 4)}…${v5.slice(-4)}`;
  assert.deepEqual(lines(v5, "donate", u64(12n), who(wallet), i128(125_000_000n), i128(5_000_000n)),
    ["Donate $12.50 USDC to cause 12", "Tip $0.50 USDC to its organizer", short]);
  // A small amount keeps every digit it has, and no tip is said, not left out.
  assert.deepEqual(lines(v5, "donate", u64(12n), who(wallet), i128(10_000_001n), i128(0n)), ["Donate $1.0000001 USDC to cause 12", "No tip", short]);
  assert.deepEqual(lines(v5, "refund", u64(12n), who(wallet)),
    ["Take back your refund from cause 12", "The cause contract works out the amount and pays it to this wallet", short]);
  // The same call on another contract, for another wallet, with other values, or another function: raw, never in words.
  for (const raw of [
    lines(unknown, "donate", u64(12n), who(wallet), i128(125_000_000n), i128(0n)),
    lines(v5, "donate", u64(12n), who(other), i128(125_000_000n), i128(0n)),
    lines(v5, "donate", u64(12n), who(wallet), i128(-125_000_000n), i128(0n)),
    lines(v5, "donate", u64(12n), who(wallet), i128(125_000_000n)),
    lines(v5, "refund", u64(12n), who(other)),
    lines(v5, "claim_income", u64(12n)),
  ]) assert.match(raw[0], /^(?:donate|refund|claim_income) on C[A-Z2-7]{7}…$/);
  // "amount" is for money only: a long id or time is shown as it is, and a small amount is not left as bare units.
  assert.deepEqual(lines(unknown, "pay", u64(1_798_761_600n), i128(500_000n)).slice(1), ["1798761600", "amount 0.05 (7-decimal units)"]);
  assert.match(read("../app/passkey-wallet/sign/page.tsx"), /causeV5=\{CONTRACTS\.causeCampaignV5Usdc\}/, "the contract it knows is the pinned one");
});
