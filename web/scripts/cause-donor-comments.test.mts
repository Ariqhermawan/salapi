// Donor comments (20261217100000_cause_donor_comments.sql): only the signed-in owner of a confirmed donation to a cause
// comments on it, once per donation, never edited; everyone reads. The server module runs in a VM against an in-memory
// table fake that honours filters, order, limit, range and the unique donation: no database, network or session.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { causeV5RouteId } from "../lib/cause-deployment.ts";
import * as comments from "../lib/cause-donor-comments.ts";
import { CAUSE_V42_COPY } from "../lib/i18n/cause-v42.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const contract = `C${"A".repeat(55)}`;
const contractV5 = `C${"E".repeat(55)}`;
const donor = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-0000000000aa";
const donorWallet = `G${"D".repeat(55)}`;
const otherWallet = `G${"O".repeat(55)}`;
const organizerWallet = `G${"Z".repeat(55)}`;
const hash = (n: number) => n.toString(16).padStart(64, "0");
const commentId = (n: number) => `00000000-0000-4000-9000-${n.toString(16).padStart(12, "0")}`;
const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const PHOTO_V = "AbCdEfGh12345678";

type Row = Record<string, unknown>;
const donate = (n: number, fields: Row = {}): Row => ({ owner_id: donor, wallet_address: donorWallet, contract_id: contract, campaign_id: "7",
  action: "donate", status: "confirmed", transaction_hash: hash(n), confirmed_at: at(100 - n),
  payload: { kind: "cause_v2_donate", contractId: contract, campaignId: "7", donor: donorWallet },
  amount_stroops: "100000000", receipt: { grossStroops: "100000000", amountUsd: "10.00" }, ...fields });
const written = (n: number, body: string, fields: Row = {}): Row => ({ comment_id: commentId(n), contract_id: contract, campaign_id: "7",
  donor_wallet: donorWallet, owner_id: donor, transaction_hash: hash(n), body, removed_at: null, hidden_at: null, hidden_by: null,
  created_at: at(60 - n), ...fields });
const display = (n: number, show = true, owner = donor): Row => ({ contract_id: contract, transaction_hash: hash(n), owner_id: owner, show_username: show });
const named = { user_id: donor, public_key: donorWallet, username: "ana_reyes" };

