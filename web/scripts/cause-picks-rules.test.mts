import test from "node:test";
import assert from "node:assert/strict";
import { causeBrowseStatus, donatePicks } from "../lib/donate-catalog.ts";
import { homeCausePickList, homeCausePicks, homeCauseProgress, homeCausesClosestFirst, openHomeCauses, type HomeCause } from "../lib/home-campaigns.ts";
import { causeTrendStats, causeUnitsPercent, storedTrendDonations, trendingEligible, trendingScore } from "../lib/cause-trending.ts";
import { causeV2FundingOpen, causeV2StatusWord } from "../lib/cause-v2-view.ts";
import { PROTOTYPE_CAUSES, type PrototypeCause } from "../lib/prototype-causes.ts";

const now = 1_796_406_977;
const DAY = 86_400;

function cause(id: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title: id, category: "Medical", coverSrc: null, createdAt: String(now - 20 * DAY),
    fundingDeadline: String(now + 20 * DAY), goal: "100000", netTotal: "0", recentDonorCount: 0, ...fields };
}

/** A live card as the Causes screen builds it from a catalog row. */
function card(row: HomeCause, status: PrototypeCause["status"] = "Funding"): PrototypeCause {
  return { ...PROTOTYPE_CAUSES[0], id: row.id, title: row.title, status, donors: row.donorCount ?? 0,
    pick: { createdAt: row.createdAt, now: String(now), goal: row.goal, netTotal: row.netTotal, recentDonorCount: row.recentDonorCount,
      recentDonors72h: row.recentDonors72h ?? null, recentNetTotal: row.recentNetTotal ?? null,
      recentDonorHeat: row.recentDonorHeat ?? null, fundingDeadline: row.fundingDeadline } };
}

const kinds = (picks: ReturnType<typeof donatePicks>) => picks.map(pick => [pick.kind, pick.causes.map(item => item.id)]);

// Owner, 5 Dec 2026: Almost there showed Bu Ratna (78.88%) before Minh (92.53%) because Minh was already the Trending
// pick and the de-duplicated Home pick was moved to the front of every tab.
test("Almost there leads with the cause closest to its goal, even when it is also Trending", () => {
  const minh = cause("v2-53", { netTotal: "92530", recentDonorCount: 6, recentDonors72h: 6, recentNetTotal: "40000", donorCount: 6 });
  const ratna = cause("v2-47", { netTotal: "78880", recentDonorCount: 1 });
  const picks = donatePicks([card(ratna), card(minh)]);
  assert.deepEqual(picks.find(pick => pick.kind === "almost")?.causes.map(item => item.id), ["v2-53", "v2-47"]);
  assert.deepEqual(homeCausePickList([ratna, minh], "almost", "All", String(now)).map(item => item.id), ["v2-53", "v2-47"]);
});

// Owner, 16 Dec 2026: the web hero's Almost there tab always shows, holding every open cause closest to its goal first.
test("web hero Almost there: every open cause closest to its goal first; the half-goal pick rule is unchanged", () => {
  const low = cause("low", { netTotal: "10000" });
  const half = cause("half", { netTotal: "60000" });
  const midLater = cause("mid-later", { netTotal: "30000", fundingDeadline: String(now + 9 * DAY) });
  const midSooner = cause("mid-sooner", { netTotal: "30000", fundingDeadline: String(now + 2 * DAY) });
  const rows = [low, midLater, half, midSooner];
  assert.deepEqual(homeCausesClosestFirst(rows).map(item => item.id), ["half", "mid-sooner", "mid-later", "low"]);
  assert.deepEqual(rows.map(item => item.id), ["low", "mid-later", "half", "mid-sooner"], "the caller's list is not reordered");
  assert.deepEqual(homeCausePickList(rows, "almost", "All", String(now)).map(item => item.id), ["half"]);
});

test("Almost there ties go to the cause with fewer days left; New is newest first", () => {
  const later = cause("later", { netTotal: "80000", fundingDeadline: String(now + 9 * DAY) });
  const sooner = cause("sooner", { netTotal: "80000", fundingDeadline: String(now + 2 * DAY) });
  const older = cause("older", { createdAt: String(now - 10 * DAY) });
  const newest = cause("newest", { createdAt: String(now - DAY) });
  assert.deepEqual(kinds(donatePicks([later, sooner, older, newest].map(row => card(row)))), [
    ["almost", ["sooner", "later"]], ["new", ["newest", "older"]],
  ]);
});

