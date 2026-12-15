import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { causesCopy } from "../lib/i18n/causes-catalog.ts";
import * as homeCampaigns from "../lib/home-campaigns.ts";
import { CAUSE_CATEGORIES } from "../lib/cause-categories.ts";
import { PROTOTYPE_CATEGORY_ASSETS } from "../lib/prototype-causes.ts";
import type { HomeCause } from "../lib/home-campaigns.ts";

// Home's cause picks (prototype `HomePicks` and `CategoryButton`), rendered with their real data helpers. The Radix
// popover is drawn open, so the Category dropdown's tiles are in the markup.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const code = ts.transpileModule(read("../components/HomeCausePicks.tsx"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const css = read("../components/HomeCausePicks.module.css");
const icons = new Proxy({}, { get: (_target, name) => function Icon() { return React.createElement("svg", { "data-icon": String(name) }); } });
const passthrough = ({ children }: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, children);
const popover = {
  Root: passthrough, Portal: passthrough,
  Trigger: ({ children, ...props }: Record<string, unknown>) => React.createElement("button", { type: "button", "aria-label": props["aria-label"] }, children as React.ReactNode),
  Content: ({ children, ...props }: Record<string, unknown>) => React.createElement("div", { role: "dialog", "aria-label": props["aria-label"], "data-popover": "" }, children as React.ReactNode),
};

function render(causes: HomeCause[], { locale = "en", search = "", loading = false } = {}) {
  const picks = {} as { default: React.ComponentType<Record<string, unknown>> };
  runInNewContext(code, {
    exports: picks,
    require(name: string) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/link") return { default: ({ href, children, prefetch, ...props }: Record<string, unknown>) =>
        React.createElement("a", { href, "data-prefetch": String(prefetch), ...props }, children as React.ReactNode) };
      if (name === "next/image") return { default: ({ src, alt }: Record<string, unknown>) => React.createElement("img", { src, alt }) };
      if (name === "@radix-ui/react-popover") return popover;
      if (name === "@remixicon/react") return icons;
      if (name === "next/navigation") return { usePathname: () => "/app", useRouter: () => ({ push() {} }), useSearchParams: () => new URLSearchParams(search) };
      // The resized-photo <img> (scripts/media-performance.test.mts covers it); with no public bucket configured here it
      // draws the file as given, as the plain <img> did.
      if (name === "@/components/ui/MediaImg") return { default: ({ src, alt, ...rest }: Record<string, unknown>) => {
        for (const prop of ["sizes", "minWidth", "maxWidth"]) delete rest[prop];
        return React.createElement("img", { src, alt, ...rest });
      } };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      // The figure rolls through MoneyFlow (@number-flow/react); here it is its plain text.
      if (name === "@/components/ui/MoneyFlow") return { default: function MoneyFlow({ value }: { value: string }) { return value; } };
      if (name === "@/lib/home-campaigns") return homeCampaigns;
      if (name === "@/components/CausePeek") return { default: () => null };
      // The photo frame (Opsi 3 Kolase) is measured in the browser; drawn here, it is its cover, with the photos it was given.
      if (name === "@/components/ui/CauseCollage") return { default: ({ photos, draw }: { photos: string[]; draw: (src: string, sizes: string | null) => React.ReactNode }) =>
        React.createElement("span", { "data-collage": photos.join(" ") }, draw(photos[0], null)) };
      if (name === "@/lib/i18n/revamp-home") return { homeCopy };
      if (name === "@/lib/prototype-causes") return { PROTOTYPE_CATEGORY_ASSETS };
      if (name === "./HomeCausePicks.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      throw new Error(`Unexpected HomeCausePicks dependency: ${name}`);
    },
  });
  return renderToStaticMarkup(React.createElement(picks.default, { causes, listed: causes.length > 0, now: String(NOW), loading, unavailable: false, onRetry() {} }));
}