type Tables = { ops: Row[]; comments: Row[]; displays: Row[]; wallets: Row[] };
function server(options: { account?: Row; tables?: Partial<Tables>; fail?: string[]; creator?: string; detailFails?: boolean; preview?: boolean; phase?: string } = {}) {
  const tables: Tables = { ops: [], comments: [], displays: [], wallets: [], ...options.tables };
  const names: Record<string, keyof Tables> = { cause_campaign_v2_operations: "ops", cause_donor_comments: "comments", cause_v2_donor_display: "displays", wallets: "wallets" };
  const writes: { table: string; kind: string; value: unknown; filters?: unknown }[] = [];
  const reads: { table: string; filters: unknown[] }[] = [];
  const fail = new Set(options.fail ?? []);
  let next = 900;
  const fake = { from(table: string) {
    const key = names[table];
    assert.ok(key, `unexpected table ${table}`);
    const filters: [string, string, unknown][] = [];
    const order: [string, boolean][] = [];
    let limit: number | null = null;
    let range: number[] | null = null;
    let kind: "select" | "insert" | "update" = "select";
    let value: Row = {};
    const matches = (row: Row) => filters.every(([op, column, expected]) => op === "eq" ? row[column] === expected
      : op === "in" ? (expected as unknown[]).includes(row[column])
        : op === "is" ? (row[column] ?? null) === expected
          : op === "notnull" ? (row[column] ?? null) !== null
            : op === "gte" ? String(row[column]) >= String(expected)
              : op === "lt" ? String(row[column]) < String(expected) : false);
    const rows = () => {
      const found = tables[key].filter(matches);
      for (const [column, ascending] of [...order].reverse())
        found.sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
      const sliced = range ? found.slice(range[0], range[1] + 1) : found;
      return limit === null ? sliced : sliced.slice(0, limit);
    };
    const settle = () => {
      if (kind === "insert") {
        writes.push({ table, kind, value });
        if (fail.has(`${table}:insert`)) return { data: null, error: { code: "x" } };
        if (tables[key].some(row => row.transaction_hash === value.transaction_hash)) return { data: null, error: { code: "23505" } };
        const row = { comment_id: commentId(next++), removed_at: null, hidden_at: null, hidden_by: null, created_at: new Date(NOW).toISOString(), ...value };
        tables[key].push(row);
        return { data: { comment_id: row.comment_id }, error: null };
      }
      if (kind === "update") {
        writes.push({ table, kind, value, filters: [...filters] });
        const hit = tables[key].filter(matches)[0];
        if (hit) Object.assign(hit, value);
        return { data: hit ? { comment_id: hit.comment_id } : null, error: null };
      }
      reads.push({ table, filters: [...filters] });
      if (fail.has(table)) return { data: null, error: { code: "x" } };
      return { data: rows(), error: null };
    };
    const chain = {
      select() { return chain; }, abortSignal() { return chain; },
      order(column: string, opts: { ascending: boolean }) { order.push([column, opts.ascending]); return chain; },
      limit(count: number) { limit = count; return chain; },
      range(from: number, to: number) { range = [from, to]; return chain; },
      eq(column: string, expected: unknown) { filters.push(["eq", column, expected]); return chain; },
      in(column: string, expected: unknown[]) { filters.push(["in", column, expected]); return chain; },
      is(column: string, expected: unknown) { filters.push(["is", column, expected]); return chain; },
      not(column: string, op: string, expected: unknown) { assert.equal(op, "is"); assert.equal(expected, null); filters.push(["notnull", column, null]); return chain; },
      gte(column: string, expected: unknown) { filters.push(["gte", column, expected]); return chain; },
      lt(column: string, expected: unknown) { filters.push(["lt", column, expected]); return chain; },
      insert(payload: Row) { kind = "insert"; value = payload; return chain; },
      update(payload: Row) { kind = "update"; value = payload; return chain; },
      maybeSingle: async () => settle(),
      then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) => Promise.resolve().then(settle).then(resolve, reject),
    };
    return chain;
  } };
  const deployments = [{ key: "v2", contractId: `C${"B".repeat(55)}`, wasm: 2, asset: "XLM" }, { key: "v3", contractId: contract, wasm: 2, asset: "USDC" },
    { key: "v5", contractId: contractV5, wasm: 5, asset: "USDC" }];
  const detailCalls: unknown[] = [];
  const exports = {} as typeof import("../lib/server/causeDonorComments.ts");
  const code = ts.transpileModule(read("../lib/server/causeDonorComments.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, AbortSignal, Date, BigInt, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/cause-donor-comments") return comments;
    if (name === "@/lib/cause-trending") return { TRENDING_MIN_DONOR_GROSS: 10_000_000n };
    if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => fake };
    if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => true };
    if (name === "@/lib/server/accountWallet") return { readAccountWallet: async () => options.account ?? { ok: true, ownerId: donor, address: donorWallet } };
    if (name === "@/lib/server/causeCampaignV2") return { publicCauseV2Detail: async (id: string, opts: { deployment: { contractId: string } }) => {
      detailCalls.push(id);
      return options.detailFails ? { ok: false } : { ok: true, contractId: opts.deployment.contractId, campaign: { config: { creator: options.creator ?? organizerWallet } } };
    } };
    if (name === "@/lib/cause-deployment") return { causeV5RouteId };
    if (name === "@/lib/server/causeV5Rollout") return { causeV5Phase: () => options.phase ?? "preview" };
    if (name === "@/lib/server/causeCampaignV5") return { readCauseV5: async (id: bigint) => { detailCalls.push(`v5-${id}`);
      return options.detailFails ? null : { contractId: contractV5, campaign: { creator: options.creator ?? organizerWallet } }; } };
    if (name === "@/lib/server/causeDeployments") return {
      causeDeployment: (key: string) => deployments.find(entry => entry.key === key) ?? null,
      causeV2Route: (value: unknown) => {
        const match = typeof value === "string" ? /^(v[234])-([1-9]\d{0,19})$/.exec(value) : null;
        const deployment = match ? deployments.find(entry => entry.key === match[1]) : null;
        return match && deployment ? { key: match[1], id: match[2], routeId: value, deployment } : null;
      },
      causeDeploymentByContract: (id: unknown) => deployments.find(entry => entry.contractId === id) ?? null,
    };
    if (name === "@/lib/server/publicAccountPhoto") return { readPublicAccountPhotosByHandle: async (byHandle: Map<string, string>) =>
      new Map([...byHandle.keys()].map(handle => [handle, `/api/public/account-photo/${handle}?v=${PHOTO_V}`])) };
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return { ...exports, writes, reads, tables, detailCalls };
}

const inserts = (s: { writes: { kind: string; value: unknown }[] }) => s.writes.filter(write => write.kind === "insert");
const code = (saved: comments.CauseDonorCommentSave) => saved.ok ? "ok" : saved.code;

