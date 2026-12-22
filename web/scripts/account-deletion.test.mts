import assert from "node:assert/strict";
import test from "node:test";
import { deleteAccount, launchedCauseCount, type AccountDeletionDeps } from "../lib/server/accountDeletion.ts";

function deps(overrides: Partial<AccountDeletionDeps> = {}) {
  const calls: string[] = [];
  const base: AccountDeletionDeps = {
    launchedCauseCount: async () => 0,
    wallet: async () => ({ publicKey: "GWALLET", secret: "SSECRET" }),
    usdcUnits: async () => (calls.includes("sweep 1000000000") ? 0n : 1_000_000_000n),
    grantInFlight: async () => false,
    sweepToTreasury: async (_secret, units) => { calls.push(`sweep ${units}`); return true; },
    removeFiles: async () => { calls.push("files"); },
    deleteUser: async () => { calls.push("delete"); return true; },
  };
  return { calls, deps: { ...base, ...overrides } };
}

test("sweeps the whole USDC balance to the treasury, then removes files and the user", async () => {
  const { calls, deps: d } = deps();
  assert.deepEqual(await deleteAccount("u1", d), { ok: true });
  assert.deepEqual(calls, ["sweep 1000000000", "files", "delete"]);
});

test("an organizer is never deleted here (their published causes cascade with the account)", async () => {
  const { calls, deps: d } = deps({ launchedCauseCount: async () => 1 });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "organizer" });
  assert.deepEqual(calls, []);
});

test("a failed or unknown sweep keeps the account and its key", async () => {
  const failed = deps({ sweepToTreasury: async () => false });
  assert.deepEqual(await deleteAccount("u1", failed.deps), { ok: false, code: "sweep_failed" });
  assert.deepEqual(failed.calls, []);
  const unknown = deps({ usdcUnits: async () => { throw new Error("Horizon down"); } });
  assert.deepEqual(await deleteAccount("u1", unknown.deps), { ok: false, code: "sweep_failed" });
  assert.deepEqual(unknown.calls, []);
});

test("USDC that arrives during the sweep keeps the account, so a retry sweeps it too", async () => {
  const { calls, deps: d } = deps({ usdcUnits: async () => 1_000_000_000n });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "sweep_failed" });
  assert.deepEqual(calls, ["sweep 1000000000"]);
});

test("USDC that arrives while the files are removed keeps the account and its key", async () => {
  const late = deps({ usdcUnits: async () => (late.calls.includes("files") ? 1_000_000_000n : 0n) });
  assert.deepEqual(await deleteAccount("u1", late.deps), { ok: false, code: "unavailable" }, "the files are gone, so it never says nothing was deleted");
  assert.deepEqual(late.calls, ["files"]);
});

test("a sign-up grant still on its way, or one that cannot be read, stops before anything is removed", async () => {
  for (const grantInFlight of [async () => true, async () => { throw new Error("Database down"); }]) {
    const { calls, deps: d } = deps({ usdcUnits: async () => 0n, grantInFlight });
    assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "sweep_failed" });
    assert.deepEqual(calls, []);
  }
});

test("an empty wallet or no wallet skips the sweep", async () => {
  const empty = deps({ usdcUnits: async () => 0n });
  assert.deepEqual(await deleteAccount("u1", empty.deps), { ok: true });
  assert.deepEqual(empty.calls, ["files", "delete"]);
  const none = deps({ wallet: async () => null });
  assert.deepEqual(await deleteAccount("u1", none.deps), { ok: true });
  assert.deepEqual(none.calls, ["files", "delete"]);
});

test("an unreadable wallet key stops before anything is removed", async () => {
  const { calls, deps: d } = deps({ wallet: async () => "invalid" });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "unavailable" });
  assert.deepEqual(calls, []);
});

test("a failed Auth delete is reported, not taken for success", async () => {
  const { deps: d } = deps({ deleteUser: async () => false });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "unavailable" });
});

test("You offers Delete account beside Sign out, and the page lights the You tab", async () => {
  const { readFileSync } = await import("node:fs");
  const { activeTab } = await import("../lib/ui/app-tabs.ts");
  const settings = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8").replace(/\r/g, "");
  assert.match(settings, /\{accountRows \? <section[^\n]*\n[^\n]*setLeaving\(true\)[^\n]*\n[^\n]*router\.push\("\/delete-account"\)\}>\{c\.deleteAccount\}<\/button>\n\s*<\/section> : null\}/);
  assert.equal(activeTab("/delete-account"), "/you");
});

type Answer = { count?: number | null; data?: unknown[] | null; error?: { code: string } | null };
/** The three lookups of launchedCauseCount, answered per table. */
function admin(answers: Record<string, Answer>) {
  const asked: string[] = [];
  return { asked, client: { from(table: string) {
    asked.push(table);
    const query = { select: () => query, eq: () => query, in: () => query, limit: () => query,
      then: (resolve: (value: Answer) => void) => resolve({ count: null, data: null, error: null, ...answers[table] }) };
    return query;
  } } as unknown as Parameters<typeof launchedCauseCount>[0] };
}
const NONE = { cause_campaign_v1_drafts: { count: 0 }, cause_campaign_v2_drafts: { count: 0 } };

test("a Cause v5 cause wallet makes its owner an organizer, even when that cause never launched", async () => {
  const held = admin({ ...NONE, cause_wallets: { data: [{ draft_id: "d1" }] } });
  assert.equal(await launchedCauseCount(held.client, "u1"), 1);
  const { calls, deps: d } = deps({ launchedCauseCount: id => launchedCauseCount(held.client, id) });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "organizer" });
  assert.deepEqual(calls, [], "refused before any money moves");
  assert.equal(await launchedCauseCount(admin({ ...NONE, cause_wallets: { data: [] } }).client, "u1"), 0);
});

test("before the Cause v5 migrations run, account deletion works as it did", async () => {
  for (const code of ["PGRST205", "42P01"])
    assert.equal(await launchedCauseCount(admin({ ...NONE, cause_wallets: { error: { code } } }).client, "u1"), 0, code);
  assert.equal(await launchedCauseCount(admin({ cause_campaign_v1_drafts: { count: 1 }, cause_campaign_v2_drafts: { count: 2 },
    cause_wallets: { error: { code: "PGRST205" } } }).client, "u1"), 3);
});

test("a lookup that failed for any other reason stops the deletion instead of reading as zero", async () => {
  for (const answers of [
    { ...NONE, cause_wallets: { error: { code: "42501" } } }, { ...NONE, cause_wallets: { data: null } },
    { ...NONE, cause_campaign_v2_drafts: { count: null }, cause_wallets: { data: [] } },
  ]) await assert.rejects(launchedCauseCount(admin(answers).client, "u1"), /lookup failed/);
});
