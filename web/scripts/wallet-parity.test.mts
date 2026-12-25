import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { WALLET_PARITY_COPY, walletMessage, walletText, type WalletParityKey } from "../lib/i18n/wallet-parity.ts";
import { usdShort } from "../lib/ui/usd-short.ts";
import { appRequire } from "./app-require.ts";
import { parseWalletActivityDetailId, type WalletActivityItem } from "../lib/wallet-activity.ts";

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const hash = "ab".repeat(32);
const feeWallet = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const destination = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";

test("wallet copy keeps English keys and complete Tagalog, Indonesian and Vietnamese rows with the same placeholders", () => {
  for (const [key, row] of Object.entries(WALLET_PARITY_COPY)) {
    assert.equal(walletText("en", key as WalletParityKey), key);
    for (const translated of row) {
      assert.ok(translated.trim(), key);
      assert.deepEqual(translated.match(/\{\w+\}/g)?.sort() ?? [], key.match(/\{\w+\}/g)?.sort() ?? [], key);
      assert.equal(translated.includes("—"), false, key);
    }
  }
  assert.equal(walletText("id", "Withdrawal on its way"), "Penarikan sedang diproses");
  assert.equal(walletMessage("vi", "custom provider error"), "custom provider error");
});

function comeBackModule(canGoBack: boolean) {
  const router = { calls: [] as string[], back() { this.calls.push("back"); }, replace(href: string) { this.calls.push(`replace:${href}`); }, push(href: string) { this.calls.push(`push:${href}`); } };
  const told: unknown[] = [], window: Record<string, unknown> = { location: { search: "?to=jamal_r", origin: "https://salapi.app" } };
  window.parent = window;
  const load = appRequire({ globals: { window }, stubs: {
    "next/navigation": { useRouter: () => router, usePathname: () => "/send" },
    "@/lib/ui/app-navigation": { canGoBackInApp: () => canGoBack },
  } });
  return { ...load<typeof import("../lib/ui/come-back.ts")>("@/lib/ui/come-back"), router, told,
    /** As the web's Donate popup draws it: the screen is in a frame. */
    frame() { window.parent = { postMessage: (message: unknown, origin: string) => told.push([message, origin]) }; } };
}

test("come-back paths are same-origin app paths only, and Top up keeps where to return", () => {
  const { comeBackPath, topUpHref } = comeBackModule(false);
  assert.equal(comeBackPath("/send?to=jamal_r"), "/send?to=jamal_r");
  assert.equal(comeBackPath("/"), "/app");
  for (const unsafe of ["//evil.example", "https://evil.example/send", "/api/account/spending", "/tx/abc", "send", "", null, undefined]) assert.equal(comeBackPath(unsafe), null, String(unsafe));
  assert.equal(topUpHref("/donate/7/review"), "/topup?next=%2Fdonate%2F7%2Freview");
  assert.equal(topUpHref("//evil.example"), "/topup");
  assert.equal(topUpHref("/vault", { cur: "usdc" }), "/topup?cur=usdc&next=%2Fvault");
});

test("Add money keeps the form once and comes back by popping to the marked screen, or replacing when it is not behind", () => {
  const popped = comeBackModule(true);
  // useAddMoney is a hook only by name: it reads the router and path, then returns the handler.
  popped.useAddMoney(() => ({ to: "jamal_r", amount: "5" }))();
  assert.deepEqual(popped.router.calls, ["push:/topup?next=%2Fsend%3Fto%3Djamal_r"]);
  assert.deepEqual(popped.takeKept("/send"), { to: "jamal_r", amount: "5" });
  assert.equal(popped.takeKept("/send"), undefined, "a kept form is handed back once");
  popped.comeBack(popped.router, "topup", "/send?to=jamal_r", "/");
  assert.deepEqual(popped.router.calls.slice(1), ["back"]);

  const opened = comeBackModule(false);
  opened.comeBack(opened.router, "topup", "/vault", "/");
  assert.deepEqual(opened.router.calls, ["replace:/vault"]);
  opened.comeBack(opened.router, "topup", null, "/");
  assert.deepEqual(opened.router.calls.slice(1), ["replace:/app"]);
});