test("Done comments on the donation it just confirmed; another, a used or an unrecorded one is refused, the gift untouched", async () => {
  const s = server({ tables: { ops: [donate(1), donate(2), donate(3, { owner_id: other, wallet_address: otherWallet,
    payload: { kind: "cause_v2_donate", contractId: contract, campaignId: "7", donor: otherWallet } }), donate(4, { status: "pending" })] } });
  assert.deepEqual(plain(await s.readCauseDonorCommentState("v3-7", hash(1))), { ok: true, status: "open", own: [] });
  const saved = await s.saveCauseDonorComment("v3-7", "For the lamps.", hash(1));
  assert.equal(saved.ok, true);
  assert.equal((inserts(s)[0].value as Row).transaction_hash, hash(1), "the named donation, not the newest");
  assert.equal((await s.readCauseDonorCommentState("v3-7", hash(1))).ok && (await s.readCauseDonorCommentState("v3-7", hash(1)) as { status: string }).status, "used");
  assert.equal((await s.readCauseDonorCommentState("v3-7")).ok && (await s.readCauseDonorCommentState("v3-7") as { status: string }).status, "open", "donation 2 is still free");
  assert.equal(code(await s.saveCauseDonorComment("v3-7", "Again.", hash(1))), "used");
  // Another donor's gift and one not confirmed in the app's records yet: "try again", never a comment on it.
  assert.equal(code(await s.saveCauseDonorComment("v3-7", "Not mine.", hash(3))), "unavailable");
  assert.equal(code(await s.saveCauseDonorComment("v3-7", "Settling.", hash(4))), "unavailable");
  assert.deepEqual(plain(await s.readCauseDonorCommentState("v3-7", hash(4))), { ok: true, status: "open", own: [commentId(900)] });
  for (const bad of ["xyz", hash(0xabc).toUpperCase(), 7]) {
    assert.equal(code(await s.saveCauseDonorComment("v3-7", "Bad hash.", bad)), "not_donor");
    assert.deepEqual(plain(await s.readCauseDonorCommentState("v3-7", bad)), { ok: true, status: "not_donor", own: [] });
  }
  assert.equal(inserts(s).length, 1);
  assert.ok(s.writes.every(write => write.table === "cause_donor_comments"), "nothing but the comments table is written");
  // The organizer's own gift: no composer on Done.
  const own = server({ creator: donorWallet, tables: { ops: [donate(1)] } });
  assert.equal((await own.readCauseDonorCommentState("v3-7", hash(1)) as { status: string }).status, "organizer");
  assert.equal(code(await own.saveCauseDonorComment("v3-7", "Mine.", hash(1))), "organizer");
});

test("a donor comments once per confirmed donation, newest donation first; the next save is refused as used", async () => {
  const s = server({ tables: { ops: [donate(1), donate(2)] } });
  assert.deepEqual(plain(await s.readCauseDonorCommentState("v3-7")), { ok: true, status: "open", own: [], free: [hash(2), hash(1)] });
  const first = await s.saveCauseDonorComment("v3-7", "  Thank you\nteam!  ", null);
  assert.equal(first.ok, true);
  assert.deepEqual(plain(inserts(s)[0].value), { contract_id: contract, campaign_id: "7", donor_wallet: donorWallet, owner_id: donor,
    transaction_hash: hash(2), body: "Thank you team!" }, "the newest donation, the stored text normalized");
  assert.equal((await s.saveCauseDonorComment("v3-7", "Second gift, second word.", null)).ok, true);
  assert.equal((inserts(s)[1].value as Row).transaction_hash, hash(1));
  const third = await s.saveCauseDonorComment("v3-7", "One more", null);
  assert.deepEqual(plain(third), { ok: false, code: "used", error: comments.CAUSE_DONOR_COMMENT_ERRORS.used });
  assert.equal(inserts(s).length, 2);
  const state = await s.readCauseDonorCommentState("v3-7");
  assert.equal(state.ok && state.status, "used");
  assert.equal(state.ok && state.own.length, 2);
});

