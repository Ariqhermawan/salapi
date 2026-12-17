// D4 restricted receipt reports (SOW Appendix B, D4 A4): owner-only CSV, admin-only CSV and summary, formula-safe cells,
// server-owned labels, and wallet/account counts that never claim distinct people.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { adminHostRoute, hostHeaderName, isAdminHost } from "../lib/admin-host.ts";
import { csvCell, receiptFee, receiptLabel, receiptSummary, receiptsCsv, type ReceiptExportRow } from "../lib/receipt-export.ts";

const owner = "00000000-0000-4000-8000-000000000001";
const teammate = "00000000-0000-4000-8000-0000000000aa";
const wallet = "G" + "A".repeat(55);
const row = (change: Partial<ReceiptExportRow> = {}): ReceiptExportRow => ({
  source: "send", receiptId: "11111111-1111-4111-8111-111111111111", ownerId: owner, status: "confirmed", action: "send",
  asset: "USDC", wallet, recipient: "G" + "B".repeat(55), amountUnits: "10000000", maxFeeStroops: "100",
  feeChargedStroops: "90", feePayer: wallet,
  transactionHash: "a".repeat(64), innerHash: "", ledger: "123", createdAt: "2026-12-17T08:00:00.000Z",
  updatedAt: "2026-12-17T08:00:05.000Z", ...change,
});

test("every cell is quoted and anything a spreadsheet would run as a formula is neutralized", () => {
  for (const [value, cell] of [
    ["=HYPERLINK(\"x\")", `"'=HYPERLINK(""x"")"`], ["+1", `"'+1"`], ["-1", `"'-1"`], ["@SUM(A1)", `"'@SUM(A1)"`],
    ["\tx", `"'\tx"`], ["\rx", `"'\rx"`], ["plain", `"plain"`], ["a,b\nc", `"a,b\nc"`], [null, `""`], [undefined, `""`],
  ] as const) assert.equal(csvCell(value), cell, String(value));
});

test("the owner's CSV has no account column; the admin's names the account; labels are the server's", () => {
  const team = new Set([teammate]);
  const rows = [row(), row({ ownerId: teammate, receiptId: "22222222-2222-4222-8222-222222222222", status: "pending", ledger: "" })];
  const own = receiptsCsv([rows[0]], { environment: "production", team, admin: false }).split("\r\n");
  assert.equal(own[0], ["source", "receipt_id", "status", "network", "environment", "label", "action", "asset", "wallet", "recipient",
    "amount_units", "max_fee_stroops", "fee_charged_stroops", "fee_payer", "transaction_hash", "inner_hash", "ledger", "created_at",
    "updated_at"].map(csvCell).join(","));
  assert.doesNotMatch(own.join("\n"), new RegExp(owner));
  assert.match(own[1], /^"send","11111111-1111-4111-8111-111111111111","confirmed","testnet","production","participant",/);
  const all = receiptsCsv(rows, { environment: "preview", team, admin: true }).split("\r\n");
  assert.match(all[0], /"account_id"$/);
  assert.match(all[2], /"team",.*"00000000-0000-4000-8000-0000000000aa"$/);
  assert.equal(receiptLabel(owner, team), "participant");
  // A row's own fields can never set the label, the network or the environment.
  const forged = receiptsCsv([row({ action: "=1+1", recipient: "@evil" })], { environment: "production", team, admin: false });
  assert.match(forged, /"'=1\+1"/); assert.match(forged, /"'@evil"/); assert.match(forged, /"testnet","production","participant"/);
});

test("fees are what the chain charged and who it charged, never the reviewed ceiling posing as the fee paid", () => {
  const sponsor = "G" + "S".repeat(55);
  // A sponsored Send: the wallet reviewed a ceiling of 12168 stroops, the chain charged 7372 to the fee-bump's sponsor.
  assert.deepEqual(receiptFee({ feeChargedStroops: "7372", feePayer: sponsor, innerHash: "b".repeat(64) }, wallet),
    { feeChargedStroops: "7372", feePayer: sponsor });
  // Saved before the payer was recorded: without a fee bump the wallet paid; with one, the payer is left blank, not guessed.
  assert.deepEqual(receiptFee({ feeChargedStroops: "100", innerHash: null }, wallet), { feeChargedStroops: "100", feePayer: wallet });
  assert.deepEqual(receiptFee({ feeChargedStroops: "7372", innerHash: "b".repeat(64) }, wallet), { feeChargedStroops: "7372", feePayer: "" });
  // Not settled on chain yet, or unreadable: no fee and no payer.
  for (const receipt of [null, undefined, {}, { submitted: true }, { feeChargedStroops: 7372 }, { feeChargedStroops: "-1" },
    { feeChargedStroops: "1.5" }, { feeChargedStroops: "=1+1", feePayer: sponsor }])
    assert.deepEqual(receiptFee(receipt, wallet), { feeChargedStroops: "", feePayer: "" }, JSON.stringify(receipt));
  assert.deepEqual(receiptFee({ feeChargedStroops: "7372", feePayer: "@evil", innerHash: "b".repeat(64) }, wallet), { feeChargedStroops: "7372", feePayer: "" });
  const csv = receiptsCsv([row({ maxFeeStroops: "12168", feeChargedStroops: "7372", feePayer: sponsor, innerHash: "b".repeat(64) })],
    { environment: "production", team: new Set(), admin: false }).split("\r\n");
  const header = JSON.parse(`[${csv[0]}]`) as string[], cells = JSON.parse(`[${csv[1]}]`) as string[];
  const at = (column: string) => cells[header.indexOf(column)];
  assert.deepEqual([at("max_fee_stroops"), at("fee_charged_stroops"), at("fee_payer")], ["12168", "7372", sponsor]);
  assert.equal(header.includes("fee_stroops"), false);
});

