import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const source = compile("../lib/server/sendRecipientSuggestions.ts");

function helper(options: {
  user?: Record<string, unknown> | null;
  authError?: Error | null;
  current?: Record<string, unknown> | null;
  matches?: Record<string, unknown>[];
  currentError?: Error | null;
  matchesError?: Error | null;
} = {}) {
  const queries: Array<{ table: string; calls: Array<[string, ...unknown[]]> }> = [];
  const api = {} as Record<string, (...args: unknown[]) => unknown>;
  runInNewContext(source, {
    exports: api,
    AbortSignal,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "@supabase/supabase-js") return { isAuthSessionMissingError: (error: Error) => error.message === "missing-session" };
      if (name === "@stellar/stellar-sdk") return { StrKey };
      if (name === "@/lib/admin-users") return { wibDay: (iso: string) => new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10) };
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/supabase/env") return { supabaseConfigured: () => true, supabaseAdminConfigured: () => true };
      if (name === "@/lib/supabase/server") return { createSupabaseServer: async () => ({ auth: { getUser: async () => ({
        data: { user: options.user === undefined ? { id: owner, is_anonymous: false } : options.user },
        error: options.authError ?? null,
      }) } }) };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => ({ from(table: string) {
        const query = { table, calls: [] as Array<[string, ...unknown[]]> };
        queries.push(query);
        const chain = {
          select(...args: unknown[]) { query.calls.push(["select", ...args]); return chain; },
          eq(...args: unknown[]) { query.calls.push(["eq", ...args]); return chain; },
          neq(...args: unknown[]) { query.calls.push(["neq", ...args]); return chain; },
          not(...args: unknown[]) { query.calls.push(["not", ...args]); return chain; },
          like(...args: unknown[]) { query.calls.push(["like", ...args]); return chain; },
          order(...args: unknown[]) { query.calls.push(["order", ...args]); return chain; },
          limit(...args: unknown[]) { query.calls.push(["limit", ...args]); return chain; },
          abortSignal(...args: unknown[]) { query.calls.push(["abortSignal", ...args]); return chain; },
          maybeSingle() { return Promise.resolve({ data: options.current === undefined ? { user_id: other } : options.current, error: options.currentError ?? null }); },
          then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
            return Promise.resolve({ data: options.matches ?? [], error: options.matchesError ?? null }).then(resolve, reject);
          },
        };
        return chain;
      } }) };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { api, queries };
}

test("suggestions read only authenticated users from today's WIB snapshot and cap public rows", async () => {
  assert.equal(StrKey.isValidEd25519PublicKey(wallet), true);
  const matches = [
    { user_id: owner, username: "im_self", wallet },
    ...Array.from({ length: 10 }, (_, index) => ({ user_id: `candidate-${index}`, username: `im_${String(index).padStart(2, "0")}`, wallet })),
    { user_id: other, username: "im_00", wallet },
    { user_id: "bad-wallet", username: "im_bad", wallet: "not-a-wallet" },
    { user_id: "bad-prefix", username: "imam", wallet },
  ];
  const h = helper({ matches });
  const result = await h.api.readSendRecipientSuggestions(" @IM_ ", new Date("2026-11-19T17:15:00.000Z"));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    ok: true,
    suggestions: Array.from({ length: 8 }, (_, index) => ({ username: `im_${String(index).padStart(2, "0")}`, wallet })),
  });
  assert.equal(h.queries.length, 2);
  assert.ok(h.queries.every(query => query.table === "admin_account_snapshots"));
  assert.ok(h.queries.every(query => query.calls.some(call => call[0] === "eq" && call[1] === "day" && call[2] === "2026-11-20")));
  const search = h.queries[1].calls;
  assert.deepEqual(search.find(call => call[0] === "select"), ["select", "user_id, username, wallet"]);
  assert.deepEqual(search.find(call => call[0] === "neq"), ["neq", "user_id", owner]);
  assert.deepEqual(search.find(call => call[0] === "like"), ["like", "username", "im\\_%"]);
  assert.deepEqual(search.find(call => call[0] === "limit"), ["limit", 8]);
  assert.deepEqual(Object.keys((result as { suggestions: object[] }).suggestions[0]), ["username", "wallet"]);
});

test("a missing or failed current-day snapshot is unavailable, not an empty authoritative list", async () => {
  for (const options of [{ current: null }, { currentError: Error("db") }, { matchesError: Error("db") }]) {
    const h = helper(options);
    const result = await h.api.readSendRecipientSuggestions("imam", new Date("2026-11-20T01:00:00.000Z"));
    assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: false, code: "unavailable" });
    if (options.matchesError) assert.equal(h.queries.length, 2);
    else assert.equal(h.queries.length, 1);
  }
});

test("a current-day snapshot with no prefix hits returns an available empty list", async () => {
  const result = await helper({ matches: [] }).api.readSendRecipientSuggestions("notfound");
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { ok: true, suggestions: [] });
});

test("anonymous, local and invalid requests do not read the snapshot", async () => {
  for (const prefix of ["x", "bad-name", "a".repeat(33), null]) {
    const h = helper();
    assert.deepEqual(JSON.parse(JSON.stringify(await h.api.readSendRecipientSuggestions(prefix))), { ok: false, code: "unavailable" });
    assert.equal(h.queries.length, 0);
  }
  const guest = helper({ user: null });
  assert.deepEqual(JSON.parse(JSON.stringify(await guest.api.readSendRecipientSuggestions("im"))), { ok: false, code: "unauthenticated" });
  assert.equal(guest.queries.length, 0);
  const anonymous = helper({ user: { id: owner, is_anonymous: true } });
  assert.deepEqual(JSON.parse(JSON.stringify(await anonymous.api.readSendRecipientSuggestions("im"))), { ok: false, code: "unauthenticated" });
  assert.equal(anonymous.queries.length, 0);
});

const routeSource = compile("../app/api/transfers/recipient-suggestions/route.ts");
function route(service: (prefix: unknown) => Promise<unknown>) {
  const api = {} as Record<string, (...args: unknown[]) => unknown>;
  runInNewContext(routeSource, { exports: api, URL, Response, require(name: string) {
    if (name === "@/lib/server/sendRecipientSuggestions") return { readSendRecipientSuggestions: service };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return api;
}

test("route requires exactly one prefix and uses private no-store responses", async () => {
  const prefixes: unknown[] = [];
  const api = route(async prefix => { prefixes.push(prefix); return { ok: true, suggestions: [{ username: "imam", wallet }] }; });
  const invalid = await api.GET(new Request("https://salapi.app/api/transfers/recipient-suggestions?prefix=im&prefix=ma")) as Response;
  assert.equal(invalid.status, 400);
  assert.equal(prefixes.length, 0);
  const valid = await api.GET(new Request("https://salapi.app/api/transfers/recipient-suggestions?prefix=im")) as Response;
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "private, no-store");
  assert.equal(valid.headers.get("vary"), "Cookie");
  assert.deepEqual(await valid.json(), { ok: true, suggestions: [{ username: "imam", wallet }] });
  assert.deepEqual(prefixes, ["im"]);
});

test("route maps auth and snapshot failures to unavailable private responses", async () => {
  const auth = await route(async () => ({ ok: false, code: "unauthenticated" })).GET(
    new Request("https://salapi.app/api/transfers/recipient-suggestions?prefix=im")) as Response;
  assert.equal(auth.status, 401);
  const missing = await route(async () => ({ ok: false, code: "unavailable" })).GET(
    new Request("https://salapi.app/api/transfers/recipient-suggestions?prefix=im")) as Response;
  assert.equal(missing.status, 503);
});
