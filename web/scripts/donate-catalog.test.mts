import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALL, browseCategories, browseCauseRows, browseStatuses, categoryPath, donatePicks, filterBrowseCauses } from "../lib/donate-catalog.ts";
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
    fundingDeadline: "1800000500", goal: "1000", netTotal: String(netTotal), recentDonorCount: Number(recentDonorCount),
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

test("cause cards and organizer rows show the confirmed rating count beside the figure", () => {
  assert.deepEqual(organizerRating([{ count: 4, sum: 19 }]), { count: 4, figure: "4.8" });
  assert.match(organizerRatingUi, /ratingCount\.toLocaleString\("en-US"\)/);
  assert.match(causeCardsUi, /OrganizerRating figure=\{rating\.figure\} count=\{rating\.count\}/);
  assert.match(organizerRowUi, /OrganizerRating figure=\{rating\.figure\} count=\{rating\.count\}/);
});