test("non-donors, guests and the organizer are refused, and only a confirmed donate from the account's own wallet counts", async () => {
  const refused = async (input: Parameters<typeof server>[0], code: string) => {
    const s = server(input);
    const saved = await s.saveCauseDonorComment("v3-7", "Hello", null);
    assert.equal(!saved.ok && saved.code, code, JSON.stringify(input));
    assert.equal(inserts(s).length, 0);
    return s;
  };
  await refused({}, "not_donor");
  await refused({ tables: { ops: [donate(1, { status: "pending" }), donate(2, { status: "failed" })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1, { action: "rate" })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1, { owner_id: other })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1, { wallet_address: otherWallet })] } }, "not_donor", );
  await refused({ tables: { ops: [donate(1, { payload: { kind: "cause_v2_donate", donor: otherWallet } })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1, { campaign_id: "8" })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1, { contract_id: `C${"B".repeat(55)}` })] } }, "not_donor");
  await refused({ tables: { ops: [donate(1)] }, account: { ok: false, code: "guest" } }, "guest");
  await refused({ tables: { ops: [donate(1)] }, account: { ok: false, code: "no_wallet" } }, "not_donor");
  const organizer = await refused({ tables: { ops: [donate(1)] }, creator: donorWallet }, "organizer");
  assert.deepEqual(organizer.detailCalls, ["7"]);
  await refused({ tables: { ops: [donate(1)] }, detailFails: true }, "unavailable");
  await refused({ tables: { ops: [donate(1)] }, fail: ["cause_donor_comments"] }, "unavailable");
  // A non-donor is answered without reading the chain; an unknown cause is never a donation.
  assert.deepEqual((await refused({}, "not_donor")).detailCalls, []);
  const s = server({ tables: { ops: [donate(1)] } });
  assert.equal((await s.saveCauseDonorComment("v9-7", "Hello", null)).ok, false);
  assert.deepEqual(plain(await server({ account: { ok: false, code: "guest" } }).readCauseDonorCommentState("v3-7")), { ok: true, status: "guest", own: [] });
  assert.deepEqual(plain(await server({ tables: { ops: [donate(1)] }, creator: donorWallet }).readCauseDonorCommentState("v3-7")),
    { ok: true, status: "organizer", own: [], free: [] });
});

test("a Cause v5 gift gives a comment by the same rules, and nothing is read of it while the switch is off", async () => {
  // As lib/server/causeV5Gifts.ts saves one: the payload names no donor, the row's own wallet is who signed.
  const gift = (n: number, dollars: number, fields: Row = {}) => donate(n, { contract_id: contractV5, amount_stroops: String(dollars * 10_000_000),
    payload: { kind: "cause_v5_donate", asset: "USDC", title: "Solar lamps", organizerFeeBps: 500, tipUnits: "10000000", mark: "0" },
    receipt: { grossStroops: String(dollars * 10_000_000), tipUnits: "10000000" }, ...fields });
  const s = server({ tables: { ops: [gift(1, 5), gift(2, 0.5)], displays: [{ ...display(1), contract_id: contractV5 }, { ...display(2), contract_id: contractV5 }], wallets: [named] } });
  assert.deepEqual(plain(await s.readCauseDonorCommentState("v5-7")), { ok: true, status: "open", own: [], free: [hash(1)] });
  assert.equal((await s.readCauseDonorCommentState("v5-7", hash(2)) as { status: string }).status, "small", "its tip never makes a small gift large enough");
  assert.equal((await s.saveCauseDonorComment("v5-7", "For the lamps.", hash(1))).ok, true);
  assert.equal((inserts(s)[0].value as Row).contract_id, contractV5);
  assert.equal(code(await s.saveCauseDonorComment("v5-7", "Again.", hash(1))), "used");
  const shown = await s.readCauseDonorComments("v5-7");
  assert.deepEqual(shown.ok && shown.comments.map(comment => [comment.by, comment.text]), [["@ana_reyes", "For the lamps."]]);
  for (const [refused, want] of [[{ ops: [gift(1, 5, { wallet_address: otherWallet })] }, "not_donor"], [{ ops: [gift(1, 5, { status: "submitting" })] }, "not_donor"],
    [{ ops: [gift(1, 5, { payload: { kind: "cause_v2_donate", donor: otherWallet } })] }, "not_donor"]] as const)
    assert.equal(code(await server({ tables: { ops: [...refused.ops] } }).saveCauseDonorComment("v5-7", "Hello")), want);
  assert.equal(code(await server({ creator: donorWallet, tables: { ops: [gift(1, 5)] } }).saveCauseDonorComment("v5-7", "Mine.", hash(1))), "organizer");
  assert.equal(code(await server({ detailFails: true, tables: { ops: [gift(1, 5)] } }).saveCauseDonorComment("v5-7", "Hello", hash(1))), "unavailable");
  const off = server({ phase: "off", tables: { ops: [gift(1, 5)] } });
  assert.equal(code(await off.saveCauseDonorComment("v5-7", "Hello", hash(1))), "not_donor");
  assert.deepEqual(plain(await off.readCauseDonorComments("v5-7")), { ok: true, comments: [], more: false });
  assert.equal(off.reads.length + off.detailCalls.length, 0);
});

test("a comment is sanitized like a review: links, HTML, nothing visible and too long are refused before any read", async () => {
  const s = server({ tables: { ops: [donate(1)] } });
  for (const [text, problem] of [["see www.example", "link"], ["https://evil.test", "link"], ["scam.com", "link"], ["a <b>bold</b> claim", "markup"],
    ["​⁠", "empty"], ["   ", "empty"], ["x".repeat(281), "long"], [42, "empty"]] as const) {
    const saved = await s.saveCauseDonorComment("v3-7", text, null);
    assert.deepEqual(plain(saved), { ok: false, code: "invalid", error: comments.CAUSE_DONOR_COMMENT_ERRORS[problem] }, String(text));
  }
  assert.equal(s.reads.length, 0);
  assert.equal(inserts(s).length, 0);
  assert.deepEqual(comments.causeDonorCommentCheck("x".repeat(280)), { text: "x".repeat(280) });
});

