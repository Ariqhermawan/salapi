// D4 restricted receipt reports (SOW Appendix B, D4 A4): owner-only CSV, admin-only CSV and summary, formula-safe cells,
// server-owned labels, and wallet/account counts that never claim distinct people.
import test from "node:test";
import assert from "node:assert/strict";
import { adminHostRoute } from "../lib/admin-host.ts";
import { csvCell, receiptFee, receiptLabel, receiptSummary, receiptsCsv, type ReceiptExportRow } from "../lib/receipt-export.ts";
import { appRequire } from "./app-require.ts";

const owner = "00000000-0000-4000-8000-000000000001";
const teammate = "00000000-0000-4000-8000-0000000000aa";
const wallet = "G" + "A".repeat(55);
const row = (change: Partial<ReceiptExportRow> = {}): ReceiptExportRow => ({
  source: "send", receiptId: "11111111-1111-4111-8111-111111111111", ownerId: owner, status: "confirmed", action: "send",
  asset: "USDC", wallet, recipient: "G" + "B".repeat(55), amountUnits: "10000000", maxFeeStroops: "100",
  feeChargedStroops: "90", feePayer: wallet,
  transactionHash: "a".repeat(64), innerHash: "", ledger: "123", createdAt: "2026-12-17T08:00:00.000Z",
  updatedAt: "2026-12-17T08:00:05.000Z", platformFeeUnits: "", organizerFeeUnits: "", stellarCheck: "matched", ...change,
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
    "updated_at", "platform_fee_units", "organizer_fee_units", "campaign_fee_status", "stellar_check"].map(csvCell).join(","));
  assert.doesNotMatch(own.join("\n"), new RegExp(owner));
  assert.match(own[1], /^"send","11111111-1111-4111-8111-111111111111","confirmed","testnet","production","participant",/);
  const all = receiptsCsv(rows, { environment: "preview", team, admin: true }).split("\r\n");
  // The columns of 25 Dec 2026 come after every earlier one, the admin's account included.
  assert.match(all[0], /"updated_at","account_id","platform_fee_units","organizer_fee_units","campaign_fee_status","stellar_check"$/);
  assert.match(all[2], /"team",.*"00000000-0000-4000-8000-0000000000aa","","","","matched"$/);
  assert.deepEqual([receiptLabel(row(), team), receiptLabel(row({ account: "team" }), team), receiptLabel(row({ account: "test" }), team)], ["participant", "team", "test"], "the panel's rules count like the server's list");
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
  const summary = receiptSummary([row(), row({ status: "pending" }), row({ ownerId: teammate, wallet: "G" + "C".repeat(55), source: "settlement" }), ...[1, 2].map(() => row({ ownerId: "a tester", account: "test" }))],
    { environment: "production", team });
  const { note, ...counts } = summary;
  assert.deepEqual(counts, {
    network: "testnet", environment: "production", receipts: 5, byStatus: { confirmed: 4, pending: 1 }, bySource: { send: 4, settlement: 1 },
    wallets: 2, accounts: 3, teamAccounts: 1, testAccounts: 1, campaignFees: { charged: {}, agreed: {} }, causeChecks: {},
  });
  assert.match(note, /^Wallet and account counts are technical validation, not counts of distinct people\./);
  assert.doesNotMatch(JSON.stringify(summary), /people"|humans|users":/);
  assert.match(note, /deleted with the account/, "a total that can be lower than the chain's says so");
  // The wallet Salapi made for a cause sends a withdrawal on. It is nobody's own, so it is not one more wallet.
  const causeWallet = "G" + "D".repeat(55), withdrawn = [row({ source: "cause", action: "withdraw" }), row({ source: "cause", action: "forward", wallet: causeWallet })];
  assert.equal(receiptSummary(withdrawn, { environment: "production", team }).wallets, 1);
});

