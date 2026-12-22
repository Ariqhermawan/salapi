// Row I (owner, 13 Dec 2026): two seeded Cause v3 disaster causes are drawn as an illustration of real disasters, a
// display layer only (lib/disaster-showcase.ts). It applies to exactly those causes while the chain still holds the
// seeded title, in every language, and carries its own media, news and aid groups; files it names exist in /public.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { AID_GROUPS, DISASTER_SHOWCASES, SHOWCASE_CONTRACT, aidGroup, aidGroupShowcase, disasterShowcase, googleMapsUrl }
  from "../lib/disaster-showcase.ts";
import { localizeHomeCause, localizeSeedCampaign, localizeSeedCause, SEED_CAUSE_CONTENT, SEED_CAUSE_CONTRACTS, seedCauseText } from "../lib/i18n/cause-seed-content.ts";
import { disasterVaultCopy } from "../lib/i18n/disaster-vault.ts";
import { formatCauseDate } from "../lib/cause-date.ts";
import { day, fromIco, outletCandidates } from "./showcase-news-from-url.mts";

const GUIUAN = SEED_CAUSE_CONTENT["guiuan-storm-relief"].en.title;
const GARUT = SEED_CAUSE_CONTENT["garut-flood-cleanup"].en.title;
const LOCALES = ["en", "tl", "id", "vi"] as const;

test("only v3-6 and v3-5 with their seeded chain titles are illustrated", () => {
  assert.equal(SHOWCASE_CONTRACT, SEED_CAUSE_CONTRACTS.v3);
  assert.equal(disasterShowcase({ routeId: "v3-6" }, GUIUAN)?.routeId, "v3-6");
  assert.equal(disasterShowcase({ routeId: "v3-5" }, GARUT)?.routeId, "v3-5");
  assert.equal(disasterShowcase({ contractId: SEED_CAUSE_CONTRACTS.v3, id: "6" }, GUIUAN)?.routeId, "v3-6");
  // The same stories on the XLM contract, another id, an edited title or another contract stay as written.
  for (const [ref, title] of [[{ routeId: "v2-11" }, GUIUAN], [{ routeId: "v3-50" }, GUIUAN], [{ routeId: "v3-6" }, `${GUIUAN} `],
    [{ routeId: "v3-6" }, GARUT], [{ contractId: SEED_CAUSE_CONTRACTS.v2, id: "6" }, GUIUAN]] as const)
    assert.equal(disasterShowcase(ref, title), null, JSON.stringify(ref));
});

test("an illustrated cause reads its illustration in every language, English too, with its cover", () => {
  for (const locale of [...LOCALES, undefined]) {
    const text = seedCauseText({ routeId: "v3-6" }, GUIUAN, locale)!;
    assert.match(text.title, /Kalimantan/, String(locale));
    assert.equal(text.cover, "/disasters/karhutla-kalbar-2026/photo-1.jpg");
  }
  assert.equal(seedCauseText({ routeId: "v3-5" }, GARUT, "id")!.title.startsWith("Tsunami Aceh"), true);
  // Any other seeded cause keeps English as the chain text.
  assert.equal(seedCauseText({ routeId: "v2-11" }, GUIUAN, "en"), null);
  const row = localizeSeedCause({ routeId: "v3-6" }, { title: GUIUAN, location: "Guiuan", coverSrc: "/old.jpg" }, "en");
  assert.deepEqual(row, { title: DISASTER_SHOWCASES[0].text.en.title, location: "West Kalimantan, Indonesia",
    coverSrc: "/disasters/karhutla-kalbar-2026/photo-1.jpg" });
});

test("each news card opens its disaster's cause to donate, in every language (owner, 13 Dec 2026)", () => {
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const card = readFileSync(new URL("../components/vault/DisasterShowcase.tsx", import.meta.url), "utf8");
  // "Disaster 1 · Forest fires" read as a label: the link now says what it does and opens that disaster's cause page,
  // where Donate is (owner: not straight to the amount step).
  assert.match(screen, /<ShowcaseNewsCard key=\{disaster\.routeId\} showcase=\{showcase\}\s*href=\{causeHref\(disaster\)\} open=\{takesDonations\(disaster\)\} copy=\{copy\} \/>/);
  assert.match(screen, /const causeHref = \(disaster: FeaturedDisaster\) => `\/cause\/\$\{disaster\.routeId\}`;/);
  assert.match(card, /<Link className=\{styles\.more\} href=\{href\}>\s*\{copy\(open \? "Donate straight to this disaster" : "See this disaster"\)\}/);
  for (const locale of LOCALES.slice(1)) assert.notEqual(disasterVaultCopy(locale)("Donate straight to this disaster"), "Donate straight to this disaster");
});

