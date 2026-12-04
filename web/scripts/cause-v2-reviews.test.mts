// Cause v2 written reviews (20261204170100_cause_v2_reviews.sql): one optional plain-text comment on a donor's own
// confirmed on-chain rating. The server module runs in a VM against an in-memory table fake: no database, network
// or session is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as reviews from "../lib/cause-v2-reviews.ts";
import { CAUSE_V42_COPY } from "../lib/i18n/cause-v42.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const contract = `C${"A".repeat(55)}`;
const rater = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-0000000000aa";
const raterWallet = `G${"R".repeat(55)}`;
const otherWallet = `G${"O".repeat(55)}`;
const hash = (n: number) => n.toString(16).padStart(64, "0");
const NOW = Date.parse("2026-12-04T12:00:00.000Z");

type Row = Record<string, unknown>;
const rate = (n: number, fields: Row = {}): Row => ({ owner_id: rater, wallet_address: raterWallet, contract_id: contract, campaign_id: "7",
  action: "rate", status: "confirmed", transaction_hash: hash(n), confirmed_at: new Date(NOW - n * 60_000).toISOString(),
  payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: raterWallet, stars: 5 }, ...fields });
const donate = (n: number, fields: Row = {}): Row => ({ owner_id: rater, wallet_address: raterWallet, contract_id: contract, campaign_id: "7",
  action: "donate", status: "confirmed", transaction_hash: hash(1000 + n), ...fields });
const comment = (n: number, body: string, fields: Row = {}): Row => ({ contract_id: contract, transaction_hash: hash(n), owner_id: rater,
  rater_wallet: raterWallet, campaign_id: "7", stage_index: 0, body, hidden_at: null, ...fields });

test("a comment is one line of plain text: whitespace collapsed, invisible characters removed, no links or HTML", () => {
  assert.equal(reviews.causeV2ReviewText("  Receipts\n\nmatch\tthe   promise. "), "Receipts match the promise.");
  assert.equal(reviews.causeV2ReviewText("Clear\u200b proof\u0000 \u2028photos"), "Clear proof photos");
  assert.equal(reviews.causeV2ReviewText(42), "");
  for (const ok of ["Delivered, a few days late.", "Thanks.To all donors", "done.My kids loved it", "<3 thank you", "5 > 4 stars",
    "Rp.50.000 for rice", "Salamat po! 🙏", "Cảm ơn rất nhiều"])
    assert.equal(reviews.causeV2ReviewProblem(reviews.causeV2ReviewText(ok)), null, ok);
  for (const [text, problem] of [["https://evil.test/x", "link"], ["see www.example", "link"], ["visit scam.com now", "link"],
    ["ig: shop.co.id", "link"], ["mailto:me@x", "link"], ["javascript:alert(1)", "link"], ["a <b>bold</b> claim", "markup"],
    ["<script>x</script>", "markup"], ["<!-- hi -->", "markup"], ["", "empty"], ["x".repeat(281), "long"]] as const)
    assert.equal(reviews.causeV2ReviewProblem(text), problem, text);
  assert.equal(reviews.causeV2ReviewProblem("x".repeat(280)), null);
});

