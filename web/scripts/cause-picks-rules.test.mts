import test from "node:test";
import assert from "node:assert/strict";
import { causeBrowseStatus, donatePicks } from "../lib/donate-catalog.ts";
import { homeCausePickList, homeCausePicks, homeCauseProgress, openHomeCauses, type HomeCause } from "../lib/home-campaigns.ts";
import { causeTrendStats, causeUnitsPercent, trendingEligible, trendingScore } from "../lib/cause-trending.ts";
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
      recentDonors72h: row.recentDonors72h ?? null, recentNetTotal: row.recentNetTotal ?? null, fundingDeadline: row.fundingDeadline } };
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

test("Trending needs 3 distinct donors in 7 days, creator excluded, and weighs the last 72 h twice", () => {
  const one = cause("one", { netTotal: "3300", recentDonorCount: 1, recentDonors72h: 1, recentNetTotal: "3300" });
  const three = cause("three", { recentDonorCount: 3, recentDonors72h: 0, recentNetTotal: "100" });
  assert.equal(trendingEligible(one), false);
  assert.equal(trendingEligible(three), true);
  assert.deepEqual(donatePicks([card(one)]).map(pick => pick.kind).includes("trending"), false);
  assert.deepEqual(donatePicks([card(three)]).find(pick => pick.kind === "trending")?.causes.map(item => item.id), ["three"]);

  // Four donors this week, all in the last 72 h, beat five who gave earlier in the week.
  const fresh = cause("fresh", { recentDonorCount: 4, recentDonors72h: 4, recentNetTotal: "0", createdAt: String(now - 30 * DAY) });
  const stale = cause("stale", { recentDonorCount: 5, recentDonors72h: 0, recentNetTotal: "0", createdAt: String(now - 30 * DAY) });
  assert.equal(trendingScore(fresh), 8);
  assert.equal(trendingScore(stale), 5);
  assert.equal(trendingScore(cause("share", { goal: "1000", recentDonorCount: 3, recentDonors72h: 0, recentNetTotal: "500" })), 8);
  assert.deepEqual(donatePicks([card(stale), card(fresh)]).find(pick => pick.kind === "trending")?.causes.map(item => item.id), ["fresh", "stale"]);

  // The creator's own gifts are not donors and not raised: two donors plus the creator is not Trending.
  const creator = "GCREATOR";
  const stats = causeTrendStats(new Map([
    [creator, { latest: now - 60, net: 900n }], ["GA", { latest: now - 60, net: 10n }], ["GB", { latest: now - 4 * DAY, net: 5n }],
  ]), creator, now);
  assert.deepEqual(stats, { donors7d: 2, donors72h: 1, net7d: "15" });
  assert.equal(trendingEligible({ goal: "1000", recentDonorCount: stats.donors7d }), false);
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
