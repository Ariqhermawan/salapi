// The seeded example causes read in the viewer's language (lib/i18n/cause-seed-content.ts): authored text for the
// deployment and campaign ids the seed runs created, applied only while the on-chain English title is the seeded one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localizeSeedCampaign, localizeSeedCause, SEED_CAUSE_CONTENT, SEED_CAUSE_CONTRACTS, seedCauseText, seedCauseTitle }
  from "../lib/i18n/cause-seed-content.ts";
import { contextTitle, purposeName } from "../lib/activity-receipt.ts";
import { causeNoticeRow } from "../lib/inbox.ts";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";

type SeedCause = { slug: string; title: string; summary: string; story: string; location: string; stages?: Array<{ title: string }> };
const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as { causes: SeedCause[] };
const LOCALES = ["en", "tl", "id", "vi"] as const;
const TRANSLATED = ["tl", "id", "vi"] as const;
const CIANJUR = "Morning porridge and eggs for 45 toddlers in Cianjur";

/** Every run of digits, separators dropped ("$1,450" → "1450"), sorted: the numbers a text states. */
const digits = (text: string) => (text.match(/\d[\d,.]*\d|\d/g) ?? []).map(run => run.replace(/[,.]/g, "")).sort();

test("the seed contracts are the pinned Cause v2 (XLM), v3 and v4 (USDC) deployments", () => {
  const stellar = readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8");
  assert.match(stellar, new RegExp(`causeCampaignV2: "${SEED_CAUSE_CONTRACTS.v2}"`));
  assert.match(stellar, new RegExp(`causeCampaignV3Usdc: "${SEED_CAUSE_CONTRACTS.v3}"`));
  assert.match(stellar, new RegExp(`causeCampaignV4Usdc: "${SEED_CAUSE_CONTRACTS.v4}"`));
});

// Cause v4's first cause was written in the app, not in the pack; its English here is what the chain and its page hold.
const OFF_PACK = "garut-school-garden";

test("every seeded cause has all four languages, and its English is the pack's text exactly", () => {
  const slugs = Object.keys(SEED_CAUSE_CONTENT);
  assert.equal(slugs.length, 14);
  for (const slug of slugs) {
    const source = slug === OFF_PACK ? SEED_CAUSE_CONTENT[OFF_PACK].en : pack.causes.find(cause => cause.slug === slug);
    assert.ok(source, `${slug} is in scripts/seed/causes.json`);
    const content = SEED_CAUSE_CONTENT[slug as keyof typeof SEED_CAUSE_CONTENT];
    assert.deepEqual(Object.keys(content).sort(), [...LOCALES].sort(), slug);
    assert.deepEqual({ ...content.en, stages: [...content.en.stages] }, { title: source.title, summary: source.summary, story: source.story,
      location: source.location, stages: ((source as SeedCause).stages ?? []).map(stage => stage.title) }, slug);
    for (const locale of TRANSLATED) {
      const text = content[locale];
      for (const field of ["title", "summary", "story", "location"] as const) assert.ok(text[field].trim(), `${slug} ${locale} ${field}`);
      assert.equal(text.stages.length, content.en.stages.length, `${slug} ${locale} stages`);
      assert.ok(text.story.startsWith(text.summary), `${slug} ${locale}: the story opens with the summary, as in English`);
      assert.equal(text.story.split("\n\n").length, content.en.story.split("\n\n").length, `${slug} ${locale} paragraphs`);
      assert.ok(text.title.length <= 90 && text.location.length <= 60, `${slug} ${locale} fits the card`);
      assert.notEqual(text.title, content.en.title, `${slug} ${locale} title is translated`);
    }
  }
});

test("an example cause's budget lines read in the viewer's language, with the same quantity and price", () => {
  const lines = [["v4-2", ["Pack: masks, eye drops, water", "Transport from Pontianak"]], ["v4-3", ["Pack: tarp, family kit, water"]]] as const;
  for (const [routeId, items] of lines) for (const locale of LOCALES) {
    const title = DISASTER_SHOWCASES.find(item => item.routeId === routeId)!.chainTitle;
    const { display } = localizeSeedCampaign(routeId, { title, summary: "", stages: [] },
      { place: "", budget: [...items, "Something else"].map(item => ({ item, qty: 60, unitCents: 1500 })) }, locale);
    display!.budget!.forEach((line, index) => {
      assert.equal(line.item === items[index], locale === "en" && index < items.length, `${routeId} ${locale} ${line.item}`);
      assert.deepEqual([line.qty, line.unitCents], [60, 1500]);
    });
    assert.equal(display!.budget!.at(-1)!.item, "Something else", "a line nobody translated stays as written");
  }
});

test("the numbers in every translation are exactly the English ones", () => {
  for (const [slug, content] of Object.entries(SEED_CAUSE_CONTENT)) {
    for (const locale of TRANSLATED) {
      for (const field of ["title", "summary", "story", "location"] as const)
        assert.deepEqual(digits(content[locale][field]), digits(content.en[field]), `${slug} ${locale} ${field}`);
      content.en.stages.forEach((stage, index) => assert.deepEqual(digits(content[locale].stages[index]), digits(stage), `${slug} ${locale} stage ${index}`));
    }
  }
});

