// Cause v2 written reviews (20261204170100_cause_v2_reviews.sql): one optional plain-text comment on a donor's own
// confirmed on-chain rating. Only a written comment is a public row; its name follows the donor's display choice for
// that cause. The server module runs against an in-memory table fake that honours filters, order, limit and
// range: no database, network or session is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import * as stellar from "@stellar/stellar-sdk";
import * as reviews from "../lib/cause-v2-reviews.ts";
import { CAUSE_V42_COPY } from "../lib/i18n/cause-v42.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const ch = (...codes: number[]) => String.fromCodePoint(...codes);
const contract = `C${"A".repeat(55)}`;
const rater = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-0000000000aa";
const raterWallet = `G${"R".repeat(55)}`;
const otherWallet = `G${"O".repeat(55)}`;
const hash = (n: number) => n.toString(16).padStart(64, "0");
const reviewId = (n: number) => `00000000-0000-4000-9000-${n.toString(16).padStart(12, "0")}`;
const NOW = Date.parse("2026-12-04T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();

type Row = Record<string, unknown>;
const opId = (n: number) => `00000000-0000-4000-a000-${n.toString(16).padStart(12, "0")}`;
const rate = (n: number, fields: Row = {}): Row => ({ operation_id: opId(n), owner_id: rater, wallet_address: raterWallet, contract_id: contract, campaign_id: "7",
  action: "rate", status: "confirmed", transaction_hash: hash(n), confirmed_at: at(n),
  payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: raterWallet, stars: 5 }, ...fields });
const donate = (n: number, fields: Row = {}): Row => ({ owner_id: rater, wallet_address: raterWallet, contract_id: contract, campaign_id: "7",
  action: "donate", status: "confirmed", transaction_hash: hash(1000 + n), confirmed_at: at(100 + n), ...fields });
const display = (n: number, show = true, owner = rater): Row => ({ contract_id: contract, transaction_hash: hash(1000 + n), owner_id: owner, show_username: show });
const comment = (n: number, body: string, fields: Row = {}): Row => ({ review_id: reviewId(n), contract_id: contract, transaction_hash: hash(n),
  owner_id: rater, rater_wallet: raterWallet, campaign_id: "7", stage_index: 0, body, hidden_at: null, created_at: at(n), ...fields });
const named = { user_id: rater, public_key: raterWallet, username: "ana_reyes" };

test("a comment is one line of visible plain text: invisible characters removed (emoji joiners kept), blank refused", () => {
  assert.equal(reviews.causeV2ReviewText("  Receipts\n\nmatch\tthe   promise. "), "Receipts match the promise.");
  const sneaky = ["Clear", ch(0x200b), " proof", ch(0x0000), " ", ch(0x2028), "photos", ch(0x061c), ch(0x202e), ch(0xe0041), ch(0x3164)].join("");
  assert.equal(reviews.causeV2ReviewText(sneaky), "Clear proof photos");
  // Hangul fillers, tag characters, bidi controls and zero-width characters alone are blank, so refused.
  for (const blank of [ch(0x3164), ch(0x115f, 0x1160), ch(0xe0020, 0xe007f), ch(0x061c, 0x200e, 0x2066, 0x2069), ch(0x200b, 0x200c, 0x2060, 0xfeff), ch(0x2800), ch(0xffa0)]) {
    assert.equal(reviews.causeV2ReviewText(blank), "", blank.codePointAt(0)!.toString(16));
    assert.equal(reviews.causeV2ReviewProblem(reviews.causeV2ReviewText(blank)), "empty");
  }
  // A zero-width joiner stays inside an emoji sequence (woman health worker, family) and goes anywhere else.
  const health = ch(0x1f469, 0x200d, 0x2695, 0xfe0f);
  const family = ch(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
  assert.equal(reviews.causeV2ReviewText(`Thanks ${health} team ${family}`), `Thanks ${health} team ${family}`);
  assert.equal(reviews.causeV2ReviewText(`a${ch(0x200d)}b ${ch(0x200d)}${ch(0x1f469)}`), `ab ${ch(0x1f469)}`);
  assert.equal(reviews.causeV2ReviewText(42), "");
});

test("links are refused in every usual and disguised form, while ordinary prose with a missing space stays a comment", () => {
  for (const ok of ["Delivered, a few days late.", "Good job.Net result", "Thanks.To all donors", "done.My kids loved it", "great.to see you",
    "done.so happy", "<3 thank you", "5 > 4 stars", "Rp.50.000 for rice", "Jl.Merdeka no.12", "e.g. rice and oil", "St.Louis family",
    `Salamat po! ${ch(0x1f64f)}`, `C${ch(0x1ea3)}m ${ch(0x01a1)}n r${ch(0x1ea5)}t nhi${ch(0x1ec1)}u`, "Paid 100.000 IDR"])
    assert.equal(reviews.causeV2ReviewProblem(reviews.causeV2ReviewText(ok)), null, ok);
  for (const link of ["https://evil.test/x", "HTTP://EVIL.TEST", "see www.example", "visit scam.com now", "EXAMPLE.COM", "ig: shop.co.id",
    "promo.xyz", "contact.me", "my.link", "info at deal.info", "win.id", "brand.co", "sub.example.com", "x.com.ph", "mail me@gmail.com",
    "t.me/scam", "wa.me/628123", "s.id/abc", "bit.ly/x1", "tinyurl.com/abc", "linktr.ee/me", "promo.to/x",
    "example[.]com", "example(.)net", "example{dot}org", "example [dot] com", "example dot com", "example DOT com",
    `example${ch(0x3002)}com`, `example${ch(0xff0e)}com`, `example${ch(0xff61)}com`, "mailto:me@x", "javascript:alert(1)"])
    assert.equal(reviews.causeV2ReviewProblem(reviews.causeV2ReviewText(link)), "link", link);
  for (const [text, problem] of [["a <b>bold</b> claim", "markup"], ["<script>x</script>", "markup"], ["<!-- hi -->", "markup"],
    ["", "empty"], ["x".repeat(281), "long"]] as const)
    assert.equal(reviews.causeV2ReviewProblem(text), problem, text);
  assert.equal(reviews.causeV2ReviewProblem("x".repeat(280)), null);
});

test("only written comments are public rows; star-only and older ratings never are, and hidden ones never render", () => {
  const rows = reviews.causeV2ReviewRows({
    campaignIds: ["7"],
    ratings: [rate(1), rate(2), rate(3, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 1, donor: raterWallet, stars: 4 } }),
      rate(4, { status: "pending" }), rate(5, { campaign_id: "8", payload: { kind: "cause_v2_rate", campaignId: "8", stageIndex: 0, donor: raterWallet, stars: 5 } }),
      rate(6, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 5 } })],
    reviews: [
      comment(1, "The receipts match."),
      comment(3, "Hidden by an admin", { stage_index: 1, hidden_at: "2026-12-04T10:00:00Z" }),
      comment(4, "Rating still pending"), comment(5, "Another cause", { campaign_id: "8" }), comment(6, "Wallet mismatch"),
      comment(7, "No rating at all"), comment(8, "Not a uuid", { review_id: "x", transaction_hash: hash(2) }),
      comment(9, "Someone else's row", { transaction_hash: hash(2), owner_id: other }),
    ],
    donations: [donate(1)], displays: [display(1)], wallets: [named],
  });
  // Rating 2 has no comment: it is not a row (it stays in the totals and "N more donor ratings").
  assert.deepEqual(plain(rows), [
    { id: reviewId(1), campaignId: "7", stars: 5, stage: 1, text: "The receipts match.", createdAt: at(1), by: "@ana_reyes" },
  ]);
  assert.equal(JSON.stringify(rows).includes(hash(1)), false, "no transaction hash leaves the server");
  assert.deepEqual(reviews.causeV2ReviewRows({ campaignIds: ["7"], ratings: "nope", reviews: null }), []);
});

