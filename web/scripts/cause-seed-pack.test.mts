import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { CAUSE_CATEGORIES } from "../lib/donate-catalog.ts";
import { textBytes } from "../lib/text-bytes.ts";
import { ONE_TIME_STAGE_TITLE, SEED_LIMITS, SEED_PHOTO_MAX_BYTES, byteLength, causeDraftForm, causeImageFiles, causeSummaryText, usd, validateCause, validateCausePack,
  wordCount, type CausePack, type SeedCause } from "./seed/cause-pack.ts";

const pack = JSON.parse(readFileSync(new URL("./seed/causes.json", import.meta.url), "utf8")) as CausePack;
const clone = (cause: SeedCause): SeedCause => structuredClone(cause);
const oneTime = () => clone(pack.causes.find(cause => !cause.recurring)!);
const recurring = () => clone(pack.causes.find(cause => cause.recurring)!);

test("the seed pack passes every pack and cause rule", () => {
  assert.deepEqual(validateCausePack(pack), []);
  assert.equal(pack.causes.length, 24);
});

test("each create-wizard category holds exactly two causes, and the wizard and draft validator list the same categories", () => {
  for (const category of CAUSE_CATEGORIES) assert.equal(pack.causes.filter(cause => cause.category === category).length, 2, category);
  assert.equal(new Set(pack.causes.map(cause => cause.category)).size, 12);
  const drafts = readFileSync(new URL("../lib/server/causeV1Drafts.ts", import.meta.url), "utf8");
  const wizard = readFileSync(new URL("../components/screens/PrototypeCreateCauseScreen.tsx", import.meta.url), "utf8");
  for (const category of CAUSE_CATEGORIES) {
    assert.ok(drafts.includes(`"${category}"`), `draft validator accepts ${category}`);
    assert.ok(wizard.includes(`"${category}"`), `wizard offers ${category}`);
  }
});

test("titles are unique, short and fictional-safe; stories open with their one-line summary", () => {
  assert.equal(new Set(pack.causes.map(cause => cause.title.toLowerCase())).size, pack.causes.length);
  for (const cause of pack.causes) {
    assert.ok(cause.title.length <= 60 && byteLength(cause.title) <= 90, cause.title);
    const words = wordCount(cause.story);
    assert.ok(words >= 120 && words <= 220, `${cause.slug} has ${words} words`);
    assert.ok(cause.story.startsWith(cause.summary) && !cause.summary.includes("\n"), cause.slug);
    assert.ok(cause.story.length <= 1500, cause.slug);
    const onChain = causeSummaryText(cause.story);
    assert.ok(byteLength(onChain) >= 40 && byteLength(onChain) <= 280, cause.slug);
  }
});

test("no disclosure line or appended text: the story the pipeline receives is the pack story", () => {
  const raw = JSON.stringify(pack);
  assert.doesNotMatch(raw, /disclosure|not a real fundraiser|Example cause on Stellar/i);
  for (const cause of pack.causes) assert.equal(causeDraftForm(cause, { payout: "imam", launchAt: new Date() }).story, cause.story);
});

test("money adds up: budgets and stages equal the goal, every amount appears in the story, limits hold", () => {
  for (const cause of pack.causes) {
    assert.equal(cause.budget.reduce((sum, line) => sum + line.cents, 0), cause.goalCents, cause.slug);
    for (const line of cause.budget) assert.ok(cause.story.includes(usd(line.cents)), `${cause.slug} shows ${usd(line.cents)}`);
    assert.ok(cause.goalCents >= 15_000 && cause.goalCents <= 600_000, cause.slug);
    assert.ok(cause.fundingDays >= 14 && cause.fundingDays <= 45, cause.slug);
    assert.ok(cause.organizerFeeBps >= 0 && cause.organizerFeeBps <= 500 && cause.organizerFeeBps % 50 === 0, cause.slug);
    if (cause.recurring) {
      const stages = cause.stages!;
      assert.ok(stages.length >= 2 && stages.length <= 3, cause.slug);
      assert.equal(stages.reduce((sum, stage) => sum + stage.amountCents, 0), cause.goalCents, cause.slug);
      stages.forEach((stage, index) => {
        assert.ok(stage.dueDays > cause.fundingDays && (index === 0 || stage.dueDays >= stages[index - 1].dueDays), `${cause.slug} stage ${index + 1}`);
        assert.ok(byteLength(stage.title) <= 40, stage.title);
      });
    } else assert.equal(cause.stages, undefined, cause.slug);
  }
  const count = pack.causes.filter(cause => cause.recurring).length;
  assert.ok(count >= 4 && count <= 6, `${count} recurring causes`);
});