test("Add money says what is missing, to the cent above, and a form in the web's popup is kept by the page around it", () => {
  const donate = comeBackModule(false), values = { amount: "5", anonymous: "1", tip: "1.00" };
  donate.useAddMoney(() => values, 45_000_001n)();
  donate.useAddMoney(undefined, 0n)();
  assert.deepEqual(donate.router.calls, ["push:/topup?need=4.51&next=%2Fsend%3Fto%3Djamal_r", "push:/topup?next=%2Fsend%3Fto%3Djamal_r"]);
  assert.deepEqual(donate.told, [], "a page of its own tells nobody");
  donate.frame();
  donate.useAddMoney(() => values)();
  assert.deepEqual(donate.told, [[{ type: donate.KEPT_FORM, values }, "https://salapi.app"]]);
  // That page keeps it for the donation Add money comes back to.
  assert.match(readFileSync(new URL("../components/web/WebQuickDonate.tsx", import.meta.url), "utf8"), /data\?\.type === KEPT_FORM\) \{\s*if \(data\.values\) keepForm\(donatePath, data\.values\);/);
});

function successModule(options: { items: WalletActivityItem[]; code?: "unauthenticated" | "unavailable"; operations?: { id: string; type: string; transaction_hash: string; asset_balance_changes?: { type: string }[] }[] }) {
  const exports = {} as typeof import("../lib/server/walletSuccessReceipt.ts");
  const reads: string[] = [];
  runInNewContext(compile("../lib/server/walletSuccessReceipt.ts"), {
    exports, URL, AbortSignal,
    fetch: async (input: URL) => {
      assert.equal(input.origin, "https://horizon-testnet.stellar.org");
      return { ok: true, status: 200, json: async () => ({ _embedded: { records: options.operations ?? [] } }) };
    },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "../usdc") return { isWithdrawalFee: (to: string) => to === feeWallet };
      if (name === "../wallet-activity") return { parseWalletActivityDetailId };
      if (name === "./walletActivity") return { async currentWalletActivity(_cursor: null, detail: { operationId: string }) {
        reads.push(detail.operationId);
        if (options.code) return { ok: false, ownerId: null, address: null, code: options.code, error: "fixture" };
        return { ok: true, ownerId: "owner", address: destination, nextCursor: null, identities: [], items: options.items.filter(item => item.id.startsWith(detail.operationId)) };
      } };
      throw Error(`Unexpected success receipt dependency ${name}`);
    },
  });
  return { ...exports, reads };
}
const operation = "26000000000000001";
const item = (overrides: Partial<WalletActivityItem>): WalletActivityItem => ({
  id: `${operation}:payment`, hash, createdAt: "2026-12-02T12:00:00Z", direction: "sent", amountStroops: "10000000",
  asset: { code: "XLM", issuer: null, contractId: null, decimals: 7, network: "testnet" }, fee: { status: "unavailable" },
  counterparty: destination, kind: "payment", ...overrides,
});

test("success receipts read only the signed-in wallet's own movement and match the flow's direction", async () => {
  const id = `${hash}.${operation}.payment`;
  assert.equal((await successModule({ items: [item({})] }).readWalletSuccessReceipt(id, "send")).status, "ok");
  assert.equal((await successModule({ items: [item({ direction: "received" })] }).readWalletSuccessReceipt(id, "send")).status, "missing");
  assert.equal((await successModule({ items: [item({ direction: "received" })] }).readWalletSuccessReceipt(id, "topup")).status, "ok");
  assert.equal((await successModule({ items: [] }).readWalletSuccessReceipt(id, "send")).status, "missing", "another wallet's movement is not shown");
  assert.equal((await successModule({ items: [item({})], code: "unauthenticated" }).readWalletSuccessReceipt(id, "send")).status, "unauthenticated");
  assert.equal((await successModule({ items: [item({})], code: "unavailable" }).readWalletSuccessReceipt(id, "send")).status, "unavailable");
  assert.equal((await successModule({ items: [item({})] }).readWalletSuccessReceipt("not-a-receipt", "send")).status, "missing");
  const contract = item({ context: { type: "campaign-donation", contractId: "C".repeat(56), referenceId: "1", title: null } });
  assert.equal((await successModule({ items: [contract] }).readWalletSuccessReceipt(id, "send")).status, "missing");
});