test("review rows: one per confirmed rating, comment only from its own rater, hidden rows gone, names by the donor display rule", () => {
  const ratings = [
    rate(1),
    rate(2, { owner_id: other, wallet_address: otherWallet, payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 3 } }),
    rate(3, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 1, donor: raterWallet, stars: 4 } }),
    rate(4, { status: "pending" }),
    rate(5, { campaign_id: "8", payload: { kind: "cause_v2_rate", campaignId: "8", stageIndex: 0, donor: raterWallet, stars: 5 } }),
    rate(6, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 5 } }),
    rate(7, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 2, donor: raterWallet, stars: 9 } }),
    rate(1),
  ];
  const rows = reviews.causeV2ReviewRows({
    campaignIds: ["7"], ratings,
    reviews: [comment(1, "The receipts match."), comment(2, "Not mine", { owner_id: rater }), comment(3, "Hidden by an admin", { stage_index: 1, hidden_at: "2026-12-04T10:00:00Z" })],
    donations: [donate(1), donate(2, { owner_id: other, wallet_address: otherWallet })],
    displays: [{ transaction_hash: hash(1001), owner_id: rater, show_username: true }, { transaction_hash: hash(1002), owner_id: other, show_username: false }],
    wallets: [{ user_id: rater, public_key: raterWallet, username: "ana_reyes" }, { user_id: other, public_key: otherWallet, username: "rina_p" }],
  });
  assert.deepEqual(plain(rows), [
    { id: hash(1), campaignId: "7", stars: 5, stage: 1, createdAt: new Date(NOW - 60_000).toISOString(), text: "The receipts match.", by: "@ana_reyes" },
    { id: hash(2), campaignId: "7", stars: 3, stage: 1, createdAt: new Date(NOW - 120_000).toISOString(), text: "", by: null },
  ], "the other donor turned their name off, and a comment row owned by someone else is not attached");

  // Named only when the cached username belongs to the wallet that rated, and never from another cause's donation.
  const moved = reviews.causeV2ReviewRows({ campaignIds: ["7"], ratings: [rate(1)], reviews: [],
    donations: [donate(1)], displays: [{ transaction_hash: hash(1001), owner_id: rater, show_username: true }],
    wallets: [{ user_id: rater, public_key: otherWallet, username: "ana_reyes" }] });
  assert.equal(moved[0].by, null);
  const elsewhere = reviews.causeV2ReviewRows({ campaignIds: ["7"], ratings: [rate(1)], reviews: [],
    donations: [donate(1, { campaign_id: "8" })], displays: [{ transaction_hash: hash(1001), owner_id: rater, show_username: true }],
    wallets: [{ user_id: rater, public_key: raterWallet, username: "ana_reyes" }] });
  assert.equal(elsewhere[0].by, null);
  assert.deepEqual(reviews.causeV2ReviewRows({ campaignIds: ["7"], ratings: "nope", reviews: null }), []);
});

test("a streamed read is checked again on the client", () => {
  const row = { id: hash(1), campaignId: "7", by: "@ana_reyes", stars: 5, text: "ok", stage: 1, createdAt: "2026-12-04T00:00:00.000Z" };
  assert.deepEqual(reviews.parseCauseV2ReviewsRead({ ok: true, reviews: [row, { ...row, by: "<b>x</b>" }, { ...row, stars: 6 }, { ...row, text: "x".repeat(281) }] }),
    { ok: true, reviews: [row] });
  assert.deepEqual(reviews.parseCauseV2ReviewsRead({ ok: false }), { ok: false });
  assert.deepEqual(reviews.parseCauseV2ReviewsRead(null), { ok: false });
});

type Tables = { ops: Row[]; reviews: Row[]; displays: Row[]; wallets: Row[] };
function server(options: { account?: Row; tables?: Partial<Tables>; fail?: string[]; insertError?: Row; pinned?: string[]; preview?: boolean } = {}) {
  const tables: Tables = { ops: [], reviews: [], displays: [], wallets: [], ...options.tables };
  const names: Record<string, keyof Tables> = { cause_campaign_v2_operations: "ops", cause_v2_reviews: "reviews", cause_v2_donor_display: "displays", wallets: "wallets" };
  const writes: { table: string; kind: string; value: unknown; filters?: unknown }[] = [];
  const fail = new Set(options.fail ?? []);
  const fake = { from(table: string) {
    const key = names[table];
    assert.ok(key, `unexpected table ${table}`);
    const filters: [string, string, unknown][] = [];
    let kind: "select" | "insert" | "update" = "select";
    let value: unknown;
    const rows = () => tables[key].filter(row => filters.every(([op, column, expected]) => op === "eq" ? row[column] === expected
      : (expected as unknown[]).includes(row[column])));
    const settle = () => {
      if (kind === "insert") { writes.push({ table, kind, value }); return { error: options.insertError ?? null }; }
      if (kind === "update") {
        writes.push({ table, kind, value, filters: [...filters] });
        const hit = rows()[0];
        return { data: hit ? { review_id: hit.review_id } : null, error: null };
      }
      if (fail.has(table)) return { data: null, error: { code: "x" } };
      return { data: rows(), error: null };
    };
    const chain = {
      select() { return chain; }, order() { return chain; }, limit() { return chain; }, abortSignal() { return chain; },
      eq(column: string, expected: unknown) { filters.push(["eq", column, expected]); return chain; },
      in(column: string, expected: unknown[]) { filters.push(["in", column, expected]); return chain; },
      insert(payload: unknown) { kind = "insert"; value = payload; return chain; },
      update(payload: unknown) { kind = "update"; value = payload; return chain; },
      maybeSingle: async () => settle(),
      then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) => Promise.resolve().then(settle).then(resolve, reject),
    };
    return chain;
  } };
  const exports = {} as typeof import("../lib/server/causeV2Reviews.ts");
  const code = ts.transpileModule(read("../lib/server/causeV2Reviews.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, AbortSignal, Date, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@/lib/cause-v2-reviews") return reviews;
    if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => fake };
    if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => true };
    if (name === "@/lib/server/accountWallet") return { readAccountWallet: async () => options.account ?? { ok: true, ownerId: rater, address: raterWallet } };
    if (name === "@/lib/server/causeDeployments") return { pinnedCauseV2ContractIds: () => options.pinned ?? [contract] };
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return { ...exports, writes, tables };
}

