import assert from "node:assert/strict";
import { test } from "node:test";
import { quickStoryFrom, readQuickStory, storyParagraphs } from "../lib/web-quick-story.ts";

// Quick donate's story mode (Galeri v2.6): the story and recipient come from the metadata a cause committed on Stellar.
test("the story and its recipient are read as plain text; a recipient without a name is left out", () => {
  const story = quickStoryFrom({ story: "  First.\n\nTimeline: two weeks.  ", summary: "Short",
    beneficiary: { kind: "Community", name: "Commuters of Purok 4", about: "Purok leader for three years.", links: "" } });
  assert.deepEqual(story, { story: "First.\n\nTimeline: two weeks.", beneficiary: { kind: "Community", name: "Commuters of Purok 4", about: "Purok leader for three years." } });
  assert.deepEqual(quickStoryFrom({ summary: "Only the summary", beneficiary: { kind: "Person", name: 7 } }), { story: "Only the summary", beneficiary: null });
  assert.equal(quickStoryFrom({ story: 5 }), null);
  assert.equal(quickStoryFrom(null), null);
});

test("paragraphs split on blank lines; a short label before a colon is set apart", () => {
  assert.deepEqual(storyParagraphs("Our stop has no roof.\n\nTimeline: the welder starts within a week.\n \nProof: receipts and photos."), [
    { label: null, text: "Our stop has no roof." },
    { label: "Timeline", text: "the welder starts within a week." },
    { label: "Proof", text: "receipts and photos." },
  ]);
  assert.deepEqual(storyParagraphs("The costs: steel posts $980, roofing $640."), [{ label: "The costs", text: "steel posts $980, roofing $640." }]);
  assert.deepEqual(storyParagraphs("lowercase: not a label"), [{ label: null, text: "lowercase: not a label" }]);
});

test("the metadata link is followed only on this site's own path for the cause's namespace", async () => {
  const asked: string[] = [];
  const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const real = globalThis.fetch;
  globalThis.fetch = (async (path: string) => {
    asked.push(path);
    if (path === "/api/public/cause-campaign-v3/14") return answer({ campaign: { metadataUri: "https://salapi.app/api/public/cause-campaign-v3/metadata/abc-123" } });
    if (path === "/api/public/cause-campaign-v3/15") return answer({ campaign: { metadataUri: "https://evil.example/api/public/cause-campaign-v2/metadata/x" } });
    if (path === "/api/public/cause-campaign-v3/metadata/abc-123") return answer({ story: "Lamps for the lane." });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await readQuickStory("v3-14"), { story: "Lamps for the lane.", beneficiary: null });
    assert.equal(await readQuickStory("v3-15"), null, "another namespace's metadata path is not followed");
    assert.equal(await readQuickStory("v9-1"), null);
    await readQuickStory("v3-14");
    assert.deepEqual(asked, ["/api/public/cause-campaign-v3/14", "/api/public/cause-campaign-v3/metadata/abc-123", "/api/public/cause-campaign-v3/15"],
      "read once per page load");
  } finally { globalThis.fetch = real; }
});
