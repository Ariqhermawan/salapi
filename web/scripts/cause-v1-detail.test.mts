import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CauseV1Campaign } from "../lib/cause-campaign-v1.ts";
import { causeV1IsFinished, causeV1ProgressPercent, causeV1RatingAverage, causeV1RatingTotals, causeV1StatusLabel } from "../lib/cause-v1-detail.ts";
import { causeV1DetailPath, causeV1DonationPath } from "../lib/cause-v1-route.ts";

function emptyCampaign(state: CauseV1Campaign["state"] = "Funding"): CauseV1Campaign {
  return { state, paused: false, stages: [{ ratingsCount: 0, ratingsSum: 0 }] } as unknown as CauseV1Campaign;
}

test("Cause v1 detail helpers stay truthful for an empty live ledger", () => {
  const campaign = emptyCampaign();
  assert.equal(causeV1ProgressPercent("0", "100"), 0);
  assert.equal(causeV1ProgressPercent("0", "0"), 0);
  assert.deepEqual(causeV1RatingTotals(campaign), { count: 0, sum: 0 });
  assert.equal(causeV1RatingAverage(0, 0), null);
  assert.equal(causeV1StatusLabel(campaign), "Funding");
  assert.equal(causeV1IsFinished(campaign), false);
});

test("Cause v1 closed states expose Reviews and preserve the actual status", () => {
  const campaign = { ...emptyCampaign("Released"), paused: true };
  assert.equal(causeV1IsFinished(campaign), true);
  assert.equal(causeV1StatusLabel(campaign), "Released");
  assert.equal(causeV1StatusLabel({ ...emptyCampaign(), paused: true }), "Paused");
  assert.equal(causeV1StatusLabel(emptyCampaign("Refundable")), "Refunds open");
});

test("Cause v1 route keeps rate and report return intents with the canonical detail URL", () => {
  assert.equal(causeV1DetailPath("21", { tab: "proof", rate: "1" }), "/cause/v1-21?tab=proof&rate=1");
  assert.equal(causeV1DetailPath("21", { report: "1" }), "/cause/v1-21?report=1");
});

test("Cause v1 donations use the explicit alias and leave legacy numeric donate URLs alone", () => {
  assert.equal(causeV1DonationPath("21"), "/cause/v1-21/donate");
  assert.equal(causeV1DonationPath("21", "review", { amount: "5.00" }), "/cause/v1-21/donate/review?amount=5.00");
  assert.equal(causeV1DonationPath("21", "success", { tx: "a".repeat(64) }), `/cause/v1-21/donate/success?tx=${"a".repeat(64)}`);
  const screen = readFileSync(new URL("../components/screens/CauseV1DetailScreen.tsx", import.meta.url), "utf8");
  const legacyRoute = readFileSync(new URL("../app/donate/[id]/(amount)/page.tsx", import.meta.url), "utf8");
  // Cause v1 takes no new donations (2 Dec 2026): its button opens today's causes. A donation still waiting keeps its page.
  assert.doesNotMatch(screen, /causeV1DonationPath\(campaign\.id\)/);
  assert.match(screen, /onClick=\{\(\) => router\.push\("\/causes"\)\}/);
  assert.match(screen, /router\.replace\(causeV1DonationPath\(campaign\.id, "success", \{ tx: result\.pending\.transactionHash \}\)\)/);
  assert.match(legacyRoute, /PrototypeDonationScreen/);
  assert.doesNotMatch(legacyRoute, /CauseV1DonationScreen/);
});

test("rating comments stay bounded and owner-bound until confirmation", () => {
  const actions = readFileSync(new URL("../app/cause-v1-actions.ts", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/CauseV1DetailScreen.tsx", import.meta.url), "utf8");
  assert.match(actions, /commentValue\.trim\(\)\.length > 280/);
  assert.match(actions, /payload: \{ kind: "cause_v1_rate"[^\n]+comment: comment \|\| null, authorUsername/);
  assert.match(actions, /operationPayload = \{ kind: "cause_v1_rate"[\s\S]{0,180}comment: normalizedComment, authorUsername/);
  assert.match(actions, /Rating confirmed on Stellar; review still syncing/);
  assert.match(screen, /maxLength=\{280\}/);
  assert.match(screen, /causeV1PrepareRating\(campaign\.id, ratingStars, ratingComment\)/);
  assert.match(screen, /if \(result\.ok && result\.status === "received" && result\.reportId\) setSent\(true\)/);
  assert.match(screen, /form\.append\("evidence", file, file\.name\)/);
  assert.match(screen, /credentials: "same-origin"/);
});
