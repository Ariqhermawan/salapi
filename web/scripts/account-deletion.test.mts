import assert from "node:assert/strict";
import test from "node:test";
import { deleteAccount, launchedCauseCount, type AccountDeletionDeps } from "../lib/server/accountDeletion.ts";
import { loadModule } from "./usdc-treasury-fixture.mts";

function deps(overrides: Partial<AccountDeletionDeps> = {}) {
  const calls: string[] = [];
  const base: AccountDeletionDeps = {
    launchedCauseCount: async () => 0,
    wallet: async () => ({ publicKey: "GWALLET", secret: "SSECRET" }),
    usdcUnits: async () => (calls.includes("sweep 1000000000") ? 0n : 1_000_000_000n),
    grantInFlight: async () => false,
    returnInFlight: async () => false,
    identityChecks: async () => [],
    eraseIdentityChecks: checks => { calls.push(`erase ${checks.map(check => check.sessionId).join(" ")}`); },
    orderInFlight: async () => false,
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

test("a part of a stopped cause still on its way to the wallet, or one that cannot be read, stops it the same way", async () => {
  for (const returnInFlight of [async (wallet: string) => wallet === "GWALLET", async () => { throw new Error("Database down"); }]) {
    const { calls, deps: d } = deps({ usdcUnits: async () => 0n, returnInFlight });
    assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "sweep_failed" });
    assert.deepEqual(calls, []);
  }
});