test("no rate limit: an account with many recent comments can still comment on another donation", async () => {
  const recent = (count: number, minutesAgo: (i: number) => number) => Array.from({ length: count }, (_, i) =>
    written(500 + i, "Earlier", { contract_id: `C${"B".repeat(55)}`, created_at: at(minutesAgo(i)) }));
  const busy = server({ tables: { ops: [donate(1)], comments: recent(25, i => i + 1) } });
  assert.equal((await busy.saveCauseDonorComment("v3-7", "Hi", null)).ok, true);
  assert.equal(inserts(busy).length, 1);
});

test("a donation that took a comment a moment ago (another tab) is refused as used, never stored twice", async () => {
  const s = server({ tables: { ops: [donate(1)] } });
  // Both tabs read the standing before either inserts; the unique donation refuses the second.
  const [a, b] = await Promise.all([s.saveCauseDonorComment("v3-7", "Tab one", null), s.saveCauseDonorComment("v3-7", "Tab two", null)]);
  assert.deepEqual([a.ok, b.ok].sort(), [false, true]);
  assert.equal(((a.ok ? b : a) as { code: string }).code, "used");
  assert.equal(s.tables.comments.length, 1);
  assert.equal((await server({ tables: { ops: [donate(1)] }, fail: ["cause_donor_comments:insert"] }).saveCauseDonorComment("v3-7", "x", null) as { code?: string }).code, "unavailable");
});

test("only the author removes a comment; it is never shown again and its donation takes no other", async () => {
  const s = server({ tables: { ops: [donate(1)], comments: [written(1, "Mine")] } });
  assert.deepEqual(plain(await s.removeCauseDonorComment(commentId(1), NOW)), { ok: true });
  assert.equal(s.tables.comments[0].removed_at, new Date(NOW).toISOString());
  assert.equal(s.tables.comments[0].body, "Mine", "the text is never edited");
  assert.deepEqual(plain(await s.removeCauseDonorComment(commentId(1), NOW)), { ok: false }, "already removed");
  const state = await s.readCauseDonorCommentState("v3-7");
  assert.deepEqual(plain(state), { ok: true, status: "used", own: [], free: [] });
  assert.deepEqual(plain(await s.readCauseDonorComments("v3-7")), { ok: true, comments: [], more: false });
  const notMine = server({ account: { ok: true, ownerId: other, address: otherWallet }, tables: { comments: [written(1, "Mine")] } });
  assert.deepEqual(plain(await notMine.removeCauseDonorComment(commentId(1), NOW)), { ok: false });
  assert.equal(notMine.tables.comments[0].removed_at, null);
  assert.deepEqual(plain(await s.removeCauseDonorComment("not-a-uuid", NOW)), { ok: false });
  assert.deepEqual(plain(await server({ account: { ok: false, code: "guest" }, tables: { comments: [written(1, "Mine")] } }).removeCauseDonorComment(commentId(1), NOW)), { ok: false });
});

