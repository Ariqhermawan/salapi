import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { causeSummaryExcerpt, causeV2BeneficiaryProofs, causeV2StoryText } from "../lib/cause-v2-view.ts";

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

test("the cause page shows each beneficiary proof the metadata lists and the server published, nothing else", () => {
  const base = "https://project.supabase.co/storage/v1/object/public/cause-campaign-v1-media/proof/d1/";
  const photo = { url: `${base}a.jpg`, mimeType: "image/jpeg", sha256: "a".repeat(64) };
  const video = { url: `${base}b.mp4`, mimeType: "video/mp4", sha256: "b".repeat(64) };
  const stranger = { url: `${base}c.jpg`, mimeType: "image/jpeg", sha256: "c".repeat(64) };
  const manifest = [video, { ...photo, sizeBytes: 10 }, { ...stranger, sha256: "d".repeat(64) }, { url: photo.url, mimeType: "video/mp4", sha256: photo.sha256 }, null, "x"];
  // Metadata order, only files that match a published copy by URL, type and hash, and only the URL and type leave.
  assert.deepEqual(causeV2BeneficiaryProofs(manifest, [photo, video, stranger]),
    [{ url: video.url, mimeType: "video/mp4" }, { url: photo.url, mimeType: "image/jpeg" }]);
  assert.deepEqual(causeV2BeneficiaryProofs(undefined, [photo]), []);
  assert.deepEqual(causeV2BeneficiaryProofs([photo], []), []);

  // The server reads the published row's own proof list (never a private path) and matches it to the chain-bound metadata.
  const drafts = source("../lib/server/causeV1Drafts.ts");
  assert.match(drafts, /select\(`\$\{PUBLIC_METADATA_COLUMNS\},public_media,beneficiary_proofs`\)/);
  assert.match(drafts, /proofs: proofs\.map\(\(\{ url, mimeType, sha256 \}\) => \(\{ url, mimeType, sha256 \}\)\)/);
  assert.match(source("../lib/server/causeCampaignV2.ts"),
    /beneficiaryProofs: causeV2BeneficiaryProofs\(publication\.metadata\.beneficiaryProofs, publication\.proofs\)/);
  // The Story card shows them: photos open their own gallery, a video plays in place.
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  assert.match(detail, /<h3>\{t\("Proof for the beneficiary"\)\}<\/h3>/);
  assert.match(detail, /onClick=\{\(\) => setProofPhoto\(index\)\}/);
  assert.match(detail, /<video key=\{item\.url\} className=\{styles\.needProofVideo\} src=\{item\.url\} controls playsInline preload="metadata"/);
  assert.match(detail, /<CauseGallery photos=\{proofPhotos\} at=\{proofPhoto\}/);
});

test("the cause's own video is the last thumbnail and the last gallery slide, never the cover", () => {
  const detail = source("../components/screens/CauseV2DetailScreen.tsx");
  // One video from the verified manifest, kept apart from the photos (the image-only filter still picks the cover).
  assert.match(detail, /const video = \(display\?\.media \?\? \[\]\)\.find\(item => item\.type === "video" && typeof item\.url === "string"\)\?\.url;/);
  assert.match(detail, /const images = \(display\?\.media \?\? \[\]\)\.filter\(item => item\.type === "image"/);
  assert.match(detail, /aria-label=\{t\("Open the cause video"\)\}\s+onClick=\{\(\) => setPhoto\(media\.photos\.length\)\}/);
  // Photo names count the photos only, and with a video the gallery names itself photos and video; proof stays photos.
  assert.match(detail, /t\("Open photo \{n\} of \{total\}", \{ n: index \+ first \+ 1, total: media\.photos\.length \}\)/);
  assert.match(detail, /const galleryLabels = media\.video \? \{ \.\.\.photoLabels, dialog: t\("Photos and video"\)/);
  assert.match(detail, /labels=\{\{ \.\.\.photoLabels, dialog: t\("Proof for the beneficiary"\) \}\}/);
  assert.match(detail, /<CauseGallery photos=\{media\.photos\} video=\{media\.video\} at=\{photo\}/);
  // The proof gallery stays photos only.
  assert.doesNotMatch(detail, /<CauseGallery photos=\{proofPhotos\} video=/);
  const parts = source("../components/cause/CauseParts.tsx");
  assert.match(parts, /\{video && <div><video ref=\{player\} src=\{video\} controls playsInline preload="metadata" aria-label=\{labels\.video\} \/><\/div>\}/);
  // Swiping past the video pauses it; its own controls keep the arrow keys.
  assert.match(parts, /if \(current !== photos\.length\) player\.current\?\.pause\(\);/);
  assert.match(parts, /\?\.tagName === "VIDEO"\) return;/);
  // Opening on the video focuses its player, on a photo the close button; closing returns focus to the opener; photo alts count photos only.
  assert.match(parts, /\(at === photos\.length \? player\.current : box\.current\?\.querySelector\("button"\)\)\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(parts, /return \(\) => opener\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(parts, /alt=\{labels\.photo\(index \+ 1, photos\.length\)\}/);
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
