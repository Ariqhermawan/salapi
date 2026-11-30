import test from "node:test";
import assert from "node:assert/strict";
import {
  causeProgressPercent,
  causeV2DraftIdFromMetadataUri,
  isActiveDisasterCause,
} from "../lib/cause-v2-disaster-feed.ts";

const activeCause = {
  category: "Disaster relief",
  state: "Funding",
  paused: false,
  unlisted: false,
  config: { fundingDeadline: "2000" },
};

test("featured response includes only a published, visible, active disaster cause", () => {
  assert.equal(isActiveDisasterCause(activeCause, 1000n), true);
  for (const candidate of [
    { ...activeCause, category: "Medical" },
    { ...activeCause, paused: true },
    { ...activeCause, unlisted: true },
    { ...activeCause, state: "Released" },
    { ...activeCause, config: { fundingDeadline: "1000" } },
  ]) assert.equal(isActiveDisasterCause(candidate, 1000n), false);
  assert.equal(isActiveDisasterCause({ ...activeCause, state: "InReview" }, 1000n), true);
});

test("metadata URI must be the canonical HTTPS v2 metadata route on this site", () => {
  const id = "ab0a22a3-446d-4f96-b17d-ced49abcaa83";
  assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v2/metadata/${id}`, "https://salapi.app"), id);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://outside.example/api/public/cause-campaign-v2/metadata/${id}`, "https://salapi.app"), null);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v2/metadata/${id}?next=x`, "https://salapi.app"), null);
  assert.equal(causeV2DraftIdFromMetadataUri(`ipfs://cause/${id}`, "https://salapi.app"), null);
});

test("funding progress uses integer arithmetic and stays within the progress-bar bounds", () => {
  assert.equal(causeProgressPercent("1", "4"), 25);
  assert.equal(causeProgressPercent("8", "4"), 100);
  assert.equal(causeProgressPercent("0", "4"), 0);
  assert.equal(causeProgressPercent("-1", "4"), 0);
  assert.equal(causeProgressPercent("bad", "4"), 0);
});
