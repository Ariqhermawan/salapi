import assert from "node:assert/strict";
import test from "node:test";
import { deleteAccount, type AccountDeletionDeps } from "../lib/server/accountDeletion.ts";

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