test("the public read: newest first, hidden and removed left out, names by the donor's display choice, photos only for names", async () => {
  const s = server({ tables: {
    ops: [donate(1), donate(2), donate(3, { owner_id: other, wallet_address: otherWallet, payload: { donor: otherWallet } }), donate(9, { campaign_id: "8" })],
    comments: [
      written(1, "Named and shown"), written(2, "Hidden", { hidden_at: at(1) }),
      written(3, "Anonymous gift", { owner_id: other, donor_wallet: otherWallet }),
      written(4, "Removed", { transaction_hash: hash(2), removed_at: at(1) }),
      written(5, "No donation", { transaction_hash: hash(5) }),
      written(9, "Other cause", { campaign_id: "8" }),
    ],
    displays: [display(1), display(2), display(3, false, other)], wallets: [named],
  } });
  const result = await s.readCauseDonorComments("v3-7");
  assert.deepEqual(plain(result), { ok: true, more: false, comments: [
    { id: commentId(3), by: null, photoUrl: null, text: "Anonymous gift", createdAt: at(57), transactionHash: hash(3) },
    { id: commentId(1), by: "@ana_reyes", photoUrl: `/api/public/account-photo/ana_reyes?v=${PHOTO_V}`, text: "Named and shown", createdAt: at(59), transactionHash: hash(1) },
  ] });
  const json = JSON.stringify(result);
  // Option C puts each comment under its donation, whose hash Donor activity already shows: a hash is public, a wallet or user id never.
  for (const secret of [donorWallet, otherWallet, donor, other]) assert.equal(json.includes(secret), false, "no wallet or user id");
  // A donor with one Anonymous gift to this cause reads Anonymous on every comment there.
  const mixed = server({ tables: { ops: [donate(1), donate(2)], comments: [written(1, "Hi")], displays: [display(1), display(2, false)], wallets: [named] } });
  const row = await mixed.readCauseDonorComments("v3-7");
  assert.deepEqual(row.ok && row.comments.map(comment => [comment.by, comment.photoUrl]), [[null, null]]);
  // A failed name read leaves everyone Anonymous; a failed comment or donation read is unavailable.
  const noNames = await server({ tables: { ops: [donate(1)], comments: [written(1, "Hi")], displays: [display(1)], wallets: [named] }, fail: ["wallets"] }).readCauseDonorComments("v3-7");
  assert.equal(noNames.ok && noNames.comments[0].by, null);
  assert.deepEqual(plain(await server({ fail: ["cause_donor_comments"] }).readCauseDonorComments("v3-7")), { ok: false });
  assert.deepEqual(plain(await server({ tables: { comments: [written(1, "Hi")] }, fail: ["cause_campaign_v2_operations"] }).readCauseDonorComments("v3-7")), { ok: false });
  // A donations read that fills its cap may have missed an Anonymous gift: every commenter then reads Anonymous.
  const many = Array.from({ length: 1000 }, (_, i) => donate(i + 1));
  const capped = await server({ tables: { ops: many, comments: [written(1, "Hi")], displays: many.map((_, i) => display(i + 1)), wallets: [named] } }).readCauseDonorComments("v3-7");
  assert.deepEqual(capped.ok && capped.comments.map(comment => [comment.by, comment.photoUrl]), [[null, null]]);
  assert.deepEqual(plain(await s.readCauseDonorComments("v9-7")), { ok: true, comments: [], more: false });
  assert.deepEqual(plain(await server({ preview: true }).readCauseDonorComments("v3-7")), { ok: false });
});

test("comments page 20 at a time with a createdAt cursor", async () => {
  const ops = Array.from({ length: 25 }, (_, i) => donate(i + 1));
  const rows = Array.from({ length: 25 }, (_, i) => written(i + 1, `Comment ${i + 1}`));
  const s = server({ tables: { ops, comments: rows } });
  const first = await s.readCauseDonorComments("v3-7");
  assert.ok(first.ok);
  assert.equal(first.comments.length, comments.CAUSE_DONOR_COMMENTS_PAGE);
  assert.equal(first.more, true);
  assert.equal(first.comments[0].text, "Comment 25");
  const rest = await s.readCauseDonorComments("v3-7", first.comments.at(-1)!.createdAt);
  assert.ok(rest.ok);
  assert.deepEqual(rest.comments.map(comment => comment.text), ["Comment 5", "Comment 4", "Comment 3", "Comment 2", "Comment 1"]);
  assert.equal(rest.more, false);
});

test("admins list and hide comments; hiding only sets the flag, and the author's removed comments are not listed", async () => {
  const s = server({ tables: { comments: [written(1, "Shown"), written(2, "Gone", { removed_at: at(1) }), written(3, "Hidden", { hidden_at: at(2), hidden_by: admin })] } });
  const listed = await s.listCauseDonorCommentsForModerators({});
  assert.deepEqual(listed.ok && listed.comments.map(row => [row.text, row.routeId, row.hiddenAt !== null]), [["Hidden", "v3-7", true], ["Shown", "v3-7", false]]);
  const hidden = await s.listCauseDonorCommentsForModerators({ state: "hidden", cause: { contractId: contract, campaignId: "7" } });
  assert.deepEqual(hidden.ok && hidden.comments.map(row => row.text), ["Hidden"]);
  assert.deepEqual(plain(await s.setCauseDonorCommentHidden({ commentId: commentId(1), hidden: true, actorId: admin })), { ok: true });
  const update = s.writes.at(-1)!;
  assert.deepEqual(Object.keys(update.value as Row).sort(), ["hidden_at", "hidden_by"]);
  assert.equal(s.tables.comments[0].hidden_by, admin);
  assert.equal(s.tables.comments[0].body, "Shown");
  assert.deepEqual(plain(await s.setCauseDonorCommentHidden({ commentId: commentId(1), hidden: false, actorId: admin })), { ok: true });
  assert.deepEqual(plain(s.writes.at(-1)!.value), { hidden_at: null, hidden_by: null });
  assert.deepEqual(plain(await s.setCauseDonorCommentHidden({ commentId: "x", hidden: true, actorId: admin })), { ok: false });
  assert.deepEqual(plain(await s.setCauseDonorCommentHidden({ commentId: commentId(1), hidden: true, actorId: "x" })), { ok: false });
});