test("the reviewer's name follows their display choice for that cause: Anonymous if any gift to it was Anonymous", () => {
  const base = { campaignIds: ["7"], ratings: [rate(1)], reviews: [comment(1, "Clear receipts")], wallets: [named] };
  const by = (input: Partial<Parameters<typeof reviews.causeV2ReviewRows>[0]>) => reviews.causeV2ReviewRows({ ...base, ...input })[0]?.by;
  assert.equal(by({ donations: [donate(1)], displays: [display(1)] }), "@ana_reyes", "shown (the default for a donor with a username)");
  assert.equal(by({ donations: [donate(1), donate(2)], displays: [display(1), display(2)] }), "@ana_reyes");
  assert.equal(by({ donations: [donate(1), donate(2)], displays: [display(1), display(2, false)] }), null, "one Anonymous gift to this cause");
  assert.equal(by({ donations: [donate(1), donate(2)], displays: [display(1)] }), null, "a gift with no display row reads Anonymous");
  assert.equal(by({ donations: [donate(1)], displays: [display(1, false)] }), null);
  assert.equal(by({ donations: [], displays: [] }), null, "no gift the app recorded");
  assert.equal(by({ donations: [donate(1, { campaign_id: "8" })], displays: [display(1)] }), null, "a gift to another cause does not count");
  assert.equal(by({ donations: [donate(1)], displays: [display(1, true, other)] }), null, "a display row from another account does not count");
  assert.equal(by({ donations: [donate(1)], displays: [display(1)], wallets: [{ ...named, public_key: otherWallet }] }), null,
    "the cached username must belong to the wallet that rated");
  assert.equal(by({ donations: [donate(1)], displays: [display(1)], wallets: [{ ...named, username: "Bad Name" }] }), null);
});

test("an Anonymous review shows its day, never its time; the order still follows the real time", () => {
  const rows = { campaignIds: ["7"], ratings: [rate(1), rate(2, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 1, donor: raterWallet, stars: 4 } })],
    reviews: [comment(2, "Later stage", { stage_index: 1 }), comment(1, "Clear receipts")], donations: [donate(1)], wallets: [named] };
  const day = "2026-12-04T12:00:00.000Z"; // noon, so the date reads the same from the Americas to Asia
  for (const list of [reviews.causeV2ReviewRows, reviews.causeV2RatingRows]) {
    assert.deepEqual(list({ ...rows, displays: [display(1, false)] }).map(row => [row.by, row.createdAt, row.id]), [[null, day, reviewId(1)], [null, day, reviewId(2)]]);
    assert.deepEqual(list({ ...rows, displays: [display(1)] }).map(row => row.createdAt), [at(1), at(2)], "a named review keeps its time");
  }
});

test("a streamed read is checked again on the client", () => {
  const row = { id: reviewId(1), campaignId: "7", by: "@ana_reyes", stars: 5, text: "ok", stage: 1, createdAt: "2026-12-04T00:00:00.000Z" };
  assert.deepEqual(reviews.parseCauseV2ReviewsRead({ ok: true, reviews: [row, { ...row, id: hash(1) }, { ...row, by: "<b>x</b>" }, { ...row, stars: 6 },
    { ...row, text: "" }, { ...row, text: "x".repeat(281) }] }), { ok: true, reviews: [row] });
  assert.deepEqual(reviews.parseCauseV2ReviewsRead({ ok: false }), { ok: false });
  assert.deepEqual(reviews.parseCauseV2ReviewsRead(null), { ok: false });
  for (const code of ["not_rater", "expired", "exists", "guest"]) assert.equal(reviews.causeV2ReviewFinal(code), true, code);
  for (const code of ["pending", "unavailable", "invalid"]) assert.equal(reviews.causeV2ReviewFinal(code), false, code);
});

