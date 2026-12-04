import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { causeSummaryExcerpt, causeV2StoryText } from "../lib/cause-v2-view.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

/** Create's on-chain summary (`summaryText` in app/cause-v1-actions.ts, `causeV2SummaryText` for edits). */
function derivedSummary(story: string) {
  let value = Buffer.from(story, "utf8").subarray(0, 280).toString("utf8").replace(/�+$/g, "").trim();
  if (bytes(value) < 40) value = story;
  return value;
}

// The two summaries v2-53 (Huế) and v2-42 (Garut) carry on Testnet, as the cause page showed them on 4 Dec 2026.
const HUE = "Minh is a 34-year-old delivery rider in Huế who broke his left leg and hip when a truck clipped his motorbike in September. The surgery is done and paid for, but the doctors say he needs three months of physiotherapy, three sessions a week, to walk without crutches and go back";
const GARUT = "The river behind our neighbourhood in Garut rose in a single night and left ankle-deep mud inside 40 houses. Nobody was hurt, but floors, wells and kitchen gear are covered in silt, and families are sleeping at relatives' homes until they can clean. I am the secretary of our RW,";

// One story per app language, each longer than the 280-byte summary, so Create cuts every one of them.
const STORIES = {
  en: `${HUE} to work. I teach English at a language centre in Huế and Minh has been my neighbour for six years.`,
  id: "Sungai di belakang kampung kami di Garut meluap dalam satu malam dan meninggalkan lumpur setinggi mata kaki di dalam 40 rumah. Tidak ada korban, tetapi lantai, sumur dan alat dapur tertutup lumpur, dan banyak keluarga menumpang di rumah saudara sampai rumahnya bisa dibersihkan. Saya sekretaris RW kami.",
  tl: "Si Lola Remy ay pitumpu't dalawang taong gulang at nakatira sa isang maliit na bahay sa tabi ng ilog sa Marikina. Nasira ng baha noong Oktubre ang bubong at ang kanyang kusina, kaya ngayon ay nakikitulog siya sa kapitbahay tuwing umuulan nang malakas. Kailangan namin ng yero, kahoy at pako para maayos ito bago ang tag-ulan.",
  vi: "Bà Lan năm nay bảy mươi hai tuổi, sống một mình trong căn nhà nhỏ cạnh sông Hương ở Huế. Trận lũ tháng Mười đã làm sập mái bếp và cuốn trôi gần hết đồ đạc trong nhà, nên mỗi khi trời mưa to bà phải sang ngủ nhờ nhà hàng xóm. Chúng tôi cần tôn, gỗ và đinh để sửa lại mái nhà trước mùa mưa năm sau.",
};

test("the cause page shows the published story alone, never its on-chain summary above it", () => {
  for (const [language, story] of Object.entries(STORIES)) {
    const summary = derivedSummary(story);
    assert.ok(bytes(story) > 280 && story.startsWith(summary) && summary !== story, `${language}: the summary is a cut of the story`);
    assert.equal(causeV2StoryText(story, summary), story, language);
    assert.equal(causeV2StoryText(`\n${story}  `, summary), story, `${language}: trimmed`);
  }
  // The detail screen reads the Story card through the helper and has no summary line left to repeat it.
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /const story = causeV2StoryText\(display\?\.story, campaign\.summary\);/);
  assert.doesNotMatch(detail, /storySummary/);
  assert.doesNotMatch(source("../components/cause/CauseSource.module.css"), /\.storySummary/);
});

test("without its story, a cut summary ends on a whole word or sentence, in every app language", () => {
  // Garut's last sentence ends near the cut, so it ends there; Huế's does not, so it ends on a whole word.
  assert.equal(causeSummaryExcerpt(GARUT), GARUT.slice(0, GARUT.indexOf("clean.") + "clean.".length));
  assert.equal(causeV2StoryText(undefined, HUE), `${HUE.slice(0, HUE.lastIndexOf(" back"))}…`);
  assert.ok(causeV2StoryText("   ", HUE).endsWith("crutches and go…"));

  for (const [language, story] of Object.entries(STORIES)) {
    const summary = derivedSummary(story);
    const excerpt = causeV2StoryText(null, summary);
    const kept = excerpt.replace(/…$/u, "");
    assert.ok(/[.!?]$|…$/u.test(excerpt), `${language}: ends on a sentence or an ellipsis: ${excerpt.slice(-30)}`);
    assert.ok(story.startsWith(kept) && kept.length >= summary.length * 0.6, `${language}: keeps most of the summary`);
    assert.match(story.slice(kept.length), /^[\s,;:]/u, `${language}: ends on a word boundary`);
    assert.doesNotMatch(excerpt, /�|[\s,;:]…$/u, language);
  }
});

test("a summary that was not cut stays as written", () => {
  const short = "Clean water for 40 families in Tarlac after the typhoon";
  assert.equal(causeSummaryExcerpt(short), short);
  assert.equal(causeV2StoryText(undefined, ` ${short} `), short);
  // At the cap but already ending on a sentence: nothing is cut off.
  const sentence = "Families need clean water now. ".repeat(9).trim();
  assert.ok(bytes(sentence) >= 277 && bytes(sentence) <= 280);
  assert.equal(causeSummaryExcerpt(sentence), sentence);
});