const NOW = 1_800_000_000;
const DAY = 86_400;
function cause(id: string, title: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title, category: "Medical", coverSrc: null, createdAt: String(NOW - 40 * DAY), fundingDeadline: String(NOW + DAY),
    goal: "1000000000", netTotal: "100000000", recentDonorCount: 0, ...fields };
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
const tiles = (html: string) => [...html.matchAll(/<button type="button" role="radio" aria-checked="(true|false)"[^>]*>(.*?)<\/button>/g)]
  .map(([, checked, inner]) => ({ checked: checked === "true", label: inner.replace(/<[^>]+>/g, "").replaceAll("&amp;", "&"), art: /<img src="([^"]+)"/.exec(inner)?.[1] ?? null }));

// Owner recording, 10 Dec 2026: the placeholder was three tiles in a 2 + 1 grid, a shape the picks never take. The grid
// spans its first child, so that child is a tile (1 + 2, as three picks draw), and the spoken line comes after them.
test("the loading picks shimmer in the shape three picks take: the first tile spans the row", () => {
  const html = render([], { loading: true });
  assert.match(html, /data-testid="home-cause-picks-loading"><span class="tileSkeleton sl-skel" aria-hidden="true"><\/span>/);
  assert.match(html, /<span class="sr-only">Loading Testnet causes…<\/span><\/div>/);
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

test("a pick card keeps its bar and figure inside the card: the title takes the room left, in whole lines", () => {
  const html = render(live);
  const cards = [...html.matchAll(/<button type="button" class="tile"[^>]*data-testid="home-cause-pick"[^>]*>(.*?)<\/button>/g)].map(match => match[1]);
  assert.equal(cards.length, 3);
  for (const card of cards) {
    assert.match(card, /<span class="body"><span class="titleBox"><span class="title">[^<]+<\/span><\/span><span class="foot"><span class="progress" role="img" aria-label="[^"]+ of goal">/);
  }
  assert.match(cards[2], /aria-label="78\.89% of goal"/);
  assert.match(cards[2], /<span aria-hidden="true">78\.89%<\/span>/);
  // A re-read that moves the total rolls the figure (MoneyFlow) and slides the bar with it, as a transform (owner, 10 Dec 2026).
  assert.match(cards[2], /<span class="progress" role="img" aria-label="78\.89% of goal"><span style="translate:-21\.11% 0"><\/span><\/span>/);
  assert.match(read("../components/HomeCausePicks.tsx"), /<span aria-hidden="true"><MoneyFlow value=\{progressLabel\} \/><\/span>/);
  assert.match(css, /^\.progress > span \{[^}]*transition: translate 900ms cubic-bezier\(0\.32, 0\.72, 0, 1\); \}/m);
  // The card packs from its foot, so a card too short for everything gives up its tag, not its bar.
  assert.match(css, /^\.tile \{[^}]*flex-direction: column; justify-content: flex-end; gap: 4px; padding: 8px 10px 9px;[^}]*overflow: hidden;/m);
  // The body is never shorter than the bar's row (min-height stays auto), the title's box takes what is left.
  assert.match(css, /^\.body \{ display: flex; flex: 1 1 0; width: 100%; min-width: 0; flex-direction: column; \}/m);
  // iPad Safari sized the body to its content ("1.89%"), cutting the title to "Glov…": every part takes the full width.
  assert.match(css, /^\.body > \.titleBox, \.body > \.foot \{ width: 100%; \}/m);
  assert.doesNotMatch(css, /^\.body \{[^}]*min-height/m);
  assert.match(css, /^\.titleBox \{ display: flex; flex: 1 1 0; min-height: 0; flex-direction: column; justify-content: flex-end; overflow: hidden; container-type: size; \}/m);
  assert.match(css, /^\.foot \{ flex: none;[^}]*margin-top: 6px; font-size: 14px; font-weight: 500; line-height: 16px;/m);
  // Prototype title 16/20, two lines where they fit, one where only one does, none where not even that.
  assert.match(css, /^\.title \{ flex: none; display: -webkit-box;[^}]*-webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; font-size: 16px; font-weight: 600; line-height: 20px;/m);
  assert.match(css, /^@container \(max-height: 39\.98px\) \{ \.title \{ -webkit-line-clamp: 1; line-clamp: 1; \} \}/m);
  assert.match(css, /^@container \(max-height: 19\.98px\) \{ \.title \{ display: none; \} \}/m);
  // A short phone's single 13/16 line shows wherever 16 px are left.
  assert.match(css, /\[data-fit="short"\]\) \.title \{ -webkit-line-clamp:1; line-clamp:1; font-size:13px; line-height:16px; \}/);
  assert.match(css, /^@container \(min-height: 16px\) \{ :global\(\[data-fit="short"\]\) \.title \{ display:-webkit-box; \} \}/m);
});

test("a pick's figure reads one number format in every language, as the amounts beside it do (source, en-US)", () => {
  for (const locale of ["en", "tl", "id", "vi"]) {
    const html = render(live, { locale });
    assert.ok(html.includes(">78.89%<"), locale);
    assert.ok(!html.includes("78,89"), locale);
  }
});

test("in vi the All pill drops its label in the 104-114px gap; a chosen category keeps its name", () => {
  assert.match(css, /@container \(max-width: 113\.98px\) \{ \.categoryButton\[data-all\]:lang\(vi\) > span \{ display: none; \} \}/);
  assert.match(read("../components/HomeCausePicks.tsx"), /className=\{styles\.categoryButton\} data-all=\{value === "All" \|\| undefined\}/);
});

// Opsi 3 Kolase (owner, 16 Dec 2026): "don't forget Home has Trending, New and Almost there". Every pick hands its
// photos to the frame, the cover first; a cause with only a cover hands that one.
test("every pick, Trending, New and Almost there, hands its cover and the cause's next photos to the photo frame", () => {
  const photos = (id: string) => ({ coverSrc: `https://media.example/${id}-0.jpg`, morePhotos: [`https://media.example/${id}-1.jpg`, `https://media.example/${id}-2.jpg`] });
  const html = render(live.map(item => item.id === "3" ? { ...item, coverSrc: "https://media.example/3-0.jpg" } : { ...item, ...photos(item.id) }));
  const cards = [...html.matchAll(/<button type="button" class="tile" data-pick="(\w+)"[^>]*>(.*?)<\/button>/g)]
    .map(([, pick, inner]) => ({ pick, inner, id: /media\.example\/(\d+)-0\.jpg/.exec(inner)?.[1] ?? "" }));
  assert.deepEqual(cards.map(card => card.pick), ["trending", "new", "almost"]);
  const single = cards.find(card => card.id === "3");
  if (single) assert.match(single.inner, /<span data-collage="https:\/\/media\.example\/3-0\.jpg"><img src="https:\/\/media\.example\/3-0\.jpg" alt="" class="cover"/);
  for (const { id, inner } of cards.filter(card => card.id !== "3")) {
    assert.match(inner, new RegExp(`<span data-collage="https://media\\.example/${id}-0\\.jpg https://media\\.example/${id}-1\\.jpg https://media\\.example/${id}-2\\.jpg"><img src="https://media\\.example/${id}-0\\.jpg" alt="" class="cover"`));
  }
  assert.match(read("../components/HomeCausePicks.tsx"), /<CauseCollage className=\{styles\.collage\} photos=\{\[cause\.coverSrc, \.\.\.cause\.morePhotos \?\? \[\]\]\}/);
  assert.match(css, /^\.collage \{ z-index: -2; \}/m);
});
