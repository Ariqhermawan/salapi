import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL, browseCategories, browseCauseRows, browseStatuses, categoryPath, causesClosestFirst, donatePicks, filterBrowseCauses, FOR_YOU_WAIT_MS, webCauseHighlights, webCausesWaiting } from "../lib/donate-catalog.ts";
import { homeCausePicks, type HomeCause } from "../lib/home-campaigns.ts";
import { organizerRating } from "../lib/organizer-rating.ts";
import { PROTOTYPE_CAUSES, sampleOrganizerRating, type PrototypeCause } from "../lib/prototype-causes.ts";

const organizerRatingUi = readFileSync(new URL("../components/ui/OrganizerRating.tsx", import.meta.url), "utf8");
const causeCardsUi = readFileSync(new URL("../components/screens/PrototypeCausesScreen.tsx", import.meta.url), "utf8");
const organizerRowUi = readFileSync(new URL("../components/ui/CauseOrganizerRow.tsx", import.meta.url), "utf8");

test("Donate rows include secondary categories and retain catalog order", () => {
  const categories = browseCategories(PROTOTYPE_CAUSES);
  const rows = browseCauseRows(PROTOTYPE_CAUSES, categories);
  assert.deepEqual(rows.map(row => row.category), categories);
  assert.equal(categoryPath("Care & meals"), "/causes/care-meals");
  assert.deepEqual(rows.find(row => row.category === "Care & meals")?.causes.map(cause => cause.id), ["jakarta-kitchen"]);
  assert.ok(rows.find(row => row.category === "Disaster relief")?.causes.some(cause => cause.id === "jakarta-kitchen"));
});

test("A finished cause never leads one still taking gifts, in its row, on its page or as a row of its own", () => {
  const cause = (id: string, category: string, status: string) =>
    ({ ...PROTOTYPE_CAUSES[0], id, category, categories: [category], status, pick: undefined }) as (typeof PROTOTYPE_CAUSES)[number];
  const causes = [cause("done", "Community", "Released"), cause("refund", "Volunteer action", "Refunds open"),
    cause("open", "Community", "Funding"), cause("open-2", "Family", "Funding")];
  assert.deepEqual(filterBrowseCauses(causes, "Community", ALL).map(item => item.id), ["open", "done"]);
  assert.deepEqual(browseCauseRows(causes, ["Community", "Volunteer action", "Family"]).map(row => row.category),
    ["Community", "Family", "Volunteer action"]);
});

test("A category page only offers and searches its own statuses and causes", () => {
  const medical = filterBrowseCauses(PROTOTYPE_CAUSES, "Medical", ALL);
  assert.deepEqual(browseStatuses(medical), [ALL, "Funding", "Released"]);
  assert.deepEqual(filterBrowseCauses(PROTOTYPE_CAUSES, "Medical", "Released", "bohol").map(cause => cause.id), ["health-screening"]);
  assert.deepEqual(filterBrowseCauses(PROTOTYPE_CAUSES, "Medical", ALL, "jakarta"), []);
});

test("Donate's tabs follow each rule's own order and unrated organizers have no figure", () => {
  const now = "1800000000";
  const causes: HomeCause[] = [
    ["one", "1799999900", "900", 5],
    ["two", "1799999800", "500", 1],
    ["three", "1799999700", "800", 0],
  ].map(([id, createdAt, netTotal, recentDonorCount]) => ({
    id: String(id), title: String(id), category: "Medical", coverSrc: null, createdAt: String(createdAt),
    fundingDeadline: "1800000500", goal: "1000", total: String(netTotal), netTotal: String(netTotal), recentDonorCount: Number(recentDonorCount),
  }));
  const browse: PrototypeCause[] = causes.map(cause => ({ ...PROTOTYPE_CAUSES[0], id: cause.id, pick: { ...cause, now } }));
  const picks = donatePicks(browse);
  assert.deepEqual(picks.map(pick => [pick.kind, pick.causes.map(cause => cause.id)]), [
    ["trending", ["one"]], ["almost", ["one", "three", "two"]], ["new", ["one", "two", "three"]],
  ]);
  // Home's three cards never repeat a cause, so its Almost there card is the best cause no other card took.
  assert.deepEqual(homeCausePicks(causes, ALL, now).map(pick => [pick.kind, pick.cause.id]),
    [["trending", "one"], ["new", "two"], ["almost", "three"]]);
  assert.equal(organizerRating([]).figure, null);
  assert.deepEqual(organizerRating([{ count: 1, sum: 5 }, { count: 3, sum: 11 }]), { count: 4, figure: "4.0" });
  assert.ok(PROTOTYPE_CAUSES.every(cause => sampleOrganizerRating(cause.organizer)));
  assert.equal(sampleOrganizerRating("@new_organizer"), null);
});