test("a withdrawal receipt by hash is the payment to the destination, never Salapi's fee payment", async () => {
  const fee = "26000000000000002";
  const withdrawal = successModule({
    operations: [{ id: fee, type: "payment", transaction_hash: hash }, { id: operation, type: "payment", transaction_hash: hash }],
    items: [item({ id: `${fee}:payment`, counterparty: feeWallet }), item({ context: { type: "wallet-withdrawal", referenceId: null, title: null } })],
  });
  const result = await withdrawal.readWalletSuccessReceipt(hash, "withdraw");
  assert.equal(result.status, "ok");
  assert.equal(result.status === "ok" && result.receipt.counterparty, destination);
  assert.deepEqual(withdrawal.reads, [fee, operation]);
});

test("money added through the payment partner opens by its hash: the contract transfer to this wallet", async () => {
  const topup = successModule({
    operations: [{ id: operation, type: "invoke_host_function", transaction_hash: hash, asset_balance_changes: [{ type: "mint" }, { type: "transfer" }] }],
    items: [item({ id: `${operation}:sac:1`, direction: "received", kind: "soroban-transfer", counterparty: feeWallet, topup: true })],
  });
  const result = await topup.readWalletSuccessReceipt(hash, "topup");
  assert.equal(result.status, "ok"); assert.deepEqual(topup.reads, [operation]);
});

function gateModule(options: { configured: boolean; user?: { id: string } | null; error?: Error; throws?: Error }) {
  const exports = {} as typeof import("../lib/server/walletGate.ts");
  const redirects: string[] = [];
  runInNewContext(compile("../lib/server/walletGate.ts"), {
    exports, URLSearchParams,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "next/navigation") return { redirect(path: string) { redirects.push(path); throw Error("NEXT_REDIRECT"); } };
      if (name === "@supabase/supabase-js") return { isAuthSessionMissingError };
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/supabase/env") return { supabaseConfigured: () => options.configured };
      if (name === "@/lib/supabase/server") return { async createSupabaseServer() {
        if (options.throws) throw options.throws;
        return { auth: { async getUser() { return { data: { user: options.user ?? null }, error: options.error ?? null }; } } };
      } };
      throw Error(`Unexpected gate dependency ${name}`);
    },
  });
  return { ...exports, redirects };
}

test("money routes send a confirmed guest to sign-in with the way back, and never treat an outage as a guest", async () => {
  const guest = gateModule({ configured: true, user: null });
  await assert.rejects(guest.requireWalletSession("/send?to=jamal_r"), /NEXT_REDIRECT/);
  assert.deepEqual(guest.redirects, ["/signin?next=%2Fsend%3Fto%3Djamal_r"]);
  const missing = gateModule({ configured: true, user: null, error: new AuthSessionMissingError() });
  await assert.rejects(missing.requireWalletSession("/receive"), /NEXT_REDIRECT/);
  for (const signedInOrUnknown of [gateModule({ configured: true, user: { id: "owner" } }), gateModule({ configured: true, user: null, error: new Error("network") }), gateModule({ configured: true, throws: new Error("network") }), gateModule({ configured: false })]) {
    await signedInOrUnknown.requireWalletSession("/withdraw");
    assert.deepEqual(signedInOrUnknown.redirects, []);
  }
});