type Tables = { ops: Row[]; reviews: Row[]; displays: Row[]; wallets: Row[] };
function server(options: { account?: Row; tables?: Partial<Tables>; fail?: string[]; insertError?: Row; pinned?: Row[]; preview?: boolean; photoFails?: boolean } = {}) {
  const tables: Tables = { ops: [], reviews: [], displays: [], wallets: [], ...options.tables };
  const names: Record<string, keyof Tables> = { cause_campaign_v2_operations: "ops", cause_v2_reviews: "reviews", cause_v2_donor_display: "displays", wallets: "wallets" };
  const writes: { table: string; kind: string; value: unknown; filters?: unknown }[] = [];
  const reads: { table: string; filters: unknown[]; order: unknown[]; limit: number | null; range: number[] | null }[] = [];
  const fail = new Set(options.fail ?? []);
  const fake = { from(table: string) {
    const key = names[table];
    assert.ok(key, `unexpected table ${table}`);
    const filters: [string, string, unknown][] = [];
    const order: [string, boolean][] = [];
    let limit: number | null = null;
    let range: number[] | null = null;
    let kind: "select" | "insert" | "update" = "select";
    let value: unknown;
    const matches = (row: Row) => filters.every(([op, column, expected]) => op === "eq" ? row[column] === expected
      : op === "in" ? (expected as unknown[]).includes(row[column])
        : op === "is" ? (row[column] ?? null) === expected
          : op === "notnull" ? (row[column] ?? null) !== null
            : op === "gte" ? String(row[column]) >= String(expected) : false);
    const rows = () => {
      const found = tables[key].filter(matches);
      for (const [column, ascending] of [...order].reverse())
        found.sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1));
      const sliced = range ? found.slice(range[0], range[1] + 1) : found;
      return limit === null ? sliced : sliced.slice(0, limit);
    };
    const settle = () => {
      if (kind === "insert") { writes.push({ table, kind, value }); return { error: options.insertError ?? null }; }
      if (kind === "update") {
        writes.push({ table, kind, value, filters: [...filters] });
        const hit = tables[key].filter(matches)[0];
        return { data: hit ? { review_id: hit.review_id } : null, error: null };
      }
      reads.push({ table, filters: [...filters], order: [...order], limit, range });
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
      insert(payload: unknown) { kind = "insert"; value = payload; return chain; },
      update(payload: unknown) { kind = "update"; value = payload; return chain; },
      maybeSingle: async () => settle(),
      then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) => Promise.resolve().then(settle).then(resolve, reject),
    };
    return chain;
  } };
  const deployments = options.pinned ?? [{ key: "v2", contractId: contract, wasm: 2 }, { key: "v3", contractId: `C${"B".repeat(55)}`, wasm: 2 }];
  const api = appRequire({ stubs: {
    "@/lib/local-preview": { isLocalPreview: options.preview ?? false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => fake },
    "@/lib/supabase/env": { supabaseAdminConfigured: () => true },
    "@/lib/server/publicAccountPhoto": { readPublicAccountPhotos: async (wallets: string[]) => {
      if (options.photoFails) throw new Error("photo read failed");
      return { complete: true, photos: new Map(wallets.filter(wallet => wallet === raterWallet).map(wallet => [wallet, `/api/public/account-photo/${wallet}?v=1`])) };
    } },
    "@/lib/server/accountWallet": { readAccountWallet: async () => options.account ?? { ok: true, ownerId: rater, address: raterWallet } },
    "@/lib/server/causeDeployments": {
      pinnedCauseV2ContractIds: () => deployments.map(entry => entry.contractId),
      causeDeployment: (key: unknown) => deployments.find(entry => entry.key === key) ?? null,
      causeDeploymentByContract: (id: unknown) => deployments.find(entry => entry.contractId === id) ?? null,
    },
  } })<typeof import("../lib/server/causeV2Reviews.ts")>("@/lib/server/causeV2Reviews");
  return { ...api, writes, reads, tables };
}

test("only the rater adds a comment, once, after the rating is confirmed and within 24 hours; it is never edited", async () => {
  const ok = server({ tables: { ops: [rate(1)] } });
  assert.deepEqual(plain(await ok.saveCauseV2Review(hash(1), "  The receipts\nmatch.  ", NOW)), { ok: true, text: "The receipts match." });
  assert.deepEqual(plain(ok.writes), [{ table: "cause_v2_reviews", kind: "insert", value: {
    contract_id: contract, campaign_id: "7", stage_index: 0, rater_wallet: raterWallet, owner_id: rater, transaction_hash: hash(1), body: "The receipts match.",
  } }]);

  const code = async (h: ReturnType<typeof server>, text = "Good", tx = hash(1)) => (await h.saveCauseV2Review(tx, text, NOW) as { code?: string }).code;
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), "see https://x.test"), "invalid");
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), ch(0x200b, 0x3164)), "invalid", "blank after stripping");
  assert.equal(await code(server({ account: { ok: false, code: "guest" }, tables: { ops: [rate(1)] } })), "guest");
  assert.equal(await code(server({ account: { ok: true, ownerId: other, address: otherWallet }, tables: { ops: [rate(1)] } })), "not_rater");
  assert.equal(await code(server({ account: { ok: true, ownerId: rater, address: otherWallet }, tables: { ops: [rate(1)] } })), "not_rater",
    "the wallet that rated must still be the account's wallet");
  assert.equal(await code(server({ tables: { ops: [rate(1, { status: "pending", confirmed_at: null })] } })), "pending");
  assert.equal(await code(server({ tables: { ops: [rate(1, { action: "donate" })] } })), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, pinned: [{ key: "v2", contractId: `C${"Z".repeat(55)}`, wasm: 2 }] })), "not_rater",
    "only a pinned Cause v2 deployment");
  assert.equal(await code(server({ tables: { ops: [rate(1, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 5 } })] } })), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1, { confirmed_at: at(25 * 60) })] } })), "expired");
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), "Good", "nope"), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, insertError: { code: "23505" } })), "exists", "one comment per rating");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, insertError: { code: "x" } })), "unavailable");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, fail: ["cause_campaign_v2_operations"] })), "unavailable");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, preview: true })), "unavailable");
  const refused = server({ account: { ok: true, ownerId: other, address: otherWallet }, tables: { ops: [rate(1)] } });
  await refused.saveCauseV2Review(hash(1), "Good", NOW);
  assert.deepEqual(refused.writes, [], "nothing is stored for anyone but the rater");
});