test("a Scheduled cause past its goal is never a Funding pick, shows its real state and offers no Donate", () => {
  // Cause v2-53 on chain: Scheduled, net 104,969,570,184 of a 94,742,460,406 goal.
  const row = { state: "Scheduled" as const, paused: false, fundingDeadline: "1798175040" };
  const status = causeBrowseStatus(row, String(now));
  assert.equal(status, "Scheduled");
  const minh = cause("v2-53", { goal: "94742460406", netTotal: "104969570184", recentDonorCount: 6, recentDonors72h: 6 });
  assert.deepEqual(donatePicks([card(minh, status)]), []);
  // Home's open causes follow the contract state when the row carries it, even short of the goal in units.
  assert.deepEqual(openHomeCauses({ causes: [cause("v2-53", { state: "Scheduled", netTotal: "92530" })], now: String(now) }), []);
  assert.deepEqual(openHomeCauses({ causes: [cause("v2-9", { state: "Funding", paused: true, netTotal: "1" })], now: String(now) }), []);
  assert.equal(openHomeCauses({ causes: [cause("v2-8", { state: "Funding", netTotal: "1" })], now: String(now) }).length, 1);
  // Past its deadline an earlier cause owes its donors a proof; a Cause v5 is closed to gifts, and waits for none.
  const over = { state: "Funding" as const, paused: false, fundingDeadline: String(now) };
  assert.deepEqual(["v3", "v4", "v5"].map(version => causeBrowseStatus({ ...over, version }, String(now))), ["Awaiting proof", "Awaiting proof", "Closed"]);
  assert.equal(causeBrowseStatus({ ...over, fundingDeadline: String(now + 1), version: "v5" }, String(now)), "Funding");
  const campaign = { state: "Scheduled" as const, paused: false, config: { fundingDeadline: "1798175040" } };
  assert.equal(causeV2StatusWord(campaign as never, String(now)), "Scheduled");
  assert.equal(causeV2FundingOpen(campaign as never, String(now)), false, "the cause page and donate route offer no donation");
});

test("progress comes from on-chain units and never passes 100%", () => {
  assert.equal(causeUnitsPercent("104969570184", "94742460406"), 100);
  assert.equal(causeUnitsPercent("87665000000", "94742460406"), 92.52);
  assert.equal(causeUnitsPercent("5", "0"), 0);
  assert.equal(homeCauseProgress(cause("x", { goal: "94742460406", netTotal: "104969570184" })), 100);
  // 99.996%: Home and the Causes page both read 99.99%, never a "100%" on a cause that is still open.
  assert.equal(causeUnitsPercent("99996", "100000"), 99.99);
  assert.equal(homeCauseProgress(cause("y", { goal: "100000", netTotal: "99996" })), 99.99);
});

test("Trending needs 3 eligible donors in 7 days; each donor's weight halves every 48 h (owner, 13 Dec 2026)", () => {
  const one = cause("one", { netTotal: "3300", recentDonorCount: 1, recentDonors72h: 1, recentNetTotal: "3300" });
  const three = cause("three", { recentDonorCount: 3, recentDonors72h: 0, recentNetTotal: "100" });
  assert.equal(trendingEligible(one), false);
  assert.equal(trendingEligible(three), true);
  assert.deepEqual(donatePicks([card(one)]).map(pick => pick.kind).includes("trending"), false);
  assert.deepEqual(donatePicks([card(three)]).find(pick => pick.kind === "trending")?.causes.map(item => item.id), ["three"]);

  // Four donors who gave just now beat five who gave four days ago (5 × 2^-2): no cliff at 72 h or 7 days.
  const fresh = cause("fresh", { recentDonorCount: 4, recentDonorHeat: 4, recentNetTotal: "0", createdAt: String(now - 30 * DAY) });
  const stale = cause("stale", { recentDonorCount: 5, recentDonorHeat: 1.25, recentNetTotal: "0", createdAt: String(now - 30 * DAY) });
  assert.equal(trendingScore(fresh), 8);
  assert.equal(trendingScore(stale), 2.5);
  assert.deepEqual(donatePicks([card(stale), card(fresh)]).find(pick => pick.kind === "trending")?.causes.map(item => item.id), ["fresh", "stale"]);
  // A row read before the rule (no heat) ranks as it did: 2 × 72 h donors + older donors.
  assert.equal(trendingScore(cause("before", { recentDonorCount: 5, recentDonors72h: 1, recentNetTotal: "0" })), 6);

  // Both raised half their goal this week; the 100-unit prior keeps one gift from making the 5-unit goal the hotter.
  const small = cause("small", { goal: "50000000", recentDonorCount: 3, recentDonorHeat: 0, recentNetTotal: "25000000" });
  const big = cause("big", { goal: "5000000000", recentDonorCount: 3, recentDonorHeat: 0, recentNetTotal: "2500000000" });
  assert.ok(Math.abs(trendingScore(small) - 0.23809) < 1e-9, String(trendingScore(small)));
  assert.ok(Math.abs(trendingScore(big) - 4.16666) < 1e-9, String(trendingScore(big)));

  // The creator is never a donor, nor is anyone who gave under 1 unit gross; heat halves every 48 h.
  const creator = "GCREATOR";
  const stats = causeTrendStats(new Map([
    [creator, { latest: now, net: 900_000_000n }],
    ["GA", { latest: now, net: 19_600_000n, gross: 20_000_000n }],
    ["GB", { latest: now - 4 * DAY, net: 9_800_000n, gross: 10_000_000n }],
    ["GDUST", { latest: now, net: 98n, gross: 100n }],
  ]), creator, now);
  assert.deepEqual(stats, { donors7d: 2, donors72h: 1, net7d: "29400000", heat: 1.25 });
  assert.equal(trendingEligible({ goal: "1000", recentDonorCount: stats.donors7d }), false);
});