test("only the rater adds a comment, once, after the rating is confirmed and within 24 hours; it is never edited", async () => {
  const ok = server({ tables: { ops: [rate(1)] } });
  assert.deepEqual(plain(await ok.saveCauseV2Review(hash(1), "  The receipts\nmatch.  ", NOW)), { ok: true, text: "The receipts match." });
  assert.deepEqual(plain(ok.writes), [{ table: "cause_v2_reviews", kind: "insert", value: {
    contract_id: contract, campaign_id: "7", stage_index: 0, rater_wallet: raterWallet, owner_id: rater, transaction_hash: hash(1), body: "The receipts match.",
  } }]);

  const code = async (h: ReturnType<typeof server>, text = "Good", tx = hash(1)) => (await h.saveCauseV2Review(tx, text, NOW) as { code?: string }).code;
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), "see https://x.test"), "invalid");
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), "   "), "invalid");
  assert.equal(await code(server({ account: { ok: false, code: "guest" }, tables: { ops: [rate(1)] } })), "guest");
  assert.equal(await code(server({ account: { ok: true, ownerId: other, address: otherWallet }, tables: { ops: [rate(1)] } })), "not_rater");
  assert.equal(await code(server({ account: { ok: true, ownerId: rater, address: otherWallet }, tables: { ops: [rate(1)] } })), "not_rater",
    "the wallet that rated must still be the account's wallet");
  assert.equal(await code(server({ tables: { ops: [rate(1, { status: "pending", confirmed_at: null })] } })), "pending");
  assert.equal(await code(server({ tables: { ops: [rate(1, { action: "donate" })] } })), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, pinned: [`C${"Z".repeat(55)}`] })), "not_rater", "only a pinned Cause v2 deployment");
  assert.equal(await code(server({ tables: { ops: [rate(1, { payload: { kind: "cause_v2_rate", campaignId: "7", stageIndex: 0, donor: otherWallet, stars: 5 } })] } })), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1, { confirmed_at: new Date(NOW - 25 * 3_600_000).toISOString() })] } })), "expired");
  assert.equal(await code(server({ tables: { ops: [rate(1)] } }), "Good", "nope"), "not_rater");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, insertError: { code: "23505" } })), "exists", "one comment per rating");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, insertError: { code: "x" } })), "unavailable");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, fail: ["cause_campaign_v2_operations"] })), "unavailable");
  assert.equal(await code(server({ tables: { ops: [rate(1)] }, preview: true })), "unavailable");
  const refused = server({ account: { ok: true, ownerId: other, address: otherWallet }, tables: { ops: [rate(1)] } });
  await refused.saveCauseV2Review(hash(1), "Good", NOW);
  assert.deepEqual(refused.writes, [], "nothing is stored for anyone but the rater");
});