test("a streamed read is checked again on the client", () => {
  const row = { id: commentId(1), by: "@ana_reyes", photoUrl: `/api/public/account-photo/ana_reyes?v=${PHOTO_V}`, text: "ok", createdAt: "2026-12-17T00:00:00.000Z", transactionHash: hash(1) };
  assert.deepEqual(comments.parseCauseDonorCommentsRead({ ok: true, more: true, comments: [row, { ...row, id: hash(1) }, { ...row, by: "<b>x</b>" },
    { ...row, by: null }, { ...row, photoUrl: "https://evil.test/x.png" }, { ...row, photoUrl: `/api/public/account-photo/other_one?v=${PHOTO_V}` },
    { ...row, text: "" }, { ...row, text: "x".repeat(281) }, { ...row, createdAt: "nope" }, { ...row, transactionHash: "not-a-hash" }] }), { ok: true, more: true, comments: [row] });
  assert.deepEqual(comments.parseCauseDonorCommentsRead({ ok: false }), { ok: false });
  assert.deepEqual(comments.parseCauseDonorCommentsRead(null), { ok: false });
});

test("the migration is additive, service role only, and grants no edit of a comment's text", () => {
  const sql = read("../supabase/migrations/20261217100000_cause_donor_comments.sql");
  const body = sql.replace(/^--.*$/gm, "");
  assert.match(body, /create table if not exists public\.cause_donor_comments/);
  assert.doesNotMatch(body, /\b(drop table|truncate|delete from|alter table (?!public\.cause_donor_comments)|update public\.)/i, "no existing table or row is touched");
  assert.match(body, /transaction_hash text not null unique/);
  assert.match(body, /references public\.cause_campaign_v2_operations \(contract_id, transaction_hash\) on delete cascade/);
  assert.match(body, /owner_id uuid not null references auth\.users \(id\) on delete cascade/);
  assert.match(body, /char_length\(body\) between 1 and 280/);
  assert.match(body, /alter table public\.cause_donor_comments enable row level security/);
  assert.match(body, /revoke all on public\.cause_donor_comments from public, anon, authenticated, service_role;/);
  assert.match(body, /grant select, insert on public\.cause_donor_comments to service_role;/);
  assert.match(body, /grant update \(removed_at, hidden_at, hidden_by\) on public\.cause_donor_comments to service_role;/);
  assert.doesNotMatch(body, /grant [^;]* to (anon|authenticated)/);
  assert.match(body, /as restrictive\s+for all to anon, authenticated using \(false\) with check \(false\)/);
});

