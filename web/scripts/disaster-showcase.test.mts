// Row I (owner, 13 Dec 2026): two seeded Cause v3 disaster causes are drawn as an illustration of real disasters, a
// display layer only (lib/disaster-showcase.ts). It applies to exactly those causes while the chain still holds the
// seeded title, in every language, and carries its own media, news and aid groups; files it names exist in /public.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { AID_GROUPS, DISASTER_SHOWCASES, SHOWCASE_CONTRACTS, aidGroup, aidGroupShowcase, disasterShowcase, googleMapsUrl, oncePerDisaster }
  from "../lib/disaster-showcase.ts";
import { localizeHomeCause, localizeSeedCampaign, localizeSeedCause, SEED_CAUSE_CONTENT, SEED_CAUSE_CONTRACTS, seedCauseCover, seedCauseText } from "../lib/i18n/cause-seed-content.ts";
import { disasterVaultCopy } from "../lib/i18n/disaster-vault.ts";
import { formatCauseDate } from "../lib/cause-date.ts";
import { appRequire } from "./app-require.ts";
import { day, fromIco, outletCandidates } from "./showcase-news-from-url.mts";

const GUIUAN = SEED_CAUSE_CONTENT["guiuan-storm-relief"].en.title;
const GARUT = SEED_CAUSE_CONTENT["garut-flood-cleanup"].en.title;
const LOCALES = ["en", "tl", "id", "vi"] as const;

// The titles the two Cause v4 causes carry on chain (/api/public/cause-campaign-v4/2 and /3, 22 Dec 2026).
const HAZE = "Masks and clean water for families in the West Kalimantan haze";
const TSUNAMI = "Aceh tsunami, 26 Dec 2004: shelter and clean water for coastal families";

test("a disaster's new cause on Cause v4 is illustrated only on its own contract, id and title", () => {
  const pins = readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8");
  assert.ok(pins.includes(`causeCampaignV4Usdc: "${SHOWCASE_CONTRACTS.v4}"`));
  for (const ref of [{ routeId: "v4-2" }, { contractId: SHOWCASE_CONTRACTS.v4, id: "2" }]) assert.equal(disasterShowcase(ref, HAZE)?.routeId, "v4-2");
  for (const ref of [{ routeId: "v4-3" }, { contractId: SHOWCASE_CONTRACTS.v4, id: "3" }]) assert.equal(disasterShowcase(ref, TSUNAMI)?.routeId, "v4-3");
  // The same id on another contract, the other cause's title, or a title edited by one character: the cause as written.
  for (const [ref, title] of [[{ routeId: "v3-2" }, HAZE], [{ routeId: "v3-3" }, TSUNAMI], [{ routeId: "v2-2" }, HAZE],
    [{ contractId: SHOWCASE_CONTRACTS.v3, id: "2" }, HAZE], [{ contractId: SEED_CAUSE_CONTRACTS.v2, id: "3" }, TSUNAMI],
    [{ routeId: "v4-2" }, TSUNAMI], [{ routeId: "v4-2" }, `${HAZE}.`], [{ routeId: "v4-3" }, TSUNAMI.replace("26 Dec", "26 December")],
    [{ routeId: "v4-6" }, GUIUAN], [{ routeId: "v3-6" }, HAZE]] as const)
    assert.equal(disasterShowcase(ref, title), null, JSON.stringify([ref, title]));
});

test("a new cause keeps the illustration and tells its own story, whose plan adds up to its Budget", () => {
  for (const [now, before, unit, families, extra, total] of [["v4-2", "v3-6", 15, 60, 100, "1,000"], ["v4-3", "v3-5", 30, 40, 0, "1,200"]] as const) {
    const [next, old] = [now, before].map(id => DISASTER_SHOWCASES.find(item => item.routeId === id)!);
    assert.deepEqual({ ...next, routeId: 0, chainTitle: 0, text: 0 }, { ...old, routeId: 0, chainTitle: 0, text: 0 });
    assert.equal(next.chainTitle, next.text.en.title);
    assert.equal((unit * families + extra).toLocaleString("en-US"), total);
    for (const locale of LOCALES) {
      const { story, ...rest } = next.text[locale];
      assert.deepEqual({ ...rest, story: old.text[locale].story }, old.text[locale]);
      assert.notEqual(story, old.text[locale].story);
      const paragraphs = story.split("\n\n");
      assert.equal(paragraphs.length, 4, `${now} ${locale}`);
      const parts = [...paragraphs[2].matchAll(/\(\$(\d+)\)/g)].map(match => Number(match[1]));
      assert.equal(parts.reduce((sum, part) => sum + part, 0), unit, `${now} ${locale}: the pack's parts`);
      for (const figure of [String(families), `$${unit} `, `$${total}`]) assert.ok(paragraphs[2].includes(figure), `${now} ${locale}: ${figure}`);
    }
  }
});

