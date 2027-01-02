import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { causesCopy } from "../lib/i18n/causes-catalog.ts";
import { CAUSE_CATEGORIES } from "../lib/cause-categories.ts";
import { PROTOTYPE_CATEGORY_ASSETS } from "../lib/prototype-causes.ts";
import type { HomeCause } from "../lib/home-campaigns.ts";
import { appRequire } from "./app-require.ts";

// Home's cause picks (prototype `HomePicks` and `CategoryButton`), rendered with their real data helpers. The Radix
// popover is drawn open, so the Category dropdown's tiles are in the markup.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../components/HomeCausePicks.module.css"), cardCss = read("../components/CauseSwipeCard.module.css"), stripCss = read("../components/ui/SwipeStrip.module.css");
const icons = new Proxy({}, { get: (_target, name) => function Icon() { return React.createElement("svg", { "data-icon": String(name) }); } });
const passthrough = ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children);
const popover = {
  Portal: passthrough,
  Content: ({ children, ...props }: Record<string, unknown>) => React.createElement("div", { role: "dialog", "aria-label": props["aria-label"], "data-popover": "" }, children as React.ReactNode),
};

const tapPopover = ({ button, children }: { button: Record<string, unknown>; children: React.ReactNode }) => React.createElement(React.Fragment, null,
  React.createElement("button", { type: "button", "aria-label": button["aria-label"] }, button.children as React.ReactNode), children);

function render(causes: HomeCause[], { locale = "en", search = "", loading = false, dollarsOnly = false, photos = new Map<string, string>(), welcome = false } = {}) {
  const load = appRequire({ stubs: {
    "next/link": { default: ({ href, children, prefetch, ...props }: Record<string, unknown>) =>
      React.createElement("a", { href, "data-prefetch": String(prefetch), ...props }, children as React.ReactNode) },
    "next/image": { default: ({ src, alt }: Record<string, unknown>) => React.createElement("img", { src, alt }) },
    "@radix-ui/react-popover": popover, "@/components/ui/TapPopover": { default: tapPopover }, "@remixicon/react": icons,
    "next/navigation": { usePathname: () => "/app", useRouter: () => ({ push() {} }), useSearchParams: () => new URLSearchParams(search) },
    // The resized-photo <img> (scripts/media-performance.test.mts covers it), as the plain <img>.
    "@/components/ui/MediaImg": { default: ({ src, alt, sizes, minWidth, maxWidth, ...rest }: Record<string, unknown>) => {
      void sizes; void minWidth; void maxWidth;
      return React.createElement("img", { src, alt, ...rest });
    } },
    "@/components/I18nProvider": { useT: () => ({ locale }) },
    "@/components/welcome/WelcomeProvider": { useWelcome: () => ({ open: welcome }) },
    // The figure rolls through CardMoney and MoneyFlow (@number-flow/react); here it is its plain text.
    "@/components/ui/MoneyFlow": { default: ({ value }: { value: string }) => value, MONEY_SLOT: "{money}" },
    "@/components/ui/CardMoney": { default: ({ value }: { value: string }) => value,
      CardMoneyLine: ({ line, value }: { line: string; value: string }) => line.replace("{money}", value) },
    // The organizer's photo, or their initials (components/AccountAvatar.tsx); the photos read once the picks are drawn.
    "@/components/AccountAvatar": { default: ({ name: who, photoUrl, size }: { name: string; photoUrl: string | null; size: number }) =>
      React.createElement("span", { "data-account-avatar": "", "data-name": who, "data-photo": photoUrl ?? "", "data-size": size }) },
    "@/lib/ui/usePublicAccountPhotos": { usePublicAccountPhotos: () => photos },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: { status: "unavailable" } }) },
    "@/components/XlmDisplayProvider": { useCatalogDollarsOnly: () => dollarsOnly },
    "@/components/CausePeek": { default: () => null },
    // The photo frame (Opsi 3 Kolase) is measured in the browser; drawn here, it is its cover, with the photos it was given.
    "@/components/ui/CauseCollage": { default: ({ photos: given, draw }: { photos: string[]; draw: (src: string, sizes: string | null) => React.ReactNode }) =>
      React.createElement("span", { "data-collage": given.join(" ") }, draw(given[0], null)) },
  } });
  const picks = load<{ default: React.ComponentType<Record<string, unknown>> }>("@/components/HomeCausePicks");
  return renderToStaticMarkup(React.createElement(picks.default, { causes, listed: causes.length > 0, now: String(NOW), loading, unavailable: false, onRetry() {} }));
}