// Owner, Galeri v2.6 (16 Dec 2026): web Causes' Highlights never show one cause twice, and with nothing past half its
// goal the third reads "Closest to goal" over every open cause.
test("web Causes' highlights: each holds all of its causes as Home's do, and the third is always Closest to goal", () => {
  const now = 1_800_000_000;
  const browse = (rows: [string, number, string, number][]): PrototypeCause[] => rows.map(([id, age, netTotal, recentDonorCount]) => ({
    ...PROTOTYPE_CAUSES[0], id, status: "Funding",
    pick: { createdAt: String(now - age), now: String(now), goal: "1000", total: netTotal, netTotal, recentDonorCount, fundingDeadline: String(now + 86_400) },
  }));
  const picked = webCauseHighlights(browse([["one", 100, "900", 5], ["two", 200, "500", 1], ["three", 300, "800", 0]]));
  assert.deepEqual(picked.slots.map(slot => [slot.kind, slot.causes.map(cause => cause.id)]),
    [["trending", ["one"]], ["new", ["one", "two", "three"]], ["closest", ["one", "three", "two"]]]);
  assert.deepEqual([...picked.trending], ["one"]);
  assert.deepEqual([...picked.almost].sort(), ["one", "three", "two"]);
  const month = 30 * 86_400;
  const quiet = webCauseHighlights(browse([["a", month, "100", 0], ["b", month, "300", 0], ["c", month, "200", 0], ["d", month, "1000", 0]]));
  // "d" reached its goal, so it takes no gifts and is left out.
  assert.deepEqual(quiet.slots.map(slot => [slot.kind, slot.causes.map(cause => cause.id)]), [["closest", ["b", "c", "a"]]]);
  assert.deepEqual(causesClosestFirst(browse([["x", month, "1", 0], ["y", month, "2", 0]])).map(cause => cause.id), ["y", "x"]);
});

test("cause cards and organizer rows show the confirmed rating count beside the figure", () => {
  assert.deepEqual(organizerRating([{ count: 4, sum: 19 }]), { count: 4, figure: "4.8" });
  assert.match(organizerRatingUi, /ratingCount\.toLocaleString\("en-US"\)/);
  // Every caller gets the translated screen-reader line without asking for it.
  assert.match(organizerRatingUi, /srLabel \?\? ratingLabel\(locale,/);
  assert.match(causeCardsUi, /OrganizerRating figure=\{rating\.figure\} count=\{rating\.count\}/);
  assert.match(organizerRowUi, /OrganizerRating figure=\{rating\.figure\} count=\{rating\.count\}/);
});

// Signed in on Production (17 Dec 2026) the web Donate rail's For you row and its chapter came in after the causes and
// pushed what stood under them 46 px down. The page keeps its loading shape until the picks are known, at most a moment.
test("web Donate waits for a signed-in donor's For you picks before it draws, never longer than FOR_YOU_WAIT_MS", () => {
  const at = (over: Partial<Parameters<typeof webCausesWaiting>[0]>) =>
    webCausesWaiting({ loading: false, causes: 13, error: null, forYou: undefined, waitedOut: false, ...over });
  assert.equal(at({ loading: true, causes: 0 }), true, "the catalog loading");
  assert.equal(at({}), false, "a guest: the causes are all there is");
  assert.equal(at({ forYou: null }), true, "signed in, picks still loading: the For you row and chapter would come in late");
  assert.equal(at({ forYou: [] }), false, "signed in with no picks");
  assert.equal(at({ forYou: [{ id: "v3-1", reason: "followed" }] }), false, "signed in with picks");
  assert.equal(at({ forYou: null, waitedOut: true }), false, "a slow picks read never holds the page");
  assert.equal(at({ loading: true, causes: 0, error: "x" }), false, "a failed catalog read shows its error at once");
  assert.equal(at({ forYou: null, error: "x" }), false);
  assert.ok(FOR_YOU_WAIT_MS >= 500 && FOR_YOU_WAIT_MS <= 2000, "a moment, not a stall");
  const web = readFileSync(new URL("../components/web/WebCauses.tsx", import.meta.url), "utf8");
  assert.match(web, /const picksLoading = forYou === null && causes\.length > 0 && !forYouWaitedOut;/);
  assert.match(web, /window\.setTimeout\(\(\) => setForYouWaitedOut\(true\), FOR_YOU_WAIT_MS\)/);
  assert.match(web, /const waiting = webCausesWaiting\(\{ loading, causes: causes\.length, error, forYou, waitedOut: forYouWaitedOut \}\);/);
  // While it waits, the numbers panel and the rail are their shapes only, never both.
  assert.match(web, /\{!waiting && causes\.length > 0 && <section className=\{styles\.stats\} aria-label=/);
  assert.match(web, /\{!waiting && causes\.length > 0 && <nav className=\{styles\.rail\} aria-label=/);
});
