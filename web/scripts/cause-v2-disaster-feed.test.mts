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

test("metadata URI must be the canonical HTTPS v2/v3/v4 metadata route on this site, and names its namespace", () => {
  const id = "ab0a22a3-446d-4f96-b17d-ced49abcaa83";
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v2/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v2", draftId: id });
  // A USDC cause commits its metadata under the v3 namespace; the caller compares it with its deployment's namespace.
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v3/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v3", draftId: id });
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v4/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v4", draftId: id });
  for (const other of ["cause-campaign-v1", "cause-campaign-v5", "cause-campaign-v2/x"])
    assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/${other}/metadata/${id}`, "https://salapi.app"), null, other);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v3/metadata/not-a-uuid`, "https://salapi.app"), null);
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