const NOW = 1_800_000_000;
const DAY = 86_400;
function cause(id: string, title: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title, category: "Medical", coverSrc: null, createdAt: String(NOW - 40 * DAY), fundingDeadline: String(NOW + DAY),
    goal: "1000000000", total: fields.netTotal ?? "100000000", netTotal: "100000000", recentDonorCount: 0, ...fields };
}
// The live catalog the owner saw (4 Dec 2026): open causes in six categories only.
const live = [
  cause("6", "Dialysis for Ate Mei", { recentDonorCount: 9 }),
  cause("5", "Help Ibu Sari's family rebuild their kitchen after the flood", { category: "Family", createdAt: String(NOW - 2 * DAY) }),
  cause("4", "School roofs for Bantayan Island after the typhoon", { category: "Education", netTotal: "788900000" }),
  cause("3", "Flood kits", { category: "Disaster relief" }),
  cause("2", "Reading room", { category: "Community" }),
  cause("1", "Hot meals", { category: "Care & meals" }),
];
/** The pick cards in order: the button's attributes and what is inside it. */
const cardsOf = (html: string) => [...html.matchAll(/<li><button type="submit"([^>]*)>(.*?)<\/button><\/li>/g)].map(([, attributes, inner]) => ({ attributes, inner }));
const textOf = (html: string) => html.replace(/<[^>]+>/g, "");
const tiles = (html: string) => [...html.matchAll(/<button type="button" role="radio" aria-checked="(true|false)"[^>]*>(.*?)<\/button>/g)]
  .map(([, checked, inner]) => ({ checked: checked === "true", label: inner.replace(/<[^>]+>/g, "").replaceAll("&amp;", "&"), art: /<img src="([^"]+)"/.exec(inner)?.[1] ?? null }));

// Owner recording, 10 Dec 2026: the placeholder had a shape the picks never take. It is the pick card itself, in bones.
test("the loading picks shimmer in the picks' own shape: the same row, the same card", () => {
  const html = render([], { loading: true });
  assert.match(html, /data-testid="home-cause-picks-loading"><ul[^>]* class="strip" data-size="home"[^>]*><li><span class="card" data-skeleton="" aria-hidden="true"><span class="photo sl-skel"><\/span>/);
  assert.match(html, /<span class="sr-only">Loading Testnet causes…<\/span><\/div>/);
  for (const part of ["who", "line", "title", "bar", "money"]) assert.match(html, new RegExp(`class="${part}[ "]`), part);
});

test("Home's Category dropdown shows every category in the prototype's order, not only the six that hold a cause", () => {
  const html = render(live);
  const shown = tiles(html);
  // It showed seven: All categories, Medical, Family, Education, Disaster relief, Community, Care & meals.
  assert.deepEqual(shown.map(tile => tile.label), ["All categories", ...CAUSE_CATEGORIES]);
  assert.equal(shown.length, 13);
  assert.deepEqual(shown.filter(tile => tile.checked).map(tile => tile.label), ["All categories"]);
  // Each category has its drawing (the prototype drew Housing, Environment and Clean water on 3 Dec 2026).
  for (const tile of shown.slice(1)) assert.equal(tile.art, PROTOTYPE_CATEGORY_ASSETS[tile.label], tile.label);
  for (const name of ["Housing", "Environment", "Clean water"]) assert.match(PROTOTYPE_CATEGORY_ASSETS[name], /^\/prototype-causes\/cat-[a-z-]+\.png$/);
  assert.match(html, /role="radiogroup" aria-label="Cause categories"/);
});

test("the dropdown is offered with a single open cause, and an empty category keeps its pick and shows the empty state", () => {
  assert.equal(tiles(render([cause("1", "Dialysis for Ate Mei")])).length, 13, "one cause in one category still offers all of them");
  assert.equal(tiles(render([])).length, 0, "no open cause: no dropdown, Home's empty card instead");
  const housing = render(live, { search: "cat=Housing" });
  assert.match(housing, /aria-label="Category: Housing\. Change"/);
  assert.deepEqual(tiles(housing).filter(tile => tile.checked).map(tile => tile.label), ["Housing"]);
  assert.doesNotMatch(housing, /data-testid="home-cause-pick"/);
  assert.match(housing, /<h2>No picks in this category\.<\/h2>/);
  assert.match(housing, /href="\/causes\?c=Housing"/);
  // A name no category has still falls back to All.
  assert.match(render(live, { search: "cat=Retired+category" }), /aria-label="Search categories"/);
});

test("every category is named in all four languages", () => {
  const expected = {
    id: ["Semua kategori", "Komunitas", "Medis", "Bantuan bencana", "Pendidikan", "Keluarga", "Perawatan & makanan", "Perawatan hewan", "Aksi relawan", "Dukungan kreator", "Perumahan", "Lingkungan", "Air bersih"],
    tl: ["Lahat ng kategorya", "Komunidad", "Medikal", "Tulong sa sakuna", "Edukasyon", "Pamilya", "Alaga at pagkain", "Pangangalaga sa hayop", "Volunteer work", "Suporta sa creator", "Pabahay", "Kapaligiran", "Malinis na tubig"],
    vi: ["Tất cả danh mục", "Cộng đồng", "Y tế", "Cứu trợ thiên tai", "Giáo dục", "Gia đình", "Chăm sóc và suất ăn", "Chăm sóc động vật", "Tình nguyện", "Hỗ trợ nhà sáng tạo", "Nhà ở", "Môi trường", "Nước sạch"],
  };
  for (const [locale, labels] of Object.entries(expected)) assert.deepEqual(tiles(render(live, { locale })).map(tile => tile.label), labels, locale);
  // Causes' "No {category} causes" reads the same names.
  assert.equal(causesCopy("id", "No {category} causes").replace("{category}", causesCopy("id", "Clean water")), "Tidak ada galang dana Air bersih");
});

test("the Category dropdown keeps clear of the tab bar and scrolls its grid in the room that is left", () => {
  const source = read("../components/HomeCausePicks.tsx");
  assert.match(source, /collisionPadding=\{\{ top: 16, right: 16, bottom: placement\?\.bottom \?\? 16, left: 16 \}\}/);
  assert.match(source, /frame\.querySelectorAll<HTMLElement>\("\.sl-tabbar, \.sl-tabbar-create"\)/);
  assert.match(source, /bottom: 16 \+ Math\.max\(0, screen\.bottom - barTop\)/);
  assert.match(css, /^\.popover \{[^}]*display: flex; max-height: min\(444px, var\(--radix-popover-content-available-height\)\); flex-direction: column;[^}]*overflow: hidden;/m);
  assert.match(css, /^\.categoryGrid \{[^}]*min-height: 0; overflow-y: auto;[^}]*overscroll-behavior: contain; \}/m);
});