test("the public read hides hidden reviews, fails closed when comments cannot be read, and names raters best effort", async () => {
  const tables = { ops: [rate(1), rate(2), donate(1)], reviews: [comment(1, "Clear receipts"), comment(2, "Rude", { hidden_at: "2026-12-04T11:00:00Z" })],
    displays: [{ contract_id: contract, transaction_hash: hash(1001), owner_id: rater, show_username: true }],
    wallets: [{ user_id: rater, public_key: raterWallet, username: "ana_reyes" }] };
  const read = await server({ tables }).readCauseV2Reviews(contract, ["7"]);
  assert.deepEqual(plain(read), { ok: true, reviews: [
    { id: hash(1), campaignId: "7", stars: 5, stage: 1, createdAt: new Date(NOW - 60_000).toISOString(), text: "Clear receipts", by: "@ana_reyes" },
  ] }, "a hidden review's row never renders");
  assert.deepEqual(plain(await server({ tables, fail: ["cause_v2_reviews"] }).readCauseV2Reviews(contract, ["7"])), { ok: false });
  const nameless = await server({ tables, fail: ["cause_v2_donor_display"] }).readCauseV2Reviews(contract, ["7"]);
  assert.equal(nameless.ok && nameless.reviews[0].by, null, "a failed name read leaves the rater Anonymous");
  assert.deepEqual(plain(await server({ tables }).readCauseV2Reviews(contract, [])), { ok: true, reviews: [] });
  // The cause page reads nothing for a cause without on-chain ratings.
  assert.deepEqual(plain(await server({ fail: ["cause_campaign_v2_operations"] }).publicCauseV2Reviews(contract,
    { id: "7", stages: [{ ratingsCount: 0 }] } as never)), { ok: true, reviews: [] });
  const organizer = await server({ tables }).readOrganizerV2Reviews(contract, ["7"]);
  assert.deepEqual(plain(organizer)?.map(row => [row.causeId, row.by, row.text]), [["7", "@ana_reyes", "Clear receipts"]]);
  assert.equal(await server({ tables, fail: ["cause_v2_reviews"] }).readOrganizerV2Reviews(contract, ["7"]), null);
});