test("wallet inputs stay at 16 px or more so iOS Safari never zooms on focus", () => {
  const kit = readFileSync(new URL("../components/wallet/WalletKit.module.css", import.meta.url), "utf8");
  const amount = readFileSync(new URL("../components/wallet/AmountCard.module.css", import.meta.url), "utf8");
  assert.match(kit, /\.input \{[^}]*font: 400 16px\/24px/);
  assert.match(amount, /\.input \{[^}]*font: 500 56px\/64px/);
  const send = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  assert.match(send, /<input id="send-recipient" className=\{kit\.input\}/);
  const withdraw = readFileSync(new URL("../components/screens/UsdcWithdrawScreen.tsx", import.meta.url), "utf8");
  assert.equal((withdraw.match(/<input id="usdc-withdraw-(?:address|memo)" className=\{kit\.input\}/g) ?? []).length, 2);
});

test("Send has no inline username claim, so no visitor can start a server-signed registration from it", () => {
  const send = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(send, /registerUsername|send-claim|doClaim|Choose your username/);
  // The only client that imported registerUsername was Send; with no client reference Next does not expose it as an action.
  for (const path of ["../components/screens/ReceiveScreen.tsx", "../components/screens/UsdcWithdrawScreen.tsx", "../components/screens/PrototypeTopUpScreen.tsx"])
    assert.doesNotMatch(readFileSync(new URL(path, import.meta.url), "utf8"), /registerUsername/);
});

test("sending and success headings print dollars as the source's usdShort, exactly and without floats", () => {
  for (const [typed, shown] of [["5", "$5"], ["5.00", "$5"], ["3.3", "$3.30"], ["3.30", "$3.30"], ["1.5", "$1.50"], ["0.05", "$0.05"],
    ["1234.5", "$1,234.50"], ["999999.99", "$999,999.99"], ["5.", "$5"]] as const) assert.equal(usdShort(typed), shown, typed);
  const send = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  assert.match(send, /const pendingAmount = headingAmount\(/);
  assert.match(send, /displayAmount: headingAmount\(recipient\.input\)/);
});

test("the Send review names the recipient wallet in the short lower-case form and Salapi's fee as free", () => {
  const send = readFileSync(new URL("../components/screens/SendScreen.tsx", import.meta.url), "utf8");
  // `review`: the transfer the Review sheet holds, kept while it slides out after Close.
  assert.match(send, /<small>\{walletShortAddress\(review\.recipient\.address\)\}<\/small>/);
  assert.match(send, /<dt>\{w\("Salapi fee"\)\}<\/dt><dd><span>\{m\("Free"\)\}<\/span><\/dd>/);
  assert.equal(walletText("id", "{amount} available", { amount: "$2,412.26" }), "$2,412.26 tersedia");
  const css = readFileSync(new URL("../components/screens/SendRevamp.module.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /translateY\(1px\)/);
  assert.doesNotMatch(css.replace(/@media \(hover: hover\) and \(pointer: fine\) \{[^}]*\}[^}]*\}/g, ""), /:hover/);
});

test("Withdraw says it is checking the balance once, and names the sender and the memo on its receipt", () => {
  const withdraw = readFileSync(new URL("../components/screens/UsdcWithdrawScreen.tsx", import.meta.url), "utf8");
  assert.equal((withdraw.match(/w\("Checking your USDC balance…"\)/g) ?? []).length, 1);
  assert.match(withdraw, /name: `@\$\{handle\}`, you: w\("You"\)/);
  assert.match(withdraw, /receipt\.memo \? ` · \$\{w\("Memo"\)\.toLowerCase\(\)\} \$\{receipt\.memo\}` : ""/);
  assert.doesNotMatch(withdraw, /feeAddress/);
  assert.equal(walletText("id", "Withdraw"), "Tarik dana");
  assert.equal(walletText("id", "Add money"), "Isi saldo");
});