test("a pick card is a bright photo with nothing on it, then the whole title, the bar and the money", () => {
  const cards = cardsOf(render(live));
  assert.equal(cards.length, 3);
  for (const { attributes, inner } of cards) {
    assert.match(attributes, / class="card"/);
    assert.match(attributes, / data-testid="home-cause-pick"/);
    // The photo's element holds the picture alone; the tag, the days left and the title come after it.
    assert.match(inner, /^<span class="photo">.*?<\/span><span class="line"><span class="tag">.*?<\/span><span class="note">[^<]+<\/span><\/span><strong class="title">[^<]+<\/strong><span class="bar" role="img" aria-label="[^"]+ of goal">/);
  }
  assert.deepEqual(cards.map(({ inner }) => textOf(/<span class="line">.*?<\/span><\/span>/.exec(inner)![0])), ["Trending1 day left", "New1 day left", "Almost there1 day left"]);
  // A re-read that moves the total rolls the figure (MoneyFlow) and slides the bar with it, as a transform (owner, 10 Dec 2026).
  assert.match(cards[2].inner, /<span class="bar" role="img" aria-label="78\.89% of goal"><span style="translate:-21\.11% 0"><\/span><\/span>/);
  assert.match(cardCss, /^\.bar > span \{[^}]*transition: translate 900ms cubic-bezier\(\.32, \.72, 0, 1\); \}/m);
  // An earlier XLM cause before the dollars phase reads as the Home peek does: XLM on both sides, and no "to go", which is
  // counted in dollars only.
  assert.equal(textOf(/<span class="money">.*$/.exec(cards[2].inner)![0]), "78.89 XLM raisedof 100.00\u00a0XLM");
  // The title is never cut to a line count, and the photo takes the height that is left.
  assert.doesNotMatch(cardCss, /\.title[^{]*\{[^}]*(?:line-clamp|text-overflow)/);
  assert.match(stripCss, /^\.strip\[data-size="home"\] \{[^}]*flex: 1 1 0; min-height: 168px;/m);
});