test("the cause page shows the illustration's 8 photos and clip in place of the cause's own media", () => {
  const campaign = { title: GARUT, summary: "s", stages: [] };
  const display = { place: "Garut", story: "old", coverSrc: "/old.jpg", media: [{ url: "/old.jpg", type: "image", cover: true }] };
  const shown = localizeSeedCampaign("v3-5", campaign, display, "en").display!;
  assert.match(shown.story, /26 December 2004/);
  assert.equal(shown.coverSrc, "/disasters/tsunami-aceh-2004/photo-1.jpg");
  assert.equal(shown.media.filter(item => item.type === "image").length, 8);
  assert.deepEqual(shown.media.at(-1), { url: "/disasters/tsunami-aceh-2004/video.mp4", type: "video", cover: false });
  // A seeded cause that is not illustrated keeps its own media.
  const kept = localizeSeedCampaign("v3-12", { title: SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].en.title, summary: "s", stages: [] },
    display, "id").display!;
  assert.equal(kept.coverSrc, "/old.jpg");
});

test("every file, news link and aid group an illustration names is real and complete", () => {
  const copy = disasterVaultCopy("id");
  for (const showcase of DISASTER_SHOWCASES) {
    assert.equal(showcase.photos.length, 8);
    for (const src of [showcase.video.src, showcase.video.poster, ...showcase.photos.map(photo => photo.src)])
      assert.ok(existsSync(new URL(`../public${src}`, import.meta.url)), src);
    for (const news of showcase.news) {
      assert.equal(new URL(news.url).protocol, "https:");
      // The publisher's own favicon, kept here as a PNG (never an SVG, which could run script on this origin).
      assert.match(news.logo ?? "", /^\/news-outlets\/[a-z0-9-]+\.png$/, news.outlet);
      assert.ok(existsSync(new URL(`../public${news.logo}`, import.meta.url)), news.logo);
    }
    assert.ok(showcase.photos.some(photo => photo.src === showcase.banner.src), `${showcase.routeId} banner is one of its photos`);
    for (const locale of LOCALES) for (const field of ["title", "summary", "story", "location", "short"] as const)
      assert.ok(showcase.text[locale][field].trim(), `${showcase.routeId} ${locale} ${field}`);
    // Alt text, the video label and the credit are translated (the copy returns English only when a row is missing).
    for (const phrase of [showcase.video.label, showcase.credit, ...showcase.photos.map(photo => photo.alt)])
      assert.notEqual(copy(phrase), phrase, phrase);
    assert.equal(showcase.groups.length, 2);
  }
  for (const group of Object.values(AID_GROUPS)) {
    assert.ok(existsSync(new URL(`../public${group.logo}`, import.meta.url)), group.logo);
    // The aid group page's map tile is the office's own snapshot (public/aid-groups/maps/README.md).
    assert.ok(existsSync(new URL(`../public/aid-groups/maps/${group.slug}.webp`, import.meta.url)), `${group.slug} map`);
    assert.equal(new URL(group.website).protocol, "https:");
    assert.equal(aidGroup(group.slug), group);
    assert.ok(aidGroupShowcase(group.slug), group.slug);
  }
  assert.equal(aidGroup("__proto__"), null);
  assert.equal(aidGroup("unicef"), null);
  assert.equal(googleMapsUrl("A & B"), "https://www.google.com/maps/search/?api=1&query=A%20%26%20B");
});

// Owner's QA, 16 Dec 2026: Quick donate on the web version (Home's news card, a Causes row, the Vault's Donate) showed
// v3-6 with its chain title, Guiuan's photo and Guiuan's place while its frame gave to the West Kalimantan haze. The
// popup localizes the Home row it is given, so it shows what /donate/v3-6 shows, in every language.
test("Quick donate shows the illustrated disaster, not its chain title, in English and Indonesian", () => {
  assert.deepEqual(DISASTER_SHOWCASES.map(item => item.routeId), ["v3-6", "v3-5"]);
  for (const disaster of DISASTER_SHOWCASES) {
    const raw = { id: disaster.routeId, title: disaster.chainTitle, coverSrc: "/causes/chain.png",
      organizer: { wallet: "GB7IAQ", handle: null, place: "the chain cause's place" } };
    for (const locale of ["en", "id"] as const) {
      const shown = localizeHomeCause(raw, locale);
      assert.equal(shown.title, disaster.text[locale].title, `${disaster.routeId} ${locale}`);
      assert.equal(shown.organizer?.place, disaster.text[locale].location);
      assert.equal(shown.coverSrc, disaster.photos[0].src);
      assert.equal(shown.id, disaster.routeId);
      assert.equal(shown.organizer?.wallet, "GB7IAQ");
      assert.deepEqual(localizeHomeCause(shown, locale), shown, "localizing twice changes nothing");
    }
    assert.equal(raw.title, disaster.chainTitle, "the row it is given is not changed");
  }
  const quick = readFileSync(new URL("../components/web/WebQuickDonate.tsx", import.meta.url), "utf8");
  // The row it was opened with, or the one read again after a gift (Galeri v2.6), is localized the same way.
  assert.match(quick, /const cause = localizeHomeCause\(fresh \?\? given, locale\);/);
});