test("every new word is in all four languages, and the page, Done step, story popup and admin are wired", () => {
  const copy = CAUSE_V42_COPY as Record<string, readonly string[]>;
  const component = read("../components/cause/CauseDonorComments.tsx");
  const keys = [...component.matchAll(/\bt(?:\.text)?\("([^"]+)"/g)].map(match => match[1]);
  assert.ok(keys.length >= 14);
  for (const key of [...keys, ...Object.values(comments.CAUSE_DONOR_COMMENT_ERRORS)]) {
    const row = copy[key];
    assert.ok(row && row.length === 3 && row.every(text => text.trim().length > 0), key);
  }
  // Option C (Ariq, 17 Dec 2026): no Comments tab; comments sit under their donation in Activity, and Done and the
  // donor's own row open the same sheet.
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(screen, /\["Activity", "Proof", "Reviews"\] : \["Activity", "Proof"\]/);
  assert.doesNotMatch(screen, /"Comments"/);
  // C14 (Ariq, 20 Dec 2026): the phone page shows the newest three as the web popup does; See all opens Activity in place.
  assert.match(screen, /\{!web && \/\^v\[234\]-\\d\+\$\/\.test\(routeId\) && <CauseDonorComments routeId=\{routeId\} preview=\{3\}/);
  assert.match(screen, /onSeeAll=\{\(\) => \{ setTab\("Activity"\); tabsRef\.current\?\.scrollIntoView/);
  assert.equal(screen.match(/<CauseDonorComments /g)?.length, 1, "once, phone only: the web page has Activity beside the story");
  assert.match(screen, /causeId=\{causeStorageId\(routeId\)\} routeId=\{routeId\}/);
  assert.match(read("../app/cause/[id]/page.tsx"), /tab === "activity" \|\| tab === "comments" \? "Activity"/);
  assert.match(read("../components/screens/CauseV2DonationScreen.tsx"), /<CauseDonorCommentButton routeId=\{routeId\} transactionHash=\{tx\} check preview card className=\{styles\.successComment\}/);
  const feed = read("../components/cause/CauseActivityFeed.tsx");
  assert.match(feed, /<CauseRowComment routeId=\{routeId\} transactionHash=\{row\.transactionHash\} comment=\{comments\.byHash\.get\(row\.transactionHash\)\}/);
  assert.match(component, /return free \? <CauseDonorCommentButton className=\{styles\.row\} routeId=\{routeId\} transactionHash=\{transactionHash\}/, "a row opens the same sheet");
  assert.doesNotMatch(component, /Only donors to this cause can comment\."\)|data-quick-donate/, "no who-can-comment line on the cause page");
  assert.match(read("../components/web/WebQuickStory.tsx"), /<CauseDonorComments key=\{cause\.id\} routeId=\{cause\.id\} preview=\{3\} \/>/);
  const route = read("../app/admin/route.ts");
  assert.match(route, /if \(params\.get\("section"\) === "cause-comments"\) \{/);
  assert.match(route, /section !== "cause-comments"\)/);
  assert.match(read("../lib/admin-view.ts"), /<a href="\/\?section=cause-comments">Cause comments<\/a>/);
  assert.match(read("../lib/admin-cause-comments-view.ts"), /<form method="post" action="\$\{adminCauseCommentsUrl\(filter\)\}">/);
});

test("only a donation of at least 1 USDC gives a comment (Ariq, 17 Dec 2026), checked by the server on every path", async () => {
  const usdc = (n: number, gross: string, fields: Row = {}) => donate(n, { amount_stroops: gross, receipt: { grossStroops: gross, amountUsd: "1.00" }, ...fields });
  // Exactly 1 USDC (10,000,000 stroops) counts; 0.9999999 USDC does not.
  const exact = server({ tables: { ops: [usdc(1, "10000000")] } });
  assert.equal(((await exact.readCauseDonorCommentState("v3-7", hash(1))) as { status: string }).status, "open");
  assert.equal(code(await exact.saveCauseDonorComment("v3-7", "Exactly one.", hash(1))), "ok");
  const short = server({ tables: { ops: [usdc(1, "9999999")] } });
  assert.equal(((await short.readCauseDonorCommentState("v3-7", hash(1))) as { status: string }).status, "small", "Done shows no composer");
  assert.equal(((await short.readCauseDonorCommentState("v3-7")) as { status: string }).status, "small", "no Add a comment");
  // The action called directly, with or without the donation, is refused and writes nothing.
  assert.equal(code(await short.saveCauseDonorComment("v3-7", "Almost.", hash(1))), "small");
  assert.equal(code(await short.saveCauseDonorComment("v3-7", "Almost.", null)), "small");
  assert.equal(inserts(short).length, 0);
  // 0.99 USDC newest, 1 USDC older: the cause page takes the older one, and Done on the small one is refused.
  const mixed = server({ tables: { ops: [usdc(1, "9900000"), usdc(2, "10000000")] } });
  assert.equal(((await mixed.readCauseDonorCommentState("v3-7")) as { status: string }).status, "open");
  assert.equal(code(await mixed.saveCauseDonorComment("v3-7", "Small one.", hash(1))), "small");
  assert.equal(code(await mixed.saveCauseDonorComment("v3-7", "From the page.", null)), "ok");
  assert.equal((inserts(mixed)[0].value as Row).transaction_hash, hash(2));
  // Without a receipt the stored amount stands in; with neither, it does not count.
  assert.equal(((await server({ tables: { ops: [donate(1, { receipt: null, amount_stroops: "10000000" })] } })
    .readCauseDonorCommentState("v3-7")) as { status: string }).status, "open");
  assert.equal(((await server({ tables: { ops: [donate(1, { receipt: null, amount_stroops: null })] } })
    .readCauseDonorCommentState("v3-7")) as { status: string }).status, "small");
});

test("an archived XLM (v2) gift counts by the USD it was worth: from $1.00, and one stored without that value still counts", async () => {
  const v2 = `C${"B".repeat(55)}`;
  const xlm = (n: number, receipt: Row | null) => donate(n, { contract_id: v2, amount_stroops: "50000000", receipt });
  const state = async (receipt: Row | null) => ((await server({ tables: { ops: [xlm(1, receipt)] } })
    .readCauseDonorCommentState("v2-7")) as { status: string }).status;
  assert.equal(await state({ grossStroops: "50000000", amountUsd: "1.00" }), "open");
  assert.equal(await state({ grossStroops: "50000000", amountUsd: "1" }), "open");
  assert.equal(await state({ grossStroops: "50000000", amountUsd: "0.99" }), "small");
  assert.equal(await state({ grossStroops: "50000000", amountUsd: "0.9" }), "small");
  assert.equal(await state({ grossStroops: "50000000" }), "open");
  assert.equal(await state(null), "open");
});