test("a pick's figures read one number format in every language, as the amounts beside it do (source, en-US)", () => {
  for (const locale of ["en", "tl", "id", "vi"]) {
    const html = render(live, { locale });
    assert.ok(html.includes(">78.89 XLM<"), locale);
    assert.ok(html.includes('aria-label="78.89% of goal"') || html.includes("78.89%"), locale);
    assert.ok(!html.includes("78,89"), locale);
  }
});

// Board farreledwin/salapi#15 (testers, 17 Dec 2026): a Home card with only a title and a percentage read as
// untrustworthy. Each card names its organizer (avatar and @username) and what it raised of its goal, as the Causes
// cards do, in the Home peek's figures: a USDC cause in exact dollars.
test("Home cards show the @organizer and what the cause raised of its goal", () => {
  const wallet = (letter: string) => `G${letter.repeat(55)}`;
  const usdc = [
    cause("v3-14", "Solar lamps for a dark village lane in Central Lombok", { recentDonorCount: 9, goal: "14500000000", netTotal: "4674600000",
      organizer: { wallet: wallet("A"), handle: "adityapratama", place: "Central Lombok, West Nusa Tenggara, Indonesia" } }),
    cause("v3-17", "Twice-weekly meals for 30 elderly neighbours in Penjaringan", { createdAt: String(NOW - 2 * DAY), goal: "14400000000", netTotal: "2428200000",
      organizer: { wallet: wallet("B"), handle: null, place: "" } }),
    cause("v3-15", "Morning porridge and eggs for 45 toddlers in Cianjur", { goal: "6600000000", netTotal: "5280000000" }),
  ];
  const html = render(usdc, { photos: new Map([[wallet("A"), "https://media.example/a.jpg"]]) });
  const cards = Object.fromEntries(cardsOf(html).map(({ attributes, inner }) => [/data-cause-href="\/cause\/(v3-\d+)"/.exec(attributes)![1], inner]));
  const money = (inner: string) => textOf(/<span class="money">.*$/.exec(inner)![0]);
  assert.deepEqual(Object.keys(cards).sort(), ["v3-14", "v3-15", "v3-17"]);
  // The organizer: photo, @username and place; what it raised and what it still needs, exact to the cent.
  assert.match(cards["v3-14"], /<span class="who" data-testid="cause-card-organizer"><span class="face" aria-hidden="true"><span data-account-avatar="" data-name="adityapratama" data-photo="https:\/\/media\.example\/a\.jpg" data-size="44"><\/span><\/span><span class="name"><b>@adityapratama<\/b><span class="place">/);
  assert.equal(money(cards["v3-14"]), "$467.46 raised$982.54 to go");
  // No @username: the short wallet, as the peek's organizer row names them; initials without a photo; no place.
  assert.match(cards["v3-17"], /data-photo=""[^>]*><\/span><\/span><span class="name"><b>GBBBBB…BBBB<\/b><\/span><\/span>/);
  assert.equal(money(cards["v3-17"]), "$242.82 raised$1,197.18 to go");
  // A row without organizer fields keeps its tag alone, never an empty pill.
  assert.doesNotMatch(cards["v3-15"], /cause-card-organizer/);
  assert.equal(money(cards["v3-15"]), "$528.00 raised$132.00 to go");
  // The photos are read after the cards are drawn, and not at all on a slow or data-saving connection.
  assert.match(read("../components/HomeCausePicks.tsx"), /usePublicAccountPhotos\(picks\.map\(\(\{ cause \}\) => cause\.organizer\?\.wallet\), useConnectionAllowsExtras\(\)\)/);
  // In every language the words around the figures are the Causes cards' own.
  assert.match(render(usdc, { locale: "id" }), /<b>\$467\.46<\/b> terkumpul<\/span><span class="toGo">[^<]*\$982\.54/);
  // An earlier XLM cause once lists read in dollars, with no usable quote: "Value unavailable", never a made-up figure.
  const legacy = render([cause("9", "Clinic transport", { recentDonorCount: 9 })], { dollarsOnly: true });
  assert.match(legacy, /<span class="money"><span>Value unavailable<\/span>/);
});