test("campaign fees are added up by asset from confirmed payments only, without one Stellar contradicts", () => {
  const paid = (change: Partial<ReceiptExportRow>) => row({ source: "cause", action: "donate", platformFeeUnits: "9007199254740993", organizerFeeUnits: "5", ...change });
  const { campaignFees, causeChecks, bySource } = receiptSummary([paid({}), paid({ stellarCheck: "not_checked" }), paid({ asset: "XLM", organizerFeeUnits: "" }), paid({ action: "claim", platformFeeUnits: "", organizerFeeUnits: "" }),
    paid({ status: "pending", stellarCheck: "not_checked" }), paid({ status: "failed" }), paid({ stellarCheck: "mismatch" }), paid({ stellarCheck: "not_successful" }), row({ platformFeeUnits: "7" })],
  { environment: "production", team: new Set() });
  assert.deepEqual(campaignFees, { charged: { USDC: { platformUnits: "18014398509481986", organizerUnits: "10" }, XLM: { platformUnits: "9007199254740993", organizerUnits: "0" } }, agreed: {} });
  assert.deepEqual([causeChecks, bySource], [{ matched: 4, not_checked: 2, mismatch: 1, not_successful: 1 }, { cause: 8, send: 1 }]);
  // A cause's own text cannot run in a spreadsheet either, and a fee nobody stated stays blank.
  assert.match(receiptsCsv([paid({ recipient: "=1+1", platformFeeUnits: "", organizerFeeUnits: "" })], { environment: "production", team: new Set(), admin: false }), /"'=1\+1".*"","","","matched"\r\n$/);
  // A fee that was only agreed at the gift is never in the same figure, nor under the same name in the CSV, as one that was charged.
  const gift = paid({ feesLater: true }), csv = (item: ReceiptExportRow) => receiptsCsv([item], { environment: "production", team: new Set(), admin: false });
  assert.deepEqual(receiptSummary([gift, paid({ platformFeeUnits: "3" })], { environment: "production", team: new Set() }).campaignFees,
    { charged: { USDC: { platformUnits: "3", organizerUnits: "5" } }, agreed: { USDC: { platformUnits: "9007199254740993", organizerUnits: "5" } } });
  assert.match(csv(gift), /"9007199254740993","5","agreed","matched"\r\n$/); assert.match(csv(paid({})), /"5","charged","matched"\r\n$/);
  for (const change of [{ status: "pending" }, { status: "failed" }, { stellarCheck: "mismatch" }, { stellarCheck: "not_successful" }] as const) assert.match(csv(paid(change)), /"5","","[a-z_]+"\r\n$/, "nothing is called charged that did not go through");
});

type Route = { GET(request: Request): Promise<Response> };
const admin = (route: string, status: string, calls: unknown[]) => appRequire({ stubs: {
  "@/lib/server/adminAccess": { async readAdminAccess() { return { status, userId: teammate }; } }, "@/lib/server/receiptExport": serverExport(calls),
} })<Route>(route);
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
      const response = await admin(route, status, calls).GET(new Request(`https://admin.salapi.app${route}`, { headers: { host: "admin.salapi.app" } }));
      assert.equal(response.status, code); assert.equal(calls.length, 0, "no receipts are read before access is decided");
    }
    // The app host never serves them, whoever asks.
    const appCalls: unknown[] = [];
    assert.equal((await admin(route, "admin", appCalls).GET(new Request("https://salapi.app/x", { headers: { host: "salapi.app" } }))).status, 404);
    assert.equal(appCalls.length, 0);
    const calls: unknown[] = [];
    const response = await admin(route, "admin", calls).GET(new Request("https://admin.salapi.app/x", { headers: { host: "admin.salapi.app" } }));
    assert.equal(response.status, 200); assert.deepEqual(calls, ["all"]);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    if (kind === "csv") { assert.match(response.headers.get("content-type") ?? "", /^text\/csv/); assert.match(await response.text(), /"account_id"/); }
    else assert.equal((await response.json() as { summary: { accounts: number } }).summary.accounts, 1);
  }
});

