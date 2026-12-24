import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { FEE_STORY_COPY, feeStoryCopy } from "../lib/i18n/fee-stories.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const info = read("../components/cause/DonorFeeInfo.tsx"), story = read("../components/screens/PrototypeFeeStory.tsx");

// Owner decision, 19-20 Dec 2026 (canvas "Donate fee stories"): each fee row's i opens its own story, from slide 1.
test("each fee row opens its own doodle story, in the approved order", () => {
  const block = (key: string, next: string) => info.slice(info.indexOf(`key === "${key}"`), next ? info.indexOf(next) : undefined);
  const arts = (text: string) => [...text.matchAll(/slide\("([a-z-]+)"/g)].map(match => match[1]);
  assert.deepEqual(arts(block("organizer", 'key === "platform"')), ["work", "share", "tip", "inspire"]);
  assert.deepEqual(arts(block("platform", "const route")), ["team", "network-fee", "open-books"]);
  assert.deepEqual(arts(info.slice(info.indexOf("const route"))), ["split", "delivered", "difference", "refund"]);
  for (const art of ["work", "share", "tip", "inspire", "team", "network-fee", "open-books", "split", "delivered", "difference", "refund"])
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
