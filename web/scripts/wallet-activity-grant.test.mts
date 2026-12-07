import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";
import { USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET, type WalletActivityItem } from "../lib/wallet-activity.ts";

const ownerId = "123e4567-e89b-42d3-a456-426614174000";
const wallet = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const treasury = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 10));
const stranger = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 11));
const grantHash = "b".repeat(64);
const item = (overrides: Partial<WalletActivityItem> = {}): WalletActivityItem => ({
  id: "100:payment", hash: grantHash, createdAt: "2026-12-07T08:00:00Z", direction: "received", amountStroops: "1000000000",
  counterparty: treasury, kind: "payment", asset: USDC_ACTIVITY_ASSET, fee: { status: "unavailable" }, ...overrides,
});
const compiled = ts.transpileModule(readFileSync(new URL("../lib/server/walletActivityGrant.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

type Api = {
  readSalapiGrantTransactions(ownerId: string, wallet: string, items: WalletActivityItem[]): Promise<Map<string, string>>;
  markSalapiGrants(items: WalletActivityItem[], grants: Map<string, string>): WalletActivityItem[];
};
function load(options: { rows?: unknown; error?: unknown; throws?: unknown } = {}) {
  const calls = { tables: [] as string[], columns: [] as string[], filters: [] as unknown[][] };
  const query = {
    select(columns: string) { calls.columns.push(columns); return query; },
    eq(column: string, value: unknown) { calls.filters.push(["eq", column, value]); return query; },
    in(column: string, values: unknown) {
      calls.filters.push(["in", column, values]);
      if ("throws" in options) return Promise.reject(options.throws);
      return Promise.resolve({ data: "rows" in options ? options.rows : [], error: options.error ?? null });
    },
  };
  const exports = {} as Api;
  runInNewContext(compiled, { exports, Map, Promise, RegExp, Array,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => ({ from(table: string) { calls.tables.push(table); return query; } }) };
      throw Error(`Unexpected grant dependency: ${name}`);
    } });
  return { api: exports, calls };
}

test("the grant read is this verified owner's own submitted or paid usdc_grants rows for this wallet, and only when a row could be one", async () => {
  const fixture = load({ rows: [{ transaction_hash: grantHash, treasury_public_key: treasury }, { transaction_hash: "not-a-hash", treasury_public_key: treasury },
    { transaction_hash: "c".repeat(64), treasury_public_key: "S-secret-like" }, null] });
  const grants = await fixture.api.readSalapiGrantTransactions(ownerId, wallet, [item()]);
  assert.deepEqual([...grants], [[grantHash, treasury]]);
  assert.deepEqual(fixture.calls.tables, ["usdc_grants"]);
  assert.deepEqual(fixture.calls.columns, ["transaction_hash,treasury_public_key"]);
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.calls.filters)), [["eq", "user_id", ownerId], ["eq", "wallet_public_key", wallet], ["in", "status", ["submitted", "paid"]]]);

  // No candidate (sent, XLM, a contract purpose, a tip, an account creation), or no verified owner or wallet: no read.
  for (const [owner, address, items] of [
    [ownerId, wallet, [item({ direction: "sent" }), item({ asset: XLM_ACTIVITY_ASSET }), item({ kind: "account-created", asset: XLM_ACTIVITY_ASSET }),
      item({ tip: { anonymous: false } }), item({ context: { type: "wallet-withdrawal", referenceId: null, title: null } })]],
    ["not-an-owner", wallet, [item()]], [ownerId, "not-a-wallet", [item()]],
  ] as const) {
    const skipped = load({ rows: [{ transaction_hash: grantHash, treasury_public_key: treasury }] });
    assert.equal((await skipped.api.readSalapiGrantTransactions(owner, address, [...items])).size, 0);
    assert.deepEqual(skipped.calls.tables, []);
  }

  // An unreadable table answers no grants: the rows then read as before, never as an error.
  for (const options of [{ error: { message: "permission denied" } }, { rows: null }, { throws: Error("offline") }])
    assert.equal((await load(options).api.readSalapiGrantTransactions(ownerId, wallet, [item()])).size, 0);
});

test("only the grant's own transaction from its own treasury is marked; a later payment from the treasury is not", () => {
  const { api } = load();
  const grants = new Map([[grantHash, treasury]]);
  const grant = item();
  const upperHash = item({ id: "101:payment", hash: grantHash.toUpperCase() });
  const later = item({ id: "102:payment", hash: "c".repeat(64) });
  const spoofed = item({ id: "103:payment", counterparty: stranger });
  const sent = item({ id: "104:payment", direction: "sent" });
  const marked = api.markSalapiGrants([grant, upperHash, later, spoofed, sent], grants);
  assert.deepEqual(marked.map(row => row.grant), [true, true, undefined, undefined, undefined]);
  assert.ok(!("grant" in marked[2]) && !("grant" in marked[3]));
  const none = [grant];
  assert.equal(api.markSalapiGrants(none, new Map()), none);
});