test("an admin hides or shows a review by its flag only", async () => {
  const id = "00000000-0000-4000-8000-0000000000bb";
  const h = server({ tables: { reviews: [{ review_id: id }] } });
  assert.deepEqual(plain(await h.setCauseV2ReviewHidden({ reviewId: id, hidden: true, actorId: admin })), { ok: true });
  const [hide] = plain(h.writes) as { value: Row; filters: unknown }[];
  assert.deepEqual(Object.keys(hide.value).sort(), ["hidden_at", "hidden_by"]);
  assert.equal(hide.value.hidden_by, admin);
  assert.deepEqual(hide.filters, [["eq", "review_id", id]]);
  await h.setCauseV2ReviewHidden({ reviewId: id, hidden: false, actorId: admin });
  assert.deepEqual((plain(h.writes)[1] as { value: Row }).value, { hidden_at: null, hidden_by: null });
  assert.deepEqual(plain(await h.setCauseV2ReviewHidden({ reviewId: "nope", hidden: true, actorId: admin })), { ok: false });
  assert.deepEqual(plain(await server({ tables: { reviews: [] } }).setCauseV2ReviewHidden({ reviewId: id, hidden: true, actorId: admin })), { ok: false });

  const route = read("../app/admin/route.ts");
  assert.match(route, /if \(params\.get\("section"\) === "cause-reviews"\) \{/);
  assert.match(route, /const access = await readAdminAccess\(\);\n  if \(access\.status !== "admin"\)/);
  assert.match(route, /setCauseV2ReviewHidden\(\{ reviewId: reviewIds\[0\], hidden: hidden\[0\] === "1", actorId: access\.userId \}\)/);
  assert.match(read("../lib/admin-view.ts"), /<a href="\/\?section=cause-reviews">Cause reviews<\/a>/);
});

test("the rating sheet takes an optional comment and stores it only after the rating is confirmed on Stellar", () => {
  const screen = read("../components/screens/CauseV2DetailScreen.tsx");
  const actions = read("../app/cause-v2-review-actions.ts");
  assert.match(actions, /^"use server";/);
  assert.match(actions, /return saveCauseV2Review\(transactionHash, text\);/);
  // Prototype RatingSheet: "Tell other donors more (optional)", 280 characters.
  assert.match(screen, /<textarea className=\{styles\.rtText\} aria-label=\{t\("Tell other donors more"\)\}/);
  assert.match(screen, /placeholder=\{t\("Tell other donors more \(optional\)"\)\} value=\{ratingComment\} maxLength=\{CAUSE_V2_REVIEW_MAX\}/);
  // Checked before anything is sent; saved with the confirmed rating's hash, in confirm and in Check status.
  assert.match(screen, /async function sendRating\(\) \{\n    if \(ratingBusy\) return;\n    const comment = checkedComment\(\);\n    if \("error" in comment\) \{ setRatingError\(comment\.error\); return; \}/);
  assert.match(screen, /await finishRating\(result\.hash\);/);
  assert.match(screen, /const hash = pendingRating\.hash; setPendingRating\(null\); await finishRating\(hash\);/);
  assert.match(screen, /causeV2SaveReview\(hash, comment\.text\)/);
  // The rating call itself is unchanged: stars only, comment hash None.
  assert.match(read("../app/cause-v2-actions.ts"), /causeV2PrepareRating\(campaignIdValue: unknown, starsValue: unknown\)/);
  // Reviews: @username or Anonymous with the stars and comment; the stage totals stay when rows are unavailable.
  assert.match(screen, /<ReviewsSection reviews=\{reviews\} total=\{ratingTotals\.count\} fallback=\{stageRatingLines\}/);
  assert.match(screen, /\{review\.by \?\? t\("Anonymous"\)\}/);
  assert.match(read("../app/cause/[id]/page.tsx"), /publicCauseV2Reviews\(result\.contractId, result\.campaign\)\.catch\(\(\) => CAUSE_V2_REVIEWS_UNAVAILABLE\)/);
  assert.match(read("../components/screens/CauseV2DetailRoute.tsx"), /reviews=\{reviews\}/);
  for (const key of ["Tell other donors more", "Tell other donors more (optional)", "Save comment", "Comments can't include links.",
    "Comments can't include HTML.", "Comments can be up to 280 characters.", "Your rating is on Stellar, but your comment was not saved.",
    "Shown with your stars, under the name your donation shows. Comments can't be edited.",
    "1 more donor rating, recorded on Stellar.", "{n} more donor ratings, recorded on Stellar."] as const)
    assert.ok(CAUSE_V42_COPY[key].length === 3 && CAUSE_V42_COPY[key].every(text => text.length > 0), key);
  assert.equal(CAUSE_V42_COPY["Tell other donors more (optional)"][1], "Ceritakan lebih banyak ke donatur lain (opsional)", "the prototype's own Indonesian");
});

test("the organizer profile lists v2 review rows and keeps the on-chain summary for causes without rows", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(screen, /const v2Reviews: OrganizerReview\[\] \| null = profile && Array\.isArray\(profile\.v2Reviews\) \? profile\.v2Reviews : null;/);
  assert.match(screen, /&& !v2Reviews\?\.some\(review => review\.causeId === cause\.id\)\) \?\? \[\];/);
  assert.match(screen, /`\/cause\/v2-\$\{item\.review\.causeId\}\?tab=reviews`/);
  assert.match(screen, /item\.review\.by === "Anonymous" \? c\("Anonymous"\) : item\.review\.by/);
});

test("Privacy says what follows and review comments make public, in every language", () => {
  const legal = read("../lib/i18n/legal.ts");
  for (const text of ["Only the number of followers is public", "Ang bilang lang ng tagasunod ang pampubliko", "Hanya jumlah pengikut yang tampil publik",
    "Chỉ số người theo dõi được hiển thị công khai", "A comment can't be edited, and Salapi can hide one that breaks the rules."])
    assert.ok(legal.includes(text), text);
});