test("after a reload the rater can still add a comment within 24 hours, once, and nobody else is offered one", async () => {
  const tables = { ops: [rate(30), rate(2, { campaign_id: "8", payload: { kind: "cause_v2_rate", campaignId: "8", stageIndex: 0, donor: raterWallet, stars: 4 } })] };
  const open = await server({ tables }).readCauseV2ReviewOpening(contract, "7", NOW);
  assert.deepEqual(plain(open), { ok: true, opening: { transactionHash: hash(30), stage: 1, expiresAt: new Date(Date.parse(at(30)) + 24 * 3_600_000).toISOString() } });
  assert.deepEqual(plain(await server({ tables: { ...tables, reviews: [comment(30, "Already written")] } }).readCauseV2ReviewOpening(contract, "7", NOW)),
    { ok: true, opening: null }, "already commented");
  assert.deepEqual(plain(await server({ tables: { ops: [rate(25 * 60)] } }).readCauseV2ReviewOpening(contract, "7", NOW)), { ok: true, opening: null }, "window over");
  assert.deepEqual(plain(await server({ account: { ok: true, ownerId: other, address: otherWallet }, tables }).readCauseV2ReviewOpening(contract, "7", NOW)),
    { ok: true, opening: null }, "someone else");
  assert.deepEqual(plain(await server({ account: { ok: true, ownerId: rater, address: otherWallet }, tables }).readCauseV2ReviewOpening(contract, "7", NOW)),
    { ok: true, opening: null }, "the account's wallet changed");
  assert.deepEqual(plain(await server({ account: { ok: false, code: "guest" }, tables }).readCauseV2ReviewOpening(contract, "7", NOW)), { ok: true, opening: null });
  assert.deepEqual(plain(await server({ tables }).readCauseV2ReviewOpening(`C${"Z".repeat(55)}`, "7", NOW)), { ok: true, opening: null }, "unpinned contract");
  assert.deepEqual(plain(await server({ tables, fail: ["cause_campaign_v2_operations"] }).readCauseV2ReviewOpening(contract, "7", NOW)), { ok: false });
});

test("the public read lists only comments, newest first and within its limit, fails closed, and names reviewers best effort", async () => {
  const stage2 = { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 1, donor: raterWallet, stars: 5 } };
  const tables = { ops: [rate(1), rate(2, { owner_id: other, wallet_address: otherWallet, payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 2 } }),
    rate(3, stage2), donate(1)],
    reviews: [comment(1, "Clear receipts"), comment(2, "Rude", { owner_id: other, rater_wallet: otherWallet, hidden_at: "2026-12-04T11:00:00Z" }),
      comment(3, "Slow but done", { stage_index: 1 })],
    displays: [display(1)], wallets: [named] };
  const h = server({ tables });
  const read = await h.readCauseV2Reviews(contract, ["7"]);
  assert.deepEqual(plain(read), { ok: true, reviews: [
    { id: reviewId(1), campaignId: "7", stars: 5, stage: 1, text: "Clear receipts", createdAt: at(1), by: "@ana_reyes" },
    { id: reviewId(3), campaignId: "7", stars: 5, stage: 2, text: "Slow but done", createdAt: at(3), by: "@ana_reyes" },
  ] }, "a hidden review's row never renders");
  const first = h.reads.find(item => item.table === "cause_v2_reviews")!;
  assert.deepEqual(plain(first.order), [["created_at", false]]);
  assert.equal(first.limit, reviews.CAUSE_V2_REVIEWS_LIMIT);
  assert.deepEqual(plain((await server({ tables }).readCauseV2Reviews(contract, ["7"], 1)) as { reviews: unknown[] }).reviews.length, 1, "the limit holds");
  assert.deepEqual(plain(await server({ tables, fail: ["cause_v2_reviews"] }).readCauseV2Reviews(contract, ["7"])), { ok: false });
  assert.deepEqual(plain(await server({ tables, fail: ["cause_campaign_v2_operations"] }).readCauseV2Reviews(contract, ["7"])), { ok: false });
  const nameless = await server({ tables, fail: ["cause_v2_donor_display"] }).readCauseV2Reviews(contract, ["7"]);
  assert.ok(nameless.ok && nameless.reviews.every(row => row.by === null), "a failed name read leaves reviewers Anonymous");
  assert.deepEqual(plain(await server({ tables }).readCauseV2Reviews(contract, [])), { ok: true, reviews: [] });
  // The cause page reads nothing for a cause without on-chain ratings.
  assert.deepEqual(plain(await server({ fail: ["cause_v2_reviews"] }).publicCauseV2Reviews(contract, { id: "7", stages: [{ ratingsCount: 0 }] } as never)),
    { ok: true, reviews: [] });
});