test("a seeded cause reads in the viewer's language by route id or by contract and id; English keeps the chain text", () => {
  assert.equal(seedCauseTitle({ routeId: "v3-12" }, CIANJUR, "id"), "Sarapan bubur dan telur untuk 45 balita di Cianjur");
  assert.equal(seedCauseTitle({ contractId: SEED_CAUSE_CONTRACTS.v3, id: "15" }, CIANJUR, "id"), SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].id.title);
  // The XLM copies on Cause v2, including the unlisted ones a donor still opens from Activity.
  assert.equal(seedCauseTitle({ routeId: "v2-61" }, CIANJUR, "vi"), SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].vi.title);
  assert.equal(seedCauseTitle({ routeId: "v3-1" }, "Solar lamps for a dark village lane in Central Lombok", "tl"),
    SEED_CAUSE_CONTENT["lombok-solar-lamps"].tl.title);
  // The two that read in English until 22 Dec 2026: the clean-up's second copy, and the first Cause v4 cause.
  assert.equal(seedCauseTitle({ routeId: "v3-16" }, "Gloves, nets and a boat for our Saturday river clean-up", "id"),
    SEED_CAUSE_CONTENT["surabaya-river-cleanup"].id.title);
  for (const ref of [{ routeId: "v4-1" }, { contractId: SEED_CAUSE_CONTRACTS.v4, id: "1" }])
    assert.equal(seedCauseTitle(ref, "Seed packets for a school garden in Garut", "id"), "Benih sayur untuk kebun sekolah di Garut");
  for (const locale of ["en", undefined, "fr"]) assert.equal(seedCauseText({ routeId: "v3-12" }, CIANJUR, locale), null);
  // A stage title translates by its English text; anything else stays.
  const hue = seedCauseText({ routeId: "v3-4" }, "Physiotherapy for Minh to walk again after a road accident", "id")!;
  assert.equal(hue.stage("Month 2 sessions"), SEED_CAUSE_CONTENT["hue-physiotherapy"].id.stages[1]);
  assert.equal(hue.stage("Something else"), "Something else");
});

test("id reuse: a cause whose title is not the seeded one keeps its own text, as does any id or contract not seeded", () => {
  assert.equal(seedCauseTitle({ routeId: "v3-12" }, "Clean water for Sumba", "id"), "Clean water for Sumba");
  assert.equal(seedCauseText({ routeId: "v3-12" }, `${CIANJUR} `, "id"), null, "an exact match only");
  assert.equal(seedCauseTitle({ routeId: "v3-17" }, CIANJUR, "id"), CIANJUR, "an id no seed run created");
  assert.equal(seedCauseTitle({ routeId: "v4-2" }, SEED_CAUSE_CONTENT[OFF_PACK].en.title, "id"), SEED_CAUSE_CONTENT[OFF_PACK].en.title);
  assert.equal(seedCauseTitle({ routeId: "v2-18" }, "Sterilise and vaccinate 40 village dogs in Gianyar", "id"),
    "Sterilise and vaccinate 40 village dogs in Gianyar", "a seeded story without a translation yet");
  assert.equal(seedCauseTitle({ routeId: "v1-12" }, CIANJUR, "id"), CIANJUR, "Cause v1 holds no seeded cause");
  assert.equal(seedCauseTitle({ contractId: `C${"A".repeat(55)}`, id: "12" }, CIANJUR, "id"), CIANJUR, "another contract");
  assert.equal(seedCauseTitle({ contractId: SEED_CAUSE_CONTRACTS.v3, id: "r12" }, CIANJUR, "id"), CIANJUR, "a recurring D4 reference");
  const row = { title: "Clean water for Sumba", summary: "Pipes.", location: "Sumba" };
  assert.equal(localizeSeedCause({ routeId: "v3-12" }, row, "vi"), row);
  const campaign = { title: "Clean water for Sumba", summary: "Pipes.", stages: [{ title: "Delivery" }] };
  const display = { place: "Sumba", story: "Pipes for the school." };
  assert.deepEqual(localizeSeedCampaign("v3-12", campaign, display, "tl"), { campaign, display });
});

test("cause rows, pages, Activity, receipts and Notifications all read the same translation", () => {
  const text = SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].vi;
  const row = localizeSeedCause({ routeId: "v3-12" }, { title: CIANJUR, summary: "x", location: "Cianjur, West Java, Indonesia", place: "y" }, "vi");
  assert.deepEqual(row, { title: text.title, summary: text.summary, location: text.location, place: text.location });
  const page = localizeSeedCampaign("v3-12", { title: CIANJUR, summary: "x", stages: [{ title: "Delivery", amount: "1" }] },
    { place: "Cianjur", story: "x", coverSrc: "c" }, "vi");
  assert.equal(page.campaign.title, text.title);
  assert.equal(page.campaign.summary, text.summary);
  assert.deepEqual(page.campaign.stages, [{ title: "Delivery", amount: "1" }]);
  assert.deepEqual(page.display, { place: text.location, story: text.story, coverSrc: "c" });
  const context = { type: "campaign-donation" as const, contractId: SEED_CAUSE_CONTRACTS.v3, referenceId: "12", title: CIANJUR, causeVersion: 3 as const };
  assert.equal(contextTitle(context, "vi"), text.title);
  assert.equal(contextTitle(context, "en"), CIANJUR);
  const item = { id: "1:p", hash: "a".repeat(64), createdAt: new Date().toISOString(), direction: "sent", amountStroops: "10000000", counterparty: null,
    kind: "contract", context } as unknown as Parameters<typeof purposeName>[0];
  assert.equal(purposeName(item, "vi"), text.title);
  assert.equal(purposeName({ ...item, context: { ...context, title: "Another cause" } } as typeof item, "vi"), "Another cause");
  const notice = causeNoticeRow({ kind: "live", deployment: "v3", campaignId: "12", title: CIANJUR, at: new Date().toISOString() }, "id");
  assert.ok(notice.title.includes(SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].id.title), notice.title);
  assert.ok(!notice.title.includes(CIANJUR));
});