test("no links and nothing that looks like a URL or domain anywhere in the pack", () => {
  for (const cause of pack.causes) assert.equal(cause.links, "");
  assert.doesNotMatch(JSON.stringify(pack), /https?:\/\/|www\.|\.(com|org|net|io|app)\b/i);
});

test("settings are mostly Indonesia, with the Philippines and Vietnam; beneficiaries use wizard kinds", () => {
  const count = (country: string) => pack.causes.filter(cause => cause.country === country).length;
  assert.ok(count("ID") > count("PH") && count("ID") > count("VN") && count("PH") > 0 && count("VN") > 0);
  for (const cause of pack.causes) {
    assert.ok(["Person", "Organization", "Community"].includes(cause.beneficiary.kind), cause.slug);
    assert.ok(cause.location.length >= 2 && cause.location.length <= 60, cause.slug);
    assert.ok(cause.beneficiary.about.length <= 400 && cause.beneficiary.name.length <= 80, cause.slug);
  }
});

test("the validator rejects each kind of broken cause", () => {
  const broken: Array<[string, (cause: SeedCause) => void, RegExp]> = [
    ["long title", cause => { cause.title = "x".repeat(61); }, /title must be 3-60/],
    ["unknown category", cause => { cause.category = "Sports"; }, /not a create-wizard category/],
    ["budget mismatch", cause => { cause.budget[0].cents += 100; }, /budget adds up/],
    ["goal out of range", cause => { cause.goalCents = 700_000; }, /goal must be/],
    ["fee step", cause => { cause.organizerFeeBps = 125; }, /0.5% steps/],
    ["short funding", cause => { cause.fundingDays = 7; }, /14-45 days/],
    ["invented link", cause => { cause.links = "https://example.org"; }, /links must stay empty/],
    ["url in story", cause => { cause.story = cause.story.replace("Proof:", "Proof at www.example.org:"); }, /looks like a URL/],
    ["short story", cause => { cause.story = cause.summary; }, /120-220 words/],
    ["drawn covers", cause => { Object.assign(cause, { images: ["covers/x-1.webp", "covers/x-2.webp", "covers/x-3.webp"] }); }, /drawn covers are gone/],
    ["no photos", cause => { Reflect.deleteProperty(cause, "photos"); }, /photos must be/],
    ["wrong photo order", cause => { cause.photos = [...cause.photos].reverse(); }, /photos must be/],
    ["wrong photo name", cause => { cause.photos = [1, 2, 3].map(n => ({ file: `photos/x-${n}.jpg`, alt: "A long enough alt text for a photo of the scene. AI concept scene." })); }, /photos must be/],
    ["photo without alt", cause => { cause.photos = [1, 2, 3].map(n => ({ file: `photos/${cause.slug}-${n}.jpg`, alt: "short" })); }, /needs alt text/],
    ["stages on one-time", cause => { cause.stages = [{ title: "Extra", amountCents: cause.goalCents, dueDays: 60 }]; }, /one-time cause has no stages/],
  ];
  for (const [label, change, expected] of broken) {
    const cause = oneTime(); change(cause);
    assert.match(validateCause(cause).join("\n"), expected, label);
  }
  const staged = recurring();
  staged.stages![0].amountCents += 100;
  assert.match(validateCause(staged).join("\n"), /stages add up/);
  const early = recurring();
  early.stages![0].dueDays = early.fundingDays;
  assert.match(validateCause(early).join("\n"), /due after funding ends/);
  const duplicate: CausePack = { ...pack, causes: [...pack.causes.slice(0, 23), { ...clone(pack.causes[0]), slug: "copy" }] };
  assert.match(validateCausePack(duplicate).join("\n"), /duplicate title/);
});