test("the organizer profile lists every confirmed rating: its comment when there is one, the rater by the comment's rule", async () => {
  const stage2 = { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 1, donor: raterWallet, stars: 5 } };
  const otherRate = { owner_id: other, wallet_address: otherWallet, payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 2 } };
  const tables = { ops: [rate(1), rate(2, otherRate), rate(3, stage2), rate(4, { status: "pending" }), donate(1)],
    reviews: [comment(1, "Clear receipts"), comment(2, "Rude", { owner_id: other, rater_wallet: otherWallet, hidden_at: "2026-12-04T11:00:00Z" })],
    displays: [display(1)], wallets: [named] };
  const h = server({ tables });
  const rows = plain(await h.readOrganizerV2Reviews(contract, ["7"], "v3"));
  // Newest rating first. Rating 2's comment was hidden, so it lists as a rating without one; rating 3 never had one.
  // The other donor made no gift the app recorded, so they stay Anonymous, with no photo.
  assert.deepEqual(rows, [
    { id: reviewId(1), causeId: "7", version: "v3", by: "@ana_reyes", stars: 5, text: "Clear receipts", stage: 1, createdAt: at(1),
      photoUrl: `/api/public/account-photo/${raterWallet}?v=1` },
    { id: opId(2), causeId: "7", version: "v3", by: "Anonymous", stars: 2, text: "", stage: 1, createdAt: "2026-12-04T12:00:00.000Z", photoUrl: null },
    { id: opId(3), causeId: "7", version: "v3", by: "@ana_reyes", stars: 5, text: "", stage: 2, createdAt: at(3),
      photoUrl: `/api/public/account-photo/${raterWallet}?v=1` },
  ]);
  assert.equal(JSON.stringify(rows).includes(hash(2)) || JSON.stringify(rows).includes(otherWallet), false, "no hash or wallet leaves the server");
  const first = h.reads.find(item => item.table === "cause_campaign_v2_operations")!;
  assert.deepEqual(plain(first.order), [["confirmed_at", false]]);
  assert.equal(first.limit, h.ORGANIZER_RATINGS_LIMIT);
  assert.deepEqual(plain(first.filters), [["eq", "contract_id", contract], ["in", "campaign_id", ["7"]], ["eq", "action", "rate"], ["eq", "status", "confirmed"]]);
  // A donor who gave to this cause Anonymously stays Anonymous, star-only or not.
  const anonymous = plain(await server({ tables: { ...tables, displays: [display(1, false)] } }).readOrganizerV2Reviews(contract, ["7"]));
  assert.ok(anonymous?.every(row => row.by === "Anonymous" && row.photoUrl === null));
  // A gift read cut at its limit names nobody: the Anonymous gift it dropped would otherwise name its donor.
  const gifts = Array.from({ length: h.RATER_DONATIONS_LIMIT }, (_, n) => donate(2 + n));
  const cut = server({ tables: { ...tables, ops: [...tables.ops, ...gifts], displays: [display(1), ...gifts.map((_, n) => display(2 + n))] } });
  const cutRows = plain(await cut.readOrganizerV2Reviews(contract, ["7"]));
  assert.ok(cutRows?.length === 3 && cutRows.every(row => row.by === "Anonymous" && row.photoUrl === null));
  assert.equal(cut.reads.find(item => item.table === "cause_campaign_v2_operations" && JSON.stringify(item.filters).includes("\"donate\""))?.limit,
    h.RATER_DONATIONS_LIMIT + 1);
  assert.equal(plain(await server({ tables: { ...tables, ops: [...tables.ops, ...gifts.slice(1)], displays: [display(1), ...gifts.map((_, n) => display(2 + n))] } })
    .readOrganizerV2Reviews(contract, ["7"]))?.[0].by, "@ana_reyes", "at the limit, the read is whole and names as before");
  assert.equal(plain(await server({ tables, photoFails: true }).readOrganizerV2Reviews(contract, ["7"]))?.[0].photoUrl, null, "photos are best effort");
  assert.equal(await server({ tables, fail: ["cause_v2_reviews"] }).readOrganizerV2Reviews(contract, ["7"]), null);
  assert.equal(await server({ tables, fail: ["cause_campaign_v2_operations"] }).readOrganizerV2Reviews(contract, ["7"]), null);
  assert.equal(await server({ tables, preview: true }).readOrganizerV2Reviews(contract, ["7"]), null);
  assert.deepEqual(plain(await server({ tables }).readOrganizerV2Reviews(contract, [])), []);
  assert.equal(await server({ tables }).readOrganizerV2Reviews(null, ["7"]), null);
  // A rating row without its operation id is dropped, never listed under its transaction hash.
  assert.deepEqual(reviews.causeV2RatingRows({ campaignIds: ["7"], ratings: [rate(5, { operation_id: hash(5) })], reviews: [] }), []);
});

