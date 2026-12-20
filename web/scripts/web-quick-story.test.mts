import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";
import { localizeSeedCampaign, SEED_CAUSE_CONTENT } from "../lib/i18n/cause-seed-content.ts";
import { localizeQuickStory, quickStoryFeeBps, quickStoryFrom, readQuickStory, storyParagraphs } from "../lib/web-quick-story.ts";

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
    if (path === "/api/public/cause-campaign-v3/14") return answer({ campaign: { title: "Lamps for our lane", config: { organizerFeeBps: 200 }, metadataUri: "https://salapi.app/api/public/cause-campaign-v3/metadata/abc-123" } });
    if (path === "/api/public/cause-campaign-v3/15") return answer({ campaign: { metadataUri: "https://evil.example/api/public/cause-campaign-v2/metadata/x" } });
    if (path === "/api/public/cause-campaign-v3/metadata/abc-123") return answer({ story: "Lamps for the lane." });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await readQuickStory("v3-14"), { story: "Lamps for the lane.", beneficiary: null, title: "Lamps for our lane", organizerFeeBps: 200 });
    assert.equal(await readQuickStory("v3-15"), null, "another namespace's metadata path is not followed");
    assert.equal(await readQuickStory("v9-1"), null);
    await readQuickStory("v3-14");
    assert.deepEqual(asked, ["/api/public/cause-campaign-v3/14", "/api/public/cause-campaign-v3/metadata/abc-123", "/api/public/cause-campaign-v3/15"],
      "read once per page load");
  } finally { globalThis.fetch = real; }
});

// K3 (Ariq, 20 Dec 2026): Raised by / Goes to shows the fee the cause was made with, only a whole 0 to 500 bps.
test("the organizer fee is read as the contract stores it, 0 to 5% in basis points, else not shown", () => {
  assert.equal(quickStoryFeeBps(0), 0);
  assert.equal(quickStoryFeeBps(250), 250);
  assert.equal(quickStoryFeeBps(500), 500);
  for (const bad of [501, -50, 1.5, "200", null, undefined]) assert.equal(quickStoryFeeBps(bad), null, String(bad));
});

// C18 (tester, 19 Dec 2026): Read full story showed the chain metadata, so the haze showcase v3-6 told Guiuan's storm
// story with Goes to "60 families in our coastal barangay", and a seeded cause read English in tl, id and vi. The popup
// now shows the story /cause/<id> shows, from the same text (localizeSeedCampaign on the cause page).
test("Read full story shows the cause page's own story in every language; an organizer's cause keeps its text", () => {
  const page = (id: string, title: string, story: string, locale: string) =>
    localizeSeedCampaign(id, { title, summary: "s", stages: [] }, { place: "p", story }, locale).display!.story;
  const recipient = { kind: "Community", name: "60 families in our coastal barangay", about: "I teach grade four." };
  const guiuan = DISASTER_SHOWCASES.find(item => item.routeId === "v3-6")!;
  const storm = { title: guiuan.chainTitle, story: "The storm story on chain.", beneficiary: recipient };
  for (const locale of ["en", "id"]) {
    const shown = localizeQuickStory("v3-6", storm, locale);
    assert.deepEqual(shown, { story: page("v3-6", guiuan.chainTitle, storm.story, locale), beneficiary: null }, locale);
    assert.equal(shown.story, guiuan.text[locale as "en" | "id"].story);
  }
  const lombok = SEED_CAUSE_CONTENT["lombok-solar-lamps"];
  const lamps = { title: lombok.en.title, story: lombok.en.story, beneficiary: recipient };
  assert.deepEqual(localizeQuickStory("v3-1", lamps, "vi"), { story: lombok.vi.story, beneficiary: null });
  assert.equal(localizeQuickStory("v3-1", lamps, "vi").story, page("v3-1", lamps.title, lamps.story, "vi"));
  // English reads the seeded cause as published, as its page does; an organizer's own cause is never replaced.
  assert.deepEqual(localizeQuickStory("v3-1", lamps, "en"), lamps);
  const own = { title: "Roof for our chapel", story: "Our own words.", beneficiary: recipient };
  assert.deepEqual(localizeQuickStory("v3-6", own, "id"), own);
  // Every popup (Home hero, This week, Causes web and the welcome) reads its story through this one component.
  assert.match(readFileSync(new URL("../components/web/WebQuickStory.tsx", import.meta.url), "utf8"),
    /read\.story \? localizeQuickStory\(cause\.id, read\.story, locale\) : null;/);
});