// Owner, 17 Dec 2026: the web Home's disaster card tells a disaster of today from a past one, and a pasted news link
// gives the publisher's name, the date and its logo (scripts/showcase-news-from-url.mts).
test("only the 2026 fires happen now; the 2004 tsunami's appeal is open", () => {
  assert.deepEqual(DISASTER_SHOWCASES.map(showcase => [showcase.routeId, showcase.past]), [["v3-6", false], ["v3-5", true]]);
  const copy = disasterVaultCopy("id");
  assert.equal(copy("Happening now"), "Sedang terjadi");
  assert.equal(copy("Appeal open"), "Donasi dibuka");
  for (const locale of ["tl", "vi"] as const) for (const phrase of ["Happening now", "Appeal open"])
    assert.notEqual(disasterVaultCopy(locale)(phrase), phrase);
});

test("news dates are kept as days and read in the viewer's language", () => {
  for (const showcase of DISASTER_SHOWCASES) for (const news of showcase.news) assert.match(news.date, /^20\d\d-\d\d-\d\d$/, news.url);
  assert.deepEqual((["en", "id", "tl", "vi"] as const).map(locale => formatCauseDate(Date.parse("2026-08-10") / 1000, locale, { timeZone: "UTC" })),
    ["10 Aug 2026", "10 Agu 2026", "Ago 10, 2026", "10 thg 8, 2026"]);
});

test("a pasted news link: the brand-like publisher name first, the date in WIB, the largest icon in a .ico", () => {
  const page = `<meta property="og:site_name" content="nasional"><meta name="twitter:site" content="@CNNIndonesia">`;
  assert.deepEqual(outletCandidates(page, [{ publisher: { name: "cnnindonesia.com" } }], "www.cnnindonesia.com"),
    ["CNNIndonesia", "nasional", "cnnindonesia.com"]);
  assert.equal(outletCandidates(`<meta property="og:site_name" content="detikHealth" />`, [{ publisher: { name: "detikcom" } }], "health.detik.com")[0], "detikHealth");
  // 20:57 WIB on 21 Sep is still 21 Sep; 23:30 UTC on 9 Aug is 10 Aug in WIB.
  assert.equal(day(new Date("2026-09-21T20:57:00+07:00")), "2026-09-21");
  assert.equal(day(new Date("2026-08-09T23:30:00Z")), "2026-08-10");
  // A 2 x 2 32-bit bitmap icon: rows bottom-up in BGRA, read back top-down in RGBA.
  const header = Buffer.alloc(40); header.writeUInt32LE(40, 0); header.writeInt32LE(2, 4); header.writeInt32LE(4, 8); header.writeUInt16LE(32, 14);
  const pixels = Buffer.from([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255]); // bottom row: red, green; top row: blue, white
  const image = Buffer.concat([header, pixels]);
  const dir = Buffer.alloc(22); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(1, 4); dir[6] = 2; dir[7] = 2; dir.writeUInt32LE(image.length, 14); dir.writeUInt32LE(22, 18);
  const raw = fromIco(Buffer.concat([dir, image]))?.raw;
  assert.deepEqual(raw && { width: raw.width, height: raw.height, data: [...raw.data] },
    { width: 2, height: 2, data: [0, 0, 255, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255] });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  const holder = Buffer.alloc(22); holder.writeUInt16LE(1, 2); holder.writeUInt16LE(1, 4); holder.writeUInt32LE(png.length, 14); holder.writeUInt32LE(22, 18);
  assert.deepEqual(fromIco(Buffer.concat([holder, png]))?.png, png);
});

test("an aid group's two cards keep their own padding whatever order the CSS loads in (one page at 360x640)", () => {
  // They wear the cause page's .card (20 px padding, CauseSource.module.css). A rule of the same weight only won while
  // its file happened to load later; a production build that loaded CauseSource last drew the cards 20 px padded and
  // the page scrolled at 360x640 in tl and id (CI, 17 Dec 2026). section.x outweighs .card in any order.
  const tsx = readFileSync(new URL("../components/vault/AidGroupScreen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/vault/AidGroupScreen.module.css", import.meta.url), "utf8");
  assert.match(tsx, /<section className=\{`\$\{cause\.card\} \$\{styles\.details\}`\}/);
  assert.match(tsx, /<section className=\{`\$\{cause\.card\} \$\{styles\.got\}`\}/);
  assert.match(css, /^section\.details \{[^}]*padding: 12px; \}/m);
  assert.match(css, /^section\.got \{[^}]*padding: 10px 14px; \}/m);
  assert.match(css, /^  section\.details \{ margin-top: 10px; padding: 10px 12px; \}/m);
  assert.match(css, /^  section\.got \{ margin-top: 10px; padding: 8px 12px; \}/m);
  assert.doesNotMatch(css, /^\s*\.(details|got) \{/m, "no same-weight rule left to lose to .card");
});