test("Trending reads stored donations; a gift counts only once its donor's account is a day old", () => {
  const at = (secondsAgo: number) => new Date((now - secondsAgo) * 1_000).toISOString();
  const gift = (ownerId: string, wallet: string, campaignId: string, secondsAgo: number) =>
    ({ ownerId, wallet, campaignId, gross: "20000000", net: "19600000", confirmedAt: at(secondsAgo) });
  const births = new Map([["old", now - 10 * DAY], ["new", now - 3_600]]);
  const window = storedTrendDonations([
    gift("old", "GOLD", "15", 60), gift("old", "GOLD", "15", 2 * DAY),
    gift("new", "GNEW", "15", 60), gift("ghost", "GHOST", "15", 60),
    gift("old", "GOLD", "16", 8 * DAY), { ...gift("old", "GOLD", "17", 60), net: null },
  ], births, now);
  assert.deepEqual([...window.keys()], ["15"], "outside the week, or without a net, counts nothing");
  assert.deepEqual([...window.get("15")!], [["GOLD", { latest: now - 60, net: 39_200_000n, gross: 40_000_000n }]],
    "one donor sums their gifts and keeps the latest; an hour-old account and an unknown account count nothing");
  // 76 of 109 weekly gifts on 13 Dec 2026 came from accounts under a day old; exactly 24 h old counts.
  const edge = storedTrendDonations([gift("day", "GDAY", "15", 60)], new Map([["day", now - 60 - DAY]]), now);
  assert.equal(edge.get("15")?.has("GDAY"), true);
});

test("with no Trending cause the tab and Home card are left out, and Home fills Almost there and New", () => {
  // Owner, 5 Dec 2026: Bu Ratna (79%, 1 donor) took the Trending card, leaving no Almost there.
  const ratna = cause("v2-47", { netTotal: "78890", recentDonorCount: 1, recentDonors72h: 1, createdAt: String(now - 3 * DAY) });
  const lorna = cause("v2-52", { netTotal: "47470", recentDonorCount: 1, recentDonors72h: 1, createdAt: String(now - 2 * DAY) });
  const picks = donatePicks([card(lorna), card(ratna)]);
  assert.deepEqual(picks.map(pick => pick.kind), ["almost", "new"], "the Causes tabs start at Almost there");
  assert.deepEqual(homeCausePicks([lorna, ratna], "All", String(now)).map(pick => [pick.kind, pick.cause.id]),
    [["new", "v2-52"], ["almost", "v2-47"]]);
  // Even when Bu Ratna is also the newest, she goes where no card is left empty.
  const newerRatna = { ...ratna, createdAt: String(now - DAY) };
  assert.deepEqual(homeCausePicks([lorna, newerRatna], "All", String(now)).map(pick => [pick.kind, pick.cause.id]),
    [["new", "v2-52"], ["almost", "v2-47"]]);
});