test("the summary counts wallets and accounts, never people", () => {
  const team = new Set([teammate]);
  const summary = receiptSummary([row(), row({ status: "pending" }), row({ ownerId: teammate, wallet: "G" + "C".repeat(55), source: "settlement" })],
    { environment: "production", team });
  assert.deepEqual({ ...summary, byStatus: { ...summary.byStatus }, bySource: { ...summary.bySource } }, {
    network: "testnet", environment: "production", receipts: 3, byStatus: { confirmed: 2, pending: 1 }, bySource: { send: 2, settlement: 1 },
    wallets: 2, accounts: 2, teamAccounts: 1, note: "Wallet and account counts are technical validation, not counts of distinct people.",
  });
  assert.doesNotMatch(JSON.stringify(summary), /people"|humans|users":/);
});

function compile(path: string, requireMap: Record<string, unknown>, env: Record<string, string> = { NODE_ENV: "production" }) {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: Record<string, unknown> = {};
  runInNewContext(source, { exports, Response, URL, Request, TextDecoder, process: { env }, require(name: string) {
    assert.ok(name in requireMap, `Unexpected import: ${name}`); return requireMap[name];
  } });
  return exports;
}
const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
const exportLib = { receiptsCsv, receiptSummary };

function adminHttp(status: string) {
  return compile("../app/api/admin/cause-reports/http.ts", {
    "@/lib/server/adminAccess": { async readAdminAccess() { return { status, userId: teammate }; } },
    "@/lib/admin-host": { isAdminHost, hostHeaderName }, "@/lib/server/readRequestBodyUpTo": { async readRequestBodyUpTo() { return new Uint8Array(); } },
    "../../cause-reports/http": { privateHeaders },
  });
}
function serverExport(calls: unknown[]) {
  return { async readReceiptRows(scope: unknown) { calls.push(scope); return [row()]; }, receiptEnvironment: () => "production", receiptTeam: () => new Set([teammate]) };
}

test("admin receipt routes are served on the admin host only, and only to admins", async () => {
  for (const path of ["/api/admin/receipts/export", "/api/admin/receipts/summary"]) {
    assert.equal(adminHostRoute("admin.salapi.app", path), "pass");
    assert.equal(adminHostRoute("admin.salapi.app", path + "/x"), "not-found");
  }
  for (const [route, kind] of [["../app/api/admin/receipts/export/route.ts", "csv"], ["../app/api/admin/receipts/summary/route.ts", "json"]] as const) {
    for (const [status, code] of [["signin", 401], ["denied", 403], ["unavailable", 503]] as const) {
      const calls: unknown[] = [];
      const api = compile(route, { "@/lib/receipt-export": exportLib, "@/lib/server/receiptExport": serverExport(calls), "../../cause-reports/http": adminHttp(status) });
      const response = await (api.GET as (r: Request) => Promise<Response>)(new Request(`https://admin.salapi.app${route}`, { headers: { host: "admin.salapi.app" } }));
      assert.equal(response.status, code); assert.equal(calls.length, 0, "no receipts are read before access is decided");
    }
    // The app host never serves them, whoever asks.
    const appCalls: unknown[] = [];
    const onApp = compile(route, { "@/lib/receipt-export": exportLib, "@/lib/server/receiptExport": serverExport(appCalls), "../../cause-reports/http": adminHttp("admin") });
    assert.equal((await (onApp.GET as (r: Request) => Promise<Response>)(new Request("https://salapi.app/x", { headers: { host: "salapi.app" } }))).status, 404);
    assert.equal(appCalls.length, 0);
    const calls: unknown[] = [];
    const api = compile(route, { "@/lib/receipt-export": exportLib, "@/lib/server/receiptExport": serverExport(calls), "../../cause-reports/http": adminHttp("admin") });
    const response = await (api.GET as (r: Request) => Promise<Response>)(new Request("https://admin.salapi.app/x", { headers: { host: "admin.salapi.app" } }));
    assert.equal(response.status, 200); assert.deepEqual(calls, ["all"]);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    if (kind === "csv") { assert.match(response.headers.get("content-type") ?? "", /^text\/csv/); assert.match(await response.text(), /"account_id"/); }
    else assert.equal((await response.json() as { summary: { accounts: number } }).summary.accounts, 1);
  }
});

test("the owner's export reads only the signed-in account's own wallet, and refuses anyone signed out", async () => {
  const route = "../app/api/receipts/export/route.ts";
  const signedOut: unknown[] = [];
  const guest = compile(route, { "@/lib/receipt-export": exportLib, "@/lib/server/receiptExport": serverExport(signedOut),
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { throw Error("Sign in"); } }, "../../cause-reports/http": { privateHeaders } });
  assert.equal((await (guest.GET as (r: Request) => Promise<Response>)(new Request("https://salapi.app/api/receipts/export"))).status, 401);
  assert.equal(signedOut.length, 0);
  const calls: unknown[] = [];
  const own = compile(route, { "@/lib/receipt-export": exportLib, "@/lib/server/receiptExport": serverExport(calls),
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { return { ok: true, ownerId: owner, address: wallet }; } }, "../../cause-reports/http": { privateHeaders } });
  // No query can widen the scope.
  assert.equal((await (own.GET as (r: Request) => Promise<Response>)(new Request("https://salapi.app/api/receipts/export?owner=all"))).status, 400);
  const response = await (own.GET as (r: Request) => Promise<Response>)(new Request("https://salapi.app/api/receipts/export"));
  assert.equal(response.status, 200); assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ ownerId: owner, wallet }]);
  assert.match(response.headers.get("cache-control") ?? "", /private, no-store/);
  assert.doesNotMatch(await response.text(), /account_id/);
});