test("causeDraftForm builds the wizard's formForSave shape for one-time and recurring causes", () => {
  const launchAt = new Date("2026-12-10T08:30:45.000Z");
  const single = causeDraftForm(oneTime(), { payout: "imam", launchAt });
  assert.deepEqual(Object.keys(single).sort(), ["about", "beneficiaryKind", "beneficiaryName", "category", "fundingDeadline", "goalCents", "links",
    "location", "organizerFeeBps", "payout", "recurring", "stages", "story", "title"]);
  assert.deepEqual(single.stages, [{ title: ONE_TIME_STAGE_TITLE, amountCents: single.goalCents, dueAt: "" }]);
  assert.equal(single.fundingDeadline, new Date(launchAt.getTime() + oneTime().fundingDays * 86_400_000).toISOString().replace(":45.000Z", ":00.000Z"));
  const staged = recurring();
  const form = causeDraftForm(staged, { payout: "imam", launchAt });
  assert.equal(form.recurring, true);
  form.stages.forEach((stage, index) => {
    assert.equal(stage.amountCents, staged.stages![index].amountCents);
    assert.match(stage.dueAt, /T12:00:00\.000Z$/);
  });
  assert.throws(() => causeDraftForm(staged, { payout: "Not A Username", launchAt }), /registered Salapi username/);
});

test("every cause carries three 1500x1000 JPEG Gemini photos (≤ 400 KB) with alt text, which the app's upload rules accept", async () => {
  const files = new Set<string>();
  for (const cause of pack.causes) {
    assert.equal(cause.photos.length, SEED_LIMITS.imagesPerCause, cause.slug);
    assert.equal("images" in cause, false, `${cause.slug} has no drawn covers`);
    assert.deepEqual(causeImageFiles(cause), [1, 2, 3].map(n => `photos/${cause.slug}-${n}.jpg`), "the photos, cover first");
    for (const photo of cause.photos) {
      const bytes = readFileSync(new URL(`./seed/${photo.file}`, import.meta.url));
      const meta = await sharp(bytes).metadata();
      assert.equal(meta.format, "jpeg", photo.file);
      assert.equal(meta.width, 1500, photo.file);
      assert.equal(meta.height, 1000, photo.file);
      assert.ok(bytes.byteLength > 50_000 && bytes.byteLength <= SEED_PHOTO_MAX_BYTES, photo.file);
      assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], "JPEG signature the media finalize step checks");
      assert.match(photo.alt, / AI concept scene\.$/);
      const hash = createHash("sha256").update(bytes).digest("hex");
      assert.ok(!files.has(hash), `${photo.file} is not another cause's photo`);
      files.add(hash);
    }
  }
});

test("Create and Edit measure a title as Stellar does, in bytes", () => {
  const vietnamese = "Sách truyện và góc đọc sách cho trẻ em vùng cao ở huyện Mù Cang Chải, tỉnh Yên Bái";
  assert.equal(vietnamese.length, 82);
  assert.ok(textBytes(vietnamese) > 90, "inside the character count, refused by the contract");
  assert.equal(textBytes("Solar lamps"), 11);
  for (const screen of ["PrototypeCreateCauseScreen", "CauseV2EditScreen"])
    assert.match(readFileSync(new URL(`../components/screens/${screen}.tsx`, import.meta.url), "utf8"), /import \{ textBytes \} from "@\/lib\/text-bytes"/, screen);
  const create = readFileSync(new URL("../components/screens/PrototypeCreateCauseScreen.tsx", import.meta.url), "utf8");
  assert.match(create, /\(!validTitle \|\| titleTooLong\) && "create-title"/);
  assert.match(create, /tooLong = textBytes\(title\) > STAGE_TITLE_MAX/);
});
