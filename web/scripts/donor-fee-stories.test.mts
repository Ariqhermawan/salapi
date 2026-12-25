import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { FEE_STORY_COPY, feeStoryCopy } from "../lib/i18n/fee-stories.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";
import { ORGANIZER_TIP_COPY } from "../lib/i18n/organizer-tip.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const info = read("../components/cause/DonorFeeInfo.tsx"), story = read("../components/screens/PrototypeFeeStory.tsx");

// Owner decision, 19-20 Dec 2026 (canvas "Donate fee stories"): each fee row's i opens its own story, from slide 1.
test("each fee row opens its own doodle story, in the approved order", () => {
  const block = (key: string, next: string) => info.slice(info.indexOf(`key === "${key}"`), next ? info.indexOf(next) : undefined);
  const arts = (text: string) => [...text.matchAll(/slide\("([a-z\d-]+)"/g)].map(match => match[1]);
  assert.deepEqual(arts(block("organizer", 'key === "platform"')), ["work", "share", "tip", "inspire"]);
  assert.deepEqual(arts(block("platform", "const route")), ["team", "network-fee", "open-books"]);
  assert.deepEqual(arts(info.slice(info.indexOf("const route"))), ["split-v5", "delivered", "difference", "refund"]);
  for (const art of ["work", "share", "tip", "inspire", "team", "network-fee", "open-books", "split-v5", "delivered", "difference", "refund"])
    assert.ok(existsSync(new URL(`../public/prototype-fee-story/story-${art}.png`, import.meta.url)), art);
  // A Cause v5 has photos and no Updates, so its story promises none.
  assert.match(info, /if \(v5\) \{[^]*?slides\[2\] = \{ \.\.\.slides\[2\], body: v5\("Photos of what the money bought are posted on the cause page,/);
  // Every story starts at its first slide: no start index into one shared story any more.
  assert.match(info, /<PrototypeFeeStory key=\{shown\} slides=\{story\.slides\} ariaLabel=\{story\.title\} onDone=\{onClose\} \/>/);
  assert.doesNotMatch(info, /start=/);
});

test("the cause story's second slide follows the payout route", () => {
  assert.match(info, /inStages === undefined \? f\("It becomes what the cause needs/);
  assert.match(info, /: inStages \? f\("The organizer gets it in stages/);
  assert.match(info, /: f\("The family's part goes straight to them/);
});

test("every story phrase is in Tagalog, Indonesian and Vietnamese, and the facts match the contract", () => {
  for (const [phrase, row] of Object.entries(FEE_STORY_COPY)) {
    assert.equal(row.length, 3, phrase);
    for (const text of row) assert.ok(text.trim().length > 0, phrase);
    assert.ok(info.includes(`f("${phrase}")`) || story.includes(`c("${phrase}"`), `unused phrase: ${phrase}`);
  }
  assert.equal(feeStoryCopy("en")("Nothing hidden"), "Nothing hidden");
  assert.equal(feeStoryCopy("id")("Nothing hidden"), "Tidak ada yang disembunyikan");
  assert.equal(feeStoryCopy("id")("Slide {n} of {total}", { n: 2, total: 4 }), "Slide 2 dari 4");
  const contract = read("../../contracts/cause-campaign-v2/src/lib.rs");
  assert.match(contract, /const FEE_BPS: u32 = 100;/); // Salapi 1% and Disaster Vault 1%
  assert.match(contract, /const MAX_ORGANIZER_FEE_BPS: u32 = 500;/); // "at most 5%"
});

// Ariq, 25 Dec 2026: "the disaster vault is still there, it should be gone, because Salapi's fee is 2%". The older causes'
// contracts and the first tip router send half of the 2% to the disaster aid fund, so only the platform story names it.
test("no donor, tipper or organizer screen says \"Disaster relief\": one Salapi fee of 2%, whose story says where each half goes", () => {
  // Left on purpose: the closed v1 and D4 screens.
  const left = ["CampaignScreen.tsx", "CauseV1DonationScreen.tsx"];
  const root = new URL("../components/", import.meta.url);
  const said = (readdirSync(root, { recursive: true }) as string[]).filter(path => path.endsWith(".tsx"))
    // A text between tags, or the phrase of a dictionary call. The category "Disaster relief" is an entry of a list, never one of these.
    .filter(path => /(>|\b[a-z]{1,2}\(")[^"<>{}]*disaster relief/i.test(readFileSync(new URL(path.replaceAll("\\", "/"), root), "utf8")))
    .map(path => path.split(/[\\/]/).at(-1)!).sort();
  assert.deepEqual(said, left);
  for (const phrase of [FEE_STORY_COPY, ORGANIZER_TIP_COPY, ORGANIZER_PROFILE_COPY].flatMap(copy => Object.keys(copy)))
    assert.doesNotMatch(phrase, /disaster relief|(?<![\d.])1%/i, phrase);
  for (const receipt of ["TransferActivityDetail.tsx", "TipScreen.tsx", "CauseV2DonationScreen.tsx"])
    assert.doesNotMatch(read(`../components/screens/${receipt}`), /"disasterVault"|tile-vault/, receipt);
  for (const phrase of Object.keys(FEE_STORY_COPY).filter(text => text.startsWith("Half pays")))
    assert.match(phrase, /the other half goes to Salapi's disaster aid fund\. (Its|The tip) contract fixed that/);
});