test("in vi the All pill drops its label in the 104-114px gap; a chosen category keeps its name", () => {
  assert.match(css, /@container \(max-width: 113\.98px\) \{ \.categoryButton\[data-all\]:lang\(vi\) > span \{ display: none; \} \}/);
  assert.match(read("../components/HomeCausePicks.tsx"), /className: styles\.categoryButton, \.\.\.value === "All" && \{ "data-all": true \}/);
});

// Opsi 3 Kolase (owner, 16 Dec 2026): "don't forget Home has Trending, New and Almost there". Every pick hands its
// photos to the frame, the cover first; a cause with only a cover hands that one.
test("every pick, Trending, New and Almost there, hands its cover and the cause's next photos to the photo frame", () => {
  const photos = (id: string) => ({ coverSrc: `https://media.example/${id}-0.jpg`, morePhotos: [`https://media.example/${id}-1.jpg`, `https://media.example/${id}-2.jpg`] });
  const html = render(live.map(item => item.id === "3" ? { ...item, coverSrc: "https://media.example/3-0.jpg" } : { ...item, ...photos(item.id) }));
  const cards = cardsOf(html).map(({ attributes, inner }) => ({ pick: /data-pick="(\w+)"/.exec(attributes)![1], inner, id: /media\.example\/(\d+)-0\.jpg/.exec(inner)?.[1] ?? "" }));
  assert.deepEqual(cards.map(card => card.pick), ["trending", "new", "almost"]);
  const single = cards.find(card => card.id === "3");
  if (single) assert.match(single.inner, /<span data-collage="https:\/\/media\.example\/3-0\.jpg"><img src="https:\/\/media\.example\/3-0\.jpg" alt="" class="cover"/);
  for (const { id, inner } of cards.filter(card => card.id !== "3")) {
    assert.match(inner, new RegExp(`<span data-collage="https://media\\.example/${id}-0\\.jpg https://media\\.example/${id}-1\\.jpg https://media\\.example/${id}-2\\.jpg"><img src="https://media\\.example/${id}-0\\.jpg" alt="" class="cover"`));
  }
  assert.match(read("../components/HomeCausePicks.tsx"), /<CauseCollage photos=\{\[cause\.coverSrc, \.\.\.cause\.morePhotos \?\? \[\]\]\}/);
});

test("under the guest welcome no cover is fetched ahead of the welcome's own buttons; without it the first cover comes first", () => {
  const causes = live.map(item => ({ ...item, coverSrc: `/c/${item.id}.jpg` }));
  const covers = (html: string) => [...html.matchAll(/<img src="\/c\/[^>]*>/g)].map(([tag]) => ({ lazy: tag.includes('loading="lazy"'), first: /fetchPriority="high"/i.test(tag) }));
  const under = covers(render(causes, { welcome: true })), home = covers(render(causes));
  assert.ok(home.length > 1);
  assert.deepEqual(under, home.map(() => ({ lazy: true, first: false })));
  assert.deepEqual(home, home.map((_, index) => ({ lazy: false, first: index === 0 })));
});