test("an open Add money or Withdraw order, or one that cannot be read, stops it before the sweep", async () => {
  for (const orderInFlight of [async (user: string) => user === "u1", async () => { throw new Error("Database down"); }]) {
    const { calls, deps: d } = deps({ orderInFlight });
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

test("Delete account removes unlaunched drafts with their verified files, and no one else's, also when it stops later", async () => {
  const media = "cause-campaign-v1-media", proof = "cause-campaign-v1-beneficiary-proof";
  const files = new Set([`${media}/drafts/u1/d1/a.jpg`, `${media}/public/d1/b.jpg`, `${media}/public/d1/partner-c.jpg`, `${media}/public/d2/d.mp4`,
    `${proof}/normalized/d1/e.jpg`, `${media}/public/other/f.jpg`, `${proof}/normalized/other/g.jpg`]);
  const drafts: Record<string, Array<Record<string, string>>> = { cause_campaign_v1_drafts: [{ draft_id: "d2", owner_id: "u1", status: "draft" }],
    cause_campaign_v2_drafts: [{ draft_id: "d1", owner_id: "u1", status: "media_uploaded" }, { draft_id: "other", owner_id: "u2", status: "media_uploaded" }] };
  const from = (table: string) => {
    let rows = drafts[table] ?? [], removing = false;
    const query: Record<string, unknown> = {
      select: () => query, or: () => query, limit: () => query,
      delete: () => { removing = true; return query; },
      eq: (key: string, value: string) => { rows = rows.filter(row => row[key] === value); return query; },
      in: (key: string, values: string[]) => { rows = rows.filter(row => values.includes(row[key])); return query; },
      then: (done: (value: unknown) => void) => {
        if (removing) drafts[table] = drafts[table].filter(row => !rows.includes(row));
        done({ data: rows, count: rows.length, error: null });
      },
    };
    return query;
  };
  let deleteError: Error | null = new Error("down"), marked = true;
  const calls: string[] = [];
  const storage = { from: (bucket: string) => ({
    async list(prefix: string) {
      const names = [...files].filter(file => file.startsWith(`${bucket}/${prefix}/`)).map(file => file.slice(`${bucket}/${prefix}/`.length).split("/"));
      return { data: [...new Map(names.map(([name, ...rest]) => [name, { name, id: rest.length ? null : name }])).values()] };
    },
    async remove(paths: string[]) { for (const file of paths) files.delete(`${bucket}/${file}`); return { error: null }; },
  }) };
  let answered: Array<() => Promise<void>> = [];
  const told: string[] = [];
  const { deleteMyAccount } = loadModule<{ deleteMyAccount(): Promise<unknown> }>("../app/account-delete-actions.ts", {
    "next/server": { after: (work: () => Promise<void>) => { answered.push(work); } },
    "@/lib/ops-messages": { identityEraseAlert: (left: { sessionId: string }[]) => `left at Didit: ${left.map(check => check.sessionId).join(" ")}` },
    "@/lib/server/actionErrors": { noteActionFailure: (action: string) => { told.push(action); } },
    "@/lib/server/telegram": { alertTeam: async (build: () => Promise<string>) => { told.push(await build()); } },
    "@/lib/server/diditKyc": { readDiditRecords: async (id: string) => (id === "u1" ? IDENTITY : []),
      eraseDiditRecords: async (checks: unknown[]) => { calls.push(`erase ${checks.length}`); return checks.slice(1); } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, storage, auth: { admin: { deleteUser: async () => { calls.push("delete user"); return { error: deleteError }; } } } }) },
    "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { signOut: async () => undefined } }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true }, "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/account-photo": { ACCOUNT_AVATAR_BUCKET: "avatars" }, "@/lib/usdc": { STELLAR_TESTNET_USDC: { code: "USDC", issuer: "I" } },
    "@/lib/server/userWallet": { currentUserId: async () => "u1", loadCustodialSigner: async () => ({ ok: false, reason: "no_wallet" }) },
    "@/lib/server/usdcTreasury": { accountData: async () => null, decimalUnits: () => 0n, treasuryConfig: () => null },
    "@/lib/server/rampOrders": { rampOrderUnderWay: async () => false },
    "@/lib/server/stellar": {}, "@/lib/server/usdcGrants": { rememberGrantIdentity: async (_admin: unknown, id: string) => {
      calls.push(`mark ${id}`); if (!marked) throw new Error("Grant rows unavailable");
    } }, "@/lib/server/accountDeletion": { deleteAccount, launchedCauseCount },
  });
  assert.deepEqual(await deleteMyAccount(), { ok: false, code: "unavailable" });
  assert.deepEqual(Object.values(drafts).flat().map(row => row.draft_id), ["other"], "no draft is left that could launch without its files");
  deleteError = null; marked = false; calls.length = 0;
  assert.deepEqual({ ...await deleteMyAccount() as object }, { ok: false, code: "unavailable" });
  assert.deepEqual(calls, ["mark u1"], "the account stays when its grant row could not be marked");
  marked = true; calls.length = 0;
  assert.deepEqual(await deleteMyAccount(), { ok: true });
  assert.deepEqual(calls, ["mark u1", "delete user"], "the answer never waits for Didit");
  assert.equal(answered.length, 1, "nothing was erased by the deletions that stopped");
  const said = console.error, logged: unknown[][] = [];
  console.error = (...args) => { logged.push(args); };
  try { await answered[0](); await Promise.resolve(); } finally { console.error = said; answered = []; }
  assert.deepEqual(calls.slice(2), ["erase 2"]);
  assert.deepEqual(told, ["eraseIdentityChecks", "left at Didit: s2"], "what Didit did not confirm is named to the team");
  assert.deepEqual(logged, [["[account deletion] Didit did not confirm erasing", "s2"]]);
  assert.deepEqual([...files], [`${media}/public/other/f.jpg`, `${proof}/normalized/other/g.jpg`]);
});

const IDENTITY = [{ sessionId: "s1" }, { sessionId: "s2" }] as unknown as Awaited<ReturnType<AccountDeletionDeps["identityChecks"]>>;

test("Didit is asked to erase the identity checks once the account is gone, and only then", async () => {
  const { calls, deps: d } = deps({ identityChecks: async id => (id === "u1" ? IDENTITY : []) });
  assert.deepEqual(await deleteAccount("u1", d), { ok: true });
  assert.deepEqual(calls, ["sweep 1000000000", "files", "delete", "erase s1 s2"]);
  for (const stop of [{ deleteUser: async () => false }, { sweepToTreasury: async () => false }, { launchedCauseCount: async () => 1 }]) {
    const kept = deps({ identityChecks: async () => IDENTITY, ...stop });
    assert.equal((await deleteAccount("u1", kept.deps)).ok, false);
    assert.ok(!kept.calls.some(call => call.startsWith("erase")), "an account that stays keeps its check");
  }
  // Their ids go with the account, so a list that cannot be read stops it before any money moves.
  const unread = deps({ identityChecks: async () => { throw new Error("Database down"); } });
  await assert.rejects(deleteAccount("u1", unread.deps));
  assert.deepEqual(unread.calls, []);
});

test("an unreadable wallet key stops before anything is removed", async () => {
  const { calls, deps: d } = deps({ wallet: async () => "invalid" });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "unavailable" });
  assert.deepEqual(calls, []);
});

test("a wallet its owner moved to a passkey says so, and nothing is removed: Salapi can't return its test USDC", async () => {
  const { calls, deps: d } = deps({ wallet: async () => "passkey" });
  assert.deepEqual(await deleteAccount("u1", d), { ok: false, code: "passkey" });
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