test("the owner's export reads only the signed-in account's own wallet, and refuses anyone signed out", async () => {
  const route = "../app/api/receipts/export/route.ts";
  const signedOut: unknown[] = [];
  const guest = appRequire({ stubs: { "@/lib/server/receiptExport": serverExport(signedOut),
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { throw Error("Sign in"); } } } })<Route>(route);
  assert.equal((await guest.GET(new Request("https://salapi.app/api/receipts/export"))).status, 401);
  assert.equal(signedOut.length, 0);
  const calls: unknown[] = [];
  const own = appRequire({ stubs: { "@/lib/server/receiptExport": serverExport(calls),
    "@/lib/server/confirmationIntent": { async getConfirmationWallet() { return { ok: true, ownerId: owner, address: wallet }; } } } })<Route>(route);
  // No query can widen the scope.
  assert.equal((await own.GET(new Request("https://salapi.app/api/receipts/export?owner=all"))).status, 400);
  const response = await own.GET(new Request("https://salapi.app/api/receipts/export"));
  assert.equal(response.status, 200); assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ ownerId: owner, wallet }]);
  assert.match(response.headers.get("cache-control") ?? "", /private, no-store/);
  assert.doesNotMatch(await response.text(), /account_id/);
});

test("a report holds every receipt, newest first, though the database answers at most 1,000 rows a read", async () => {
  const saved = Array.from({ length: 1201 }, (_, index) => ({ intent_id: `send-${index}`, owner_id: owner, wallet_address: wallet, status: "confirmed", created_at: new Date(1_800_000_000_000 + index * 1000).toISOString() }));
  let sendsDown = false;
  const from = (table: string) => {
    let rows = table === "wallet_send_receipts" ? saved : [], newest = false;
    const query = { select: () => query, eq: () => query, in: () => query, not: () => query, abortSignal: () => query,
      order: (_column: string, options?: { ascending?: boolean }) => { if (options?.ascending === false) newest = true; return query; },
      limit: (most: number) => { rows = (newest ? rows.toReversed() : rows).slice(0, most); return query; },
      range: (first: number, last: number) => { rows = (newest ? rows.toReversed() : rows).slice(first, last + 1); return query; },
      then: (done: (answer: unknown) => unknown) => Promise.resolve(sendsDown && table === "wallet_send_receipts" ? { data: null, error: { message: "down" } } : { data: rows.slice(0, 1000), error: null }).then(done) };
    return query;
  };
  let accountsDown = false, person: Record<string, unknown> = {};
  const marked = (as: string) => ({ app_metadata: { salapi_segment: { as, by: teammate, at: "2026-12-25T00:00:00Z" } } });
  const { readReceiptRows } = appRequire({ stubs: { "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from }) },
    "@/lib/server/adminDirectory": { async loadAdminDirectory() {
      if (accountsDown) throw Error("down");
      return { users: [{ id: owner, created_at: "", ...person }], walletCount: null };
    } } } })<typeof import("../lib/server/receiptExport.ts")>("@/lib/server/receiptExport");
  // Every kind of account that is not a real person's, as the admin panel tells them apart.
  for (const [as, over] of [["team", marked("team")], ["test", marked("qa")], ["test", { app_metadata: { synthetic: true } }], ["test", { user_metadata: { is_load_test_user: true } }], ["test", { email: "a@b.invalid" }], [undefined, {}]] as const) {
    person = over;
    assert.equal((await readReceiptRows("all"))?.[0].account, as, JSON.stringify(over));
  }
  person = marked("team");
  for (const scope of ["all", { ownerId: owner, wallet }] as const) {
    const rows = await readReceiptRows(scope);
    assert.deepEqual([rows?.length, rows?.[0].receiptId, rows?.at(-1)?.receiptId], [1201, "send-1200", "send-0"]);
    // The panel's mark is in the admin's report only; an owner is never told.
    assert.equal(rows?.filter(item => item.account).length, scope === "all" ? 1201 : 0);
  }
  accountsDown = true;
  assert.equal(await readReceiptRows("all"), null, "a report that would call the team participants is not given");
  assert.equal((await readReceiptRows({ ownerId: owner, wallet }))?.length, 1201, "an owner's own report does not need the accounts");
  accountsDown = false;
  sendsDown = true;
  assert.equal(await readReceiptRows("all"), null, "a report that cannot be read in full is not given");
});