test("the organizer or the payee of a cause cannot rate it, even with a gift of their own; its donors can", async () => {
  const key = (n: number) => stellar.Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();
  const [creator, payee, donor] = [key(51), key(52), key(53)];
  const campaign = { id: "5", config: { creator, beneficiary: payee }, state: "InReview", currentStage: 0, stages: [{ amount: "1", reviewDeadline: "4102444800", proofHash: "a".repeat(64) }] };
  const prepareAs = async (address: string) => {
    const methods: string[] = [];
    const api = appRequire({ globals: { process: { env: {} } }, stubs: {
      "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => ({ ownerId: rater, address }), createConfirmationIntent: async () => ({ id: reviewId(1), feeStroops: "100", expiresAt: at(0) }) },
      "@/lib/server/causeDeployments": { causeActionDeployment: () => ({ id: "5", routeId: "v3-5", key: "v3", deployment: { key: "v3", contractId: contract, version: 3 } }) },
      "@/lib/server/causeCampaignV2": { readCauseV2Campaign: async () => ({ contractId: contract, campaign, now: 2n }) },
      "@/lib/server/stellar": { sc: { u64: String, u32: String, addr: String }, readContract: async (_id: string, method: string) => method === "contribution" ? { refunded: false, stages: [31_000_000n] } : null,
        prepareContractCallAs: async (_source: string, _id: string, method: string) => { methods.push(method); return { transactionXdr: "AAAA", feeStroops: "100" }; } },
    } })<{ causeV2PrepareRating(routeId: string, stars: number): Promise<{ ok: boolean; error?: string }>; causeV2ReadRatingStatus(routeId: string): Promise<{ ok: boolean }> }>("@/app/cause-v2-actions");
    return { rating: await api.causeV2PrepareRating("v3-5", 5), status: await api.causeV2ReadRatingStatus("v3-5"), methods };
  };
  for (const own of [creator, payee]) {
    const refused = await prepareAs(own);
    assert.equal(refused.rating.ok, false); assert.match(refused.rating.error!, /can't rate your own cause/);
    assert.equal(refused.status.ok, false, "the screen offers no rating either"); assert.deepEqual(refused.methods, []);
  }
  const allowed = await prepareAs(donor);
  assert.equal(allowed.rating.ok, true, allowed.rating.error); assert.equal(allowed.status.ok, true); assert.deepEqual(allowed.methods, ["rate"]);
});

test("moderators page through reviews, filter by cause and state, link by route prefix, and hide by the flag only", async () => {
  const many = Array.from({ length: 60 }, (_, n) => comment(100 + n, `Review ${n}`, { created_at: at(n), hidden_at: n % 10 === 0 ? at(0) : null }));
  const h = server({ tables: { reviews: [...many, comment(200, "Elsewhere", { campaign_id: "9", created_at: at(0) }),
    comment(201, "v3 cause", { contract_id: `C${"B".repeat(55)}`, campaign_id: "4", created_at: at(0) })] } });
  const page1 = await h.listCauseV2ReviewsForModerators({});
  assert.ok(page1.ok);
  assert.equal(page1.reviews.length, 50);
  assert.equal(page1.more, true);
  const page2 = await h.listCauseV2ReviewsForModerators({ offset: 50 });
  assert.ok(page2.ok && page2.more === false && page2.reviews.length === 12);
  assert.equal(new Set([...page1.reviews, ...page2.reviews].map(row => row.id)).size, 62, "no review is skipped or repeated");
  const v3 = page1.reviews.find(row => row.text === "v3 cause");
  assert.equal(v3?.routeId, "v3-4", "the link uses the deployment's route prefix");
  assert.equal(page1.reviews.find(row => row.text === "Elsewhere")?.routeId, "v2-9");

  const cause = h.adminReviewCause("v2-9");
  assert.deepEqual(plain(cause), { contractId: contract, campaignId: "9", routeId: "v2-9" });
  assert.deepEqual(plain(h.adminReviewCause("9")), { contractId: contract, campaignId: "9", routeId: "v2-9" });
  assert.equal(h.adminReviewCause("v9-1"), null);
  assert.equal(h.adminReviewCause("v2-0"), null);
  assert.equal(h.adminReviewCause("drop table"), null);
  const one = await h.listCauseV2ReviewsForModerators({ cause });
  assert.deepEqual(one.ok && one.reviews.map(row => row.text), ["Elsewhere"]);
  const hidden = await h.listCauseV2ReviewsForModerators({ state: "hidden" });
  assert.ok(hidden.ok && hidden.reviews.length === 6 && hidden.reviews.every(row => row.hiddenAt !== null));
  const shown = await h.listCauseV2ReviewsForModerators({ state: "shown" });
  assert.ok(shown.ok && shown.reviews.every(row => row.hiddenAt === null));

  const id = reviewId(100);
  assert.deepEqual(plain(await h.setCauseV2ReviewHidden({ reviewId: id, hidden: true, actorId: admin })), { ok: true });
  const [hide] = plain(h.writes) as { value: Row; filters: unknown }[];
  assert.deepEqual(Object.keys(hide.value).sort(), ["hidden_at", "hidden_by"]);
  assert.equal(hide.value.hidden_by, admin);
  assert.deepEqual(hide.filters, [["eq", "review_id", id]]);
  await h.setCauseV2ReviewHidden({ reviewId: id, hidden: false, actorId: admin });
  assert.deepEqual((plain(h.writes)[1] as { value: Row }).value, { hidden_at: null, hidden_by: null });
  assert.deepEqual(plain(await h.setCauseV2ReviewHidden({ reviewId: "nope", hidden: true, actorId: admin })), { ok: false });
  assert.deepEqual(plain(await server().setCauseV2ReviewHidden({ reviewId: id, hidden: true, actorId: admin })), { ok: false });

  const route = read("../app/admin/route.ts");
  assert.match(route, /if \(params\.get\("section"\) === "cause-reviews"\) \{/);
  assert.match(route, /listCauseV2ReviewsForModerators\(\{ offset: filter\.offset, cause, state: filter\.state \}\)/);
  assert.match(route, /setCauseV2ReviewHidden\(\{ reviewId: reviewIds\[0\], hidden: hidden\[0\] === "1", actorId: access\.userId \}\)/);
  const view = read("../lib/admin-cause-reviews-view.ts");
  assert.match(view, /href="\$\{viewer\.appUrl\}\/cause\/\$\{review\.routeId\}\?tab=reviews"/);
  assert.doesNotMatch(view, /\/cause\/v2-/, "no hardcoded route prefix");
  assert.match(view, /<form method="post" action="\$\{adminCauseReviewsUrl\(filter\)\}">/, "a moderator stays on their filter and page");
  assert.match(read("../lib/admin-view.ts"), /<a href="\/\?section=cause-reviews">Ulasan<\/a>/);
});

test("the rating sheet takes an optional comment, stores it only after the rating is confirmed, and stops retrying on a final answer", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  const actions = read("../app/cause-v2-review-actions.ts");
  assert.match(actions, /^"use server";/);
  assert.match(actions, /return saveCauseV2Review\(transactionHash, text\);/);
  assert.match(actions, /return readCauseV2ReviewOpening\(contractId, campaignId\);/);
  // Prototype RatingSheet: "Tell other donors more (optional)", 280 characters.
  assert.match(screen, /<textarea className=\{styles\.rtText\} aria-label=\{t\("Tell other donors more"\)\}/);
  assert.match(screen, /placeholder=\{t\("Tell other donors more \(optional\)"\)\} value=\{ratingComment\} maxLength=\{CAUSE_V2_REVIEW_MAX\}/);
  assert.match(screen, /if \(!text\) return \/\\S\/\.test\(ratingComment\) \? \{ error: t\(REVIEW_PROBLEM\.empty\) \} : \{ text \};/, "typed-but-invisible is refused");
  // Checked before anything is sent; saved with the confirmed rating's hash, in confirm and in Check status.
  assert.match(screen, /async function sendRating\(\) \{\n    if \(ratingBusy\) return;\n    const comment = checkedComment\(\);\n    if \("error" in comment\) \{ setRatingError\(comment\.error\); return; \}/);
  assert.match(screen, /await finishRating\(result\.hash\);/);
  assert.match(screen, /const hash = pendingRating\.hash; setPendingRating\(null\); await finishRating\(hash\);/);
  assert.match(screen, /if \(saved && !saved\.ok && causeV2ReviewFinal\(saved\.code\)\) \{\n        setReviewOpening\(null\);\n        return closeRated\(t\(REVIEW_FINAL/);
  // After a reload: the rater's own open rating is read from the server and offered once.
  assert.match(screen, /causeV2ReadReviewOpening\(contractId, campaign\.id\)/);
  assert.match(screen, /data-testid="cause-v2-add-comment" onClick=\{openComment\}>\{t\("Add a comment to your rating"\)\}/);
  // The rating call itself is unchanged: stars only, comment hash None.
  // The action names its cause by the full route id since PR-05 [C2] (#209).
  assert.match(read("../app/cause-v2-actions.ts"), /causeV2PrepareRating\(routeIdValue: unknown, starsValue: unknown\)/);
  // Reviews: a tab whenever the cause holds ratings, rows with @username or Anonymous, the stage totals as fallback.
  assert.match(screen, /const reviewsTab = finished \|\| campaign\.stages\.some\(stage => stage\.ratingsCount > 0\);/);
  assert.match(screen, /asked === "Reviews" && !reviewsTab \? "Activity"/);
  assert.match(screen, /<ReviewsSection reviews=\{reviews\} total=\{ratingTotals\.count\} fallback=\{stageRatingLines\}/);
  assert.match(screen, /\{review\.by \?\? t\("Anonymous"\)\}/);
  assert.match(read("../app/cause/[id]/page.tsx"), /publicCauseV2Reviews\(result\.contractId, result\.campaign\)\.catch\(\(\) => CAUSE_V2_REVIEWS_UNAVAILABLE\)/);
  assert.match(read("../components/screens/CauseV2DetailRoute.tsx"), /reviews=\{reviews\}/);
  const hint = "Your stars and comment are public with your @username and photo, unless you gave to this cause anonymously. Comments can't be edited.";
  assert.ok(screen.includes(`t("${hint}")`));
  for (const key of ["Tell other donors more", "Tell other donors more (optional)", "Save comment", "Comments can't include links.",
    "Comments can't include HTML.", "Comments can be up to 280 characters.", "Comments need visible text.", hint,
    "Your rating is on Stellar, but your comment was not saved.", "Add a comment to your rating",
    "Add a comment to the rating you sent. You can add one within 24 hours of rating.",
    "Only the donor who sent this rating can add a comment to it.", "Comments can be added within 24 hours of a rating.",
    "This rating already has a comment. Comments can't be changed.", "Sign in with the account that rated to add a comment.",
    "1 more donor rating, recorded on Stellar.", "{n} more donor ratings, recorded on Stellar."] as const)
    assert.ok(CAUSE_V42_COPY[key].length === 3 && CAUSE_V42_COPY[key].every(text => text.length > 0), key);
  assert.equal(CAUSE_V42_COPY["Tell other donors more (optional)"][1], "Ceritakan lebih banyak ke donatur lain (opsional)", "the prototype's own Indonesian");
});

test("the organizer profile lists each rating with its rater, and keeps the on-chain line for ratings it cannot list", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  // Every rating row: Cause v1, then each v2 and v3 row under its own route; v3 is never folded into the summary line.
  assert.match(screen, /\.\.\.\(v2Reviews \?\? \[\]\)\.map\(review => ratingRow\(review, review\.version \?\? "v2"\)\)/);
  assert.match(screen, /href: version === "v1" \? causeV1DetailPath\(review\.causeId, \{ tab: "reviews" \}\) : `\/cause\/\$\{route\}\?tab=reviews`/);
  assert.match(screen, /const rest = cause\.ratings\.count - \(listed\.get\(route\) \?\? 0\);/);
  assert.match(screen, /c\(rest === 1 \? "\{count\} more confirmed donor rating" : "\{count\} more confirmed donor ratings", \{ count: rest \}\)/);
  // The rater: photo and @handle (linked to their profile), or the Anonymous mark with no name or photo.
  assert.match(screen, /\{row\.by \? <AccountAvatar name=\{row\.by\.slice\(1\)\.replaceAll\("_", " "\)\} photoUrl=\{row\.photoUrl\} size=\{32\} alt="" \/>/);
  assert.match(screen, /<strong>\{row\.by \?\? c\("Anonymous"\)\}<\/strong>/);
  // The photo and the name open the rater (components/ui/PersonLink.tsx); "Anonymous" opens nobody.
  assert.match(screen, /<PersonLink handle=\{handle\} photo=\{42\} \/>/);
  assert.match(screen, /\{row\.text && <p>\{row\.text\}<\/p>\}/);
  assert.match(screen, /<time dateTime=\{row\.at \?\? undefined\}>\{date\}<\/time>/);
  // Its links open the cause's Reviews tab, never Quick donate; Rating in the figures jumps here.
  assert.match(screen, /<section className=\{styles\.reviews\} aria-label=\{c\("Reviews"\)\} data-full-story="" data-testid="organizer-reviews">/);
  assert.match(screen, /aria-label=\{`\$\{c\("Rating"\)\} · \$\{c\("Read reviews"\)\}`\} onClick=\{showReviews\}/);
  // "None" only for a rating that was read and is empty; a partial profile (rating null) shows "—" beside its notice.
  assert.match(screen, /: rating \? c\("None"\) : loading \? <SkeletonLine width=\{48\} height=\{24\} center \/> : "—"\}<\/dd>/);
  // Sample ratings only in the local preview; the loading row has a rating row's shape.
  assert.match(screen, /const ratingRows: RatingRow\[\] = preview \? previewRatingRows\(causes\) : \[/);
  assert.match(screen, /<article className=\{styles\.ratingRow\} aria-hidden="true">/);
  for (const key of ["{count} more confirmed donor rating", "{count} more confirmed donor ratings"] as const)
    assert.ok(ORGANIZER_PROFILE_COPY[key].every(text => text.includes("{count}")), key);
  assert.ok(ORGANIZER_PROFILE_COPY["{stars} of 5 stars"].every(text => text.includes("{stars}")));
});

test("Privacy says exactly what follows and review comments make public, in every language", () => {
  const legal = read("../lib/i18n/legal.ts");
  const { legalPage } = appRequire()<typeof import("../lib/i18n/legal.ts")>("@/lib/i18n/legal");
  // Owner, 24 Dec 2026: whoever is followed sees who follows them, everyone who already did included; nobody else does.
  // Any account can be followed, one that never made a cause too, so the sentence does not stop at organizers.
  for (const [locale, ...texts] of [
    ["en", "If you follow an organizer or another account", "Whoever you follow can see you in their own list of followers: your @username, your photo and the date", "This includes everyone who already followed them before 24 December 2026", "Nobody else can see who follows whom: a public profile shows only how many"],
    ["tl", "Kapag nag-follow ka ng organizer o ibang account", "Makikita ka ng sinumang fina-follow mo sa sarili niyang listahan ng followers: ang @username mo, ang photo mo at ang petsa", "Kasama rito ang lahat ng naka-follow na sa kanila bago ang Disyembre 24, 2026", "Walang ibang makakakita kung sino ang nagfo-follow kanino"],
    ["id", "Jika kamu mengikuti penggalang atau akun lain", "Siapa pun yang kamu ikuti bisa melihatmu di daftar pengikutnya sendiri: @username-mu, fotomu, dan tanggalnya", "Ini termasuk semua orang yang sudah mengikuti mereka sebelum 24 Desember 2026", "Orang lain tidak bisa melihat siapa mengikuti siapa"],
    ["vi", "Nếu bạn theo dõi một người tổ chức hoặc tài khoản khác", "Người mà bạn theo dõi có thể thấy bạn trong danh sách người theo dõi của riêng họ: @username, ảnh của bạn và ngày theo dõi", "Điều này bao gồm cả những người đã theo dõi họ từ trước ngày 24 tháng 12 năm 2026", "Không ai khác thấy được ai theo dõi ai"],
  ]) {
    // Both forms of the page: before and after Cause v5 opened to everyone.
    for (const v5 of [false, true]) for (const text of texts)
      assert.ok(JSON.stringify(legalPage(locale as "en", "privacy", v5)).includes(text), `${locale}: ${text}`);
  }
  assert.doesNotMatch(legal, /who follows whom is never shown|hindi kailanman ipinapakita kung sino|siapa mengikuti siapa tidak pernah|ai theo dõi ai không bao giờ/, "the old promise is gone");
  for (const text of [
    "your rating is public on the organizer's profile: your stars, the cause and the date",
    "unless you gave to that cause anonymously (or have no username), in which case they show as Anonymous, with no name or photo",
    "public ang rating mo sa profile ng organizer", "penilaianmu tampil publik di profil penggalang",
    "đánh giá của bạn công khai trên hồ sơ người tổ chức", "A comment can't be edited, and Salapi can hide one that breaks the rules."])
    assert.ok(legal.includes(text), text);
  assert.doesNotMatch(legal, /under the same name your donation to that cause shows/);
  assert.doesNotMatch(legal, /a rating without a comment is only counted/, "every rating now lists on the organizer's profile");
});