test("the Vault and the web Home show each disaster once, by its new cause; the old ones only when it is missing", () => {
  const cause = (routeId: string, title: string) => ({ routeId, title });
  const old = [cause("v3-6", GUIUAN), cause("v3-5", GARUT)];
  const plain = cause("v4-9", "Flood in Cebu");
  const ids = (causes: { routeId: string }[]) => causes.map(item => item.routeId);
  // The feed answers newest first (the tsunami); the disaster of today leads, as the aid group pages number them.
  assert.deepEqual(ids(oncePerDisaster([...old, cause("v4-3", TSUNAMI), plain, cause("v4-2", HAZE)])), ["v4-9", "v4-2", "v4-3"]);
  assert.deepEqual(ids(oncePerDisaster([...old, cause("v4-2", HAZE)])), ["v4-2", "v3-5"]);
  assert.deepEqual(ids(oncePerDisaster(old)), ["v3-6", "v3-5"], "the v4 feed is down");
  // An edited title is any other cause: it hides nothing.
  assert.deepEqual(ids(oncePerDisaster([...old, cause("v4-2", "Edited")])), ["v4-2", "v3-6", "v3-5"]);
  assert.equal(aidGroupShowcase("dompet-dhuafa")?.showcase.routeId, "v4-2");
  assert.equal(aidGroupShowcase("mdmc")?.showcase.routeId, "v4-3");
  assert.deepEqual([aidGroupShowcase("pmi-kalbar")?.number, aidGroupShowcase("pmi-aceh")?.number], [1, 2]);
});

test("only v3-6 and v3-5 with their seeded chain titles are illustrated", () => {
  assert.equal(SHOWCASE_CONTRACTS.v3, SEED_CAUSE_CONTRACTS.v3);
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

test("a list's cover and its other photos come from where its title does (24 Dec 2026)", () => {
  for (const { routeId, chainTitle, photos, text } of DISASTER_SHOWCASES) {
    const ref = { contractId: SHOWCASE_CONTRACTS[routeId.slice(0, 2) as "v3" | "v4"], id: routeId.slice(3) };
    for (const own of ["https://store.example/own.jpg", null]) {
      assert.equal(seedCauseCover({ routeId }, chainTitle, own), photos[0].src);
      assert.equal(seedCauseCover(ref, chainTitle, own), photos[0].src);
      assert.equal(seedCauseCover({ routeId }, `${chainTitle}.`, own), own, "an edited title is any other cause");
    }
    // The Donate cards join a cause's next photos to its cover: never the ones of the cause on chain beside the illustration's.
    const card = localizeSeedCause({ routeId }, { title: chainTitle, coverSrc: "/own.jpg", morePhotos: ["/own-2.jpg"] }, "id");
    assert.deepEqual(card, { title: text.id.title, coverSrc: photos[0].src, morePhotos: photos.slice(1).map(photo => photo.src) });
  }
  assert.equal(seedCauseCover({ routeId: "v2-11" }, GUIUAN, "/own.jpg"), "/own.jpg", "a translated cause has its own cover");
  // Activity's rows and receipts: the cover of the exact campaign, by its contract and id.
  const catalog = (projected: Record<string, unknown>) => appRequire({ stubs: {
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (raw: unknown) => raw }, "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (raw: unknown) => raw },
    "@/lib/cause-campaign-v5": {}, "@/lib/server/causeCampaignV1": { projectCauseV1CatalogCause: () => projected },
    "@/lib/server/causeCampaignV2": { projectCauseV2CatalogCause: () => projected }, "@/lib/server/causeV1Drafts": {}, "@/lib/server/causeV5Pages": {},
  } })<typeof import("../lib/server/activityDonationCovers.ts")>("@/lib/server/activityDonationCovers");
  const cover = (projected: Record<string, unknown>) => catalog(projected).verifiedDonationCover(3, SHOWCASE_CONTRACTS.v3, {}, {} as never);
  assert.equal(cover({ id: "6", title: GUIUAN, coverSrc: "/own.jpg" }), "/disasters/karhutla-kalbar-2026/photo-1.jpg");
  assert.equal(cover({ id: "7", title: "Books", coverSrc: "/own.jpg" }), "/own.jpg");
  assert.equal(cover({ id: "7", title: "Books" }), null);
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
  assert.deepEqual(DISASTER_SHOWCASES.map(item => item.routeId), ["v4-2", "v4-3", "v3-6", "v3-5"]);
  for (const disaster of DISASTER_SHOWCASES) {
    const raw = { id: disaster.routeId, title: disaster.chainTitle, coverSrc: "/causes/chain.png", morePhotos: ["/causes/chain-2.png"], video: undefined as string | undefined,
      organizer: { wallet: "GB7IAQ", handle: null, place: "the chain cause's place" } };
    for (const locale of ["en", "id"] as const) {
      const shown = localizeHomeCause(raw, locale);
      assert.equal(shown.title, disaster.text[locale].title, `${disaster.routeId} ${locale}`);
      assert.equal(shown.organizer?.place, disaster.text[locale].location);
      assert.equal(shown.coverSrc, disaster.photos[0].src);
      assert.deepEqual(shown.morePhotos, disaster.photos.slice(1).map(photo => photo.src), "its own other photos, never the chain cause's");
      assert.equal(shown.video, disaster.video.src);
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

// Owner, 17 Dec 2026: the Vault tells a disaster of today from a past one, and a pasted news link
// gives the publisher's name, the date and its logo (scripts/showcase-news-from-url.mts).
test("only the 2026 fires happen now; the 2004 tsunami's appeal is open", () => {
  assert.deepEqual(DISASTER_SHOWCASES.map(showcase => [showcase.routeId, showcase.past]), [["v4-2", false], ["v4-3", true], ["v3-6", false], ["v3-5", true]]);
  // The Vault puts every illustrated disaster under "In the news", so only a cause with no illustration is "Happening now".
  const screen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /const openNow = inTheNews\.length \? disasters\.filter\(disaster => takesDonations\(disaster\) && !showcases\.get\(disaster\.routeId\)\) : \[\];/);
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
