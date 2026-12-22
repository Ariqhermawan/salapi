// The team sees why a money action failed, never whose it was or how much: lib/action-errors.ts and lib/server/actionErrors.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as actionErrors from "../lib/action-errors.ts";
import { parseClientError } from "../lib/client-errors.ts";
import * as opsMessages from "../lib/ops-messages.ts";

const { actionErrorRow } = actionErrors;
const G = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", C = "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75";

test("a failure keeps its reason and drops every wallet, amount, hash, name and address", () => {
  const row = actionErrorRow("donate.confirm", new Error(`HostError: Error(Contract, #13) for ${G} at ${C}, ${"a1".repeat(32)}, $50.25 or 502500000 by @biancacruz "Tarps for 60" a@b.co https://x.y/z GBNL…7SAT\n\nEvent log: ${G} 777`), "dpl_1")!;
  assert.deepEqual(row.context, { action: "donate.confirm", source: "server" }); assert.equal(row.app_build, "dpl_1");
  assert.match(row.message, /^\[server\] donate\.confirm: HostError: Error\(Contract, #13\)/);
  assert.doesNotMatch(row.message, /GBNL|CCYT|a1a1|50\.25|502500000|bianca|Tarps|a@b|x\.y|777|7SAT/);
  assert.ok(actionErrorRow("x", new Error(`${"word ".repeat(400)}`), "b")!.message.length < 340);
  assert.equal(actionErrorRow("x", undefined, "b")!.message, "[server] x: no reason given");
});

test("a person's own input, session, balance or stale review is not a failure to note", () => {
  for (const text of ["Sign in to prepare your personal Testnet wallet.", "Enter a donation of at least $1.", "Cause funding changed. Review the donation again.",
    "This confirmation expired or was already used. Review the action again.", "This wallet has already rated the current payout.", "Donation transaction is still syncing.",
    "This cause is archived (Testnet XLM). New gifts go to current causes.", "Only this cause's organizer can manage its payout.", "You can't rate your own cause.",
    "You've reached today's limit of transactions with the network fee paid by Salapi. Nothing was sent. Try again tomorrow.", "Wallet balance read failed: guest", "tx_insufficient_balance", "op_underfunded",
    "This confirmation is invalid. Review the transaction again.", "This cause setting is unavailable.", "There is no cause with this number.",
    "Three donor ratings are required before claim.", "A payout opens 24 hours after the third rating.", "Refunds are open for this stage.",
    "You've already reviewed many transactions this hour. Nothing was sent. Try again later."])
    assert.equal(actionErrorRow("x", new Error(text), "b"), null, text);
  for (const text of ["Cause v2 payout attestation is not configured.", "The confirmation service is unavailable. No transaction was submitted.", "fetch failed",
    // The Tip outage of 15 and 16 December 2026: a contract's own storage had expired.
    "HostError: Error(Storage, ExceededLimit) contract entry is archived and has expired", "Error(Contract, #5)", "Wallet balance read failed: unavailable"])
    assert.ok(actionErrorRow("x", new Error(text), "b"), text);
  assert.equal(actionErrorRow("x", { code: -32603, message: "internal RPC error" }, "b")!.message, "[server] x: internal RPC error");
});

test("a page cannot send a row that looks like the server's own", () => {
  assert.equal(parseClientError({ message: "  [server] donate.confirm: x", context: { action: "call 0812" } }), null);
  assert.ok(parseClientError({ message: "TypeError: x is not a function" }));
});

function server(options: { env?: string; recent?: number; before?: string[] } = {}) {
  const rows: unknown[] = [], sent: string[] = [], jobs: (() => Promise<void>)[] = [];
  const recent = [...options.before ?? [], ...Array<string>(options.recent ?? 0).fill("donate.confirm")].map(action => ({ context: { action } }));
  const query = { like: () => query, gte: () => query, limit: async (n: number) => ({ data: recent.slice(0, n) }) };
  const modules: Record<string, unknown> = {
    "server-only": {}, "next/server": { after: (job: () => Promise<void>) => { jobs.push(job); } }, "@/lib/action-errors": actionErrors, "@/lib/ops-messages": opsMessages,
    "@/lib/app-version": { appBuild: () => "dpl_1" }, "@/lib/server/telegram": { sendTelegram: async (html: string) => { sent.push(html); } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => { assert.equal(table, "app_error_logs"); return { select: () => query, insert: async (row: unknown) => { rows.push(row); recent.push({ context: { action: "donate.confirm" } }); } }; } }) },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
  };
  const exports = {} as { noteActionFailure(action: string, error: unknown): void };
  const code = ts.transpileModule(readFileSync(new URL("../lib/server/actionErrors.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, Date, process: { env: { VERCEL_ENV: options.env ?? "production" } }, require: (name: string) => { if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; } });
  return { rows, sent, jobs, note: async (error: unknown) => { exports.noteActionFailure("donate.confirm", error); for (const job of jobs.splice(0)) await job(); } };
}

test("a failure is saved after the response, in Production only, and never throws", async () => {
  const preview = server({ env: "preview" }); await preview.note(new Error("fetch failed")); assert.equal(preview.rows.length, 0);
  const live = server(); await live.note(new Error("Enter $1 or more.")); assert.equal(live.rows.length, 0);
  await live.note(new Error("fetch failed")); assert.equal(live.rows.length, 1); assert.deepEqual(live.sent, []);
});

test("the fifth failure within ten minutes tells the team once, with counts and no reason", async () => {
  const h = server({ recent: 3 }); await h.note(new Error("fetch failed for @bianca")); assert.equal(h.sent.length, 0);
  await h.note(new Error("fetch failed")); await h.note(new Error("fetch failed"));
  assert.equal(h.sent.length, 1); assert.match(h.sent[0], /5 kegagalan dalam 10 menit/); assert.match(h.sent[0], /donate\.confirm: 5/); assert.doesNotMatch(h.sent[0], /fetch|bianca/);
});

test("15 rows of one action are kept in ten minutes, and a noisy action never hides another", async () => {
  // Every other action at its own cap, read first.
  const before = Array.from({ length: 20 }, (_, n) => Array<string>(15).fill(`action${n}.confirm`)).flat();
  for (const [recent, kept] of [[0, 1], [14, 1], [15, 0]]) {
    const h = server({ recent, before }); await h.note(new Error("fetch failed"));
    assert.equal(h.rows.length, kept, `${recent} already on record`);
  }
});
