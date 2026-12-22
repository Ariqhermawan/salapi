import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { homeCauseHref, homeTickerDonations, parseHomeRecentDonations, type HomeCause, type HomePublicDonation } from "../lib/home-campaigns.ts";
import { HOME_LIVE_BOOT_SCRIPT, keepLiveMark, keepPublicCopy, readPublicCopy } from "../lib/home-public-copy.ts";
import { catalogFreshQuery, markCatalogFresh } from "../lib/catalog-fresh.ts";
import { validateMarketPrices, type MarketPriceResult } from "../lib/market-prices.ts";
import * as stroopsDisplay from "../lib/format-stroops-display.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as liveTicker from "../lib/ui/live-ticker.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const transpile = (path: string) => ts.transpileModule(read(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const amounts = {} as typeof import("../lib/ui/cause-amounts.ts");
runInNewContext(transpile("../lib/ui/cause-amounts.ts"), { exports: amounts,
  require: (name: string) => name === "@/lib/format-stroops-display" ? stroopsDisplay : name === "@/lib/market-prices" ? marketPrices : name === "@/lib/usdc-money" ? usdcMoney : (() => { throw new Error(name); })() });
const tickerCode = transpile("../components/HomeDonationTicker.tsx");
const css = read("../components/HomeDonationTicker.module.css");
const icon = (name: string) => function Icon() { return React.createElement("svg", { "data-icon": name }); };

function render(causes: HomeCause[], donations: Map<string, HomePublicDonation[]> | null, { locale = "en", prices = null as MarketPriceResult | null, dollarsOnly = false, hold = false } = {}) {
  const ticker = {} as { default: React.ComponentType<{ causes: HomeCause[]; donations?: Map<string, HomePublicDonation[]> | null; hold?: boolean }> };
  runInNewContext(tickerCode, {
    exports: ticker,
    require(name: string) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/link") return { default: ({ href, children, prefetch, ...props }: Record<string, unknown>) =>
        React.createElement("a", { href, "data-prefetch": String(prefetch), ...props }, children as React.ReactNode) };
      if (name === "@remixicon/react") return { RiImageLine: icon("image"), RiUser3Line: icon("person") };
      // The resized-photo <img> (scripts/media-performance.test.mts covers it); with no public bucket configured here it
      // draws the file as given, as the plain <img> did.
      if (name === "@/components/ui/MediaImg") return { default: ({ src, alt, ...rest }: Record<string, unknown>) => {
        for (const prop of ["sizes", "minWidth", "maxWidth"]) delete rest[prop];
        return React.createElement("img", { src, alt, ...rest });
      } };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: prices ?? { status: "unavailable" } }) };
      if (name === "@/components/XlmDisplayProvider") return { useCatalogDollarsOnly: () => dollarsOnly };
      if (name === "@/lib/i18n/revamp-home") return { homeCopy };
      if (name === "@/lib/home-campaigns") return { homeCauseHref, homeTickerDonations };
      if (name === "@/lib/market-prices") return { validateMarketPrices };
      if (name === "@/lib/ui/cause-amounts") return amounts;
      if (name === "@/lib/ui/live-ticker") return liveTicker;
      if (name === "./HomeDonationTicker.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
      if (instantTapStub(name)) return instantTapStub(name);
      throw new Error(`Unexpected ticker dependency: ${name}`);
    },
  });
  // React may lead with a preload hint for the first cause photo; only the strip's own markup is checked.
  return renderToStaticMarkup(React.createElement(ticker.default, { causes, donations, hold })).replace(/^(?:<link [^>]*\/>)+/, "");
}

const NOW = 1_796_352_267;
function cause(id: string, title: string, coverSrc: string | null = null): HomeCause {
  return { id, title, category: "Education", coverSrc, createdAt: String(NOW - 86_400), fundingDeadline: String(NOW + 86_400),
    goal: "100000000000", netTotal: "1000000000", recentDonorCount: 1 };
}
const anonymous = (id: string, stroops = "250000000"): HomePublicDonation => ({ id, amountStroops: stroops, createdAt: String(NOW - 60), display: { kind: "anonymous" } });
const named = (id: string, handle: string, stroops = "250000000"): HomePublicDonation =>
  ({ id, amountStroops: stroops, createdAt: String(NOW - 30), display: { kind: "public_handle", handle } });
function quote(): MarketPriceResult {
  const at = Math.floor(Date.now() / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: {
    xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5000 }, updatedAt: at },
    usdc: { prices: { usd: 1, php: 56, idr: 16000, vnd: 25000 }, updatedAt: at } } };
}
const items = (html: string): string[] => [...html.matchAll(/<a [^>]*>.*?<\/a>/g)].map(match => match[0]);

test("with no donation to show, the strip is left out (prototype: nothing rendered, no sample rows)", () => {
  const causes = [cause("v2-29", "A water tank"), cause("v2-26", "Compost bins")];
  assert.equal(render(causes, null), "");
  assert.equal(render(causes, new Map()), "");
  assert.equal(render([], new Map([["v2-29", [anonymous("1")]]])), "", "a donation for a cause Home does not show is not shown");
});

test("the strip pins Live, then each donation as face, name, 'gave $5 to', cause photo and title, drawn twice for the loop", () => {
  const causes = [cause("v2-29", "A water tank and pipe", "https://media.example/tank.jpg"), cause("v2-26", "Compost bins")];
  const html = render(causes, new Map([["v2-29", [named("1", "jamal_r")]], ["v2-26", [anonymous("1", "262500000")]]]), { prices: quote() });
  assert.match(html, /^<div class="row" role="group" aria-label="Live donations" data-live-ticker="" data-testid="home-donation-ticker">/);
  assert.match(html, /<span class="tag" aria-hidden="true"><span class="dot"><\/span><span class="word">Live<\/span><\/span>/);
  // The loop's time is measured from the drawn strip on the client (below), never counted from the donations: the
  // stylesheet's own time stands until then (owner, 4 Dec 2026: two donations raced past in twelve seconds).
  assert.match(html, /<div class="track" data-live-track="">/);
  assert.doesNotMatch(html, /--live-time/);
  const links = items(html);
  assert.equal(links.length, 4, "the two donations, then the same two again");
  assert.match(links[0], /href="\/cause\/v2-29"/);
  assert.match(links[0], /data-prefetch="false"/);
  assert.match(links[0], /<span class="face" aria-hidden="true">JR<\/span><b>@jamal_r<\/b><span>gave \$5<span class="sr-only">, market estimate,<\/span> to<\/span>/);
  assert.match(links[0], /<img src="https:\/\/media\.example\/tank\.jpg" alt="" class="thumb" width="46" height="32"/);
  assert.match(links[0], /<span>A water tank and pipe<\/span><\/a>$/);
  assert.match(links[1], /href="\/cause\/v2-26"/);
  assert.match(links[1], /<span class="face" aria-hidden="true"><svg data-icon="person"><\/svg><\/span><b>Anonymous<\/b><span>gave \$5\.25/);
  assert.match(links[1], /<span class="thumb thumbEmpty"><svg data-icon="image"><\/svg><\/span><span>Compost bins<\/span>/);
  assert.doesNotMatch(html, /@Anonymous|Testnet|≈|undefined|null/);
  // The copy is hidden from screen readers and from the keyboard; the first pass is not.
  for (const link of links.slice(0, 2)) { assert.doesNotMatch(link, /aria-hidden="true" tabindex/); assert.match(link, /data-testid="home-donation-ticker-item"/); }
  for (const link of links.slice(2)) { assert.match(link, /aria-hidden="true"/); assert.match(link, /tabindex="-1"/); assert.doesNotMatch(link, /data-testid/); }
});

test("a donor shown by @username shows their profile photo; without one their initials; Anonymous never a photo", () => {
  const photo = "/api/public/account-photo/jamal_r?v=AAAAAAAAAAAAAAAA";
  const withPhoto: HomePublicDonation = { ...named("1", "jamal_r"), display: { kind: "public_handle", handle: "jamal_r", photoUrl: photo } };
  const html = render([cause("v2-1", "Water tank"), cause("v2-2", "Compost bins")],
    new Map([["v2-1", [withPhoto, named("2", "rina_p")]], ["v2-2", [anonymous("1")]]]));
  // Each donation is drawn twice for the loop.
  assert.equal((html.match(/<img[^>]*data-testid="home-donation-ticker-photo"/g) ?? []).length, 2);
  assert.match(html, new RegExp(`<img src="${photo.replace(/[?]/g, "\\?")}" alt="" class="face"`));
  assert.match(html, />RP</); assert.match(html, /data-icon="person"/);

  // Only the exact public URL for that @username passes Home's parser; anything else is dropped.
  const parsed = parseHomeRecentDonations({ ok: true, page: { now: String(NOW), causes: [{ id: "1", recentDonors: [
    { id: "1", amountStroops: "10", createdAt: String(NOW - 9), display: { kind: "public_handle", handle: "jamal_r", photoUrl: photo } },
    { id: "2", amountStroops: "10", createdAt: String(NOW - 8), display: { kind: "public_handle", handle: "rina_p", photoUrl: photo } },
  ] }, { id: "2", recentDonors: [
    { id: "1", amountStroops: "10", createdAt: String(NOW - 7), display: { kind: "anonymous", photoUrl: photo } },
    { id: "2", amountStroops: "10", createdAt: String(NOW - 6), display: { kind: "public_handle", handle: "ana", photoUrl: "https://evil.example/a.jpg" } },
  ] }] } }, ["v2-1", "v2-2"]);
  assert.deepEqual(parsed.get("v2-1")?.map(row => row.display), [{ kind: "public_handle", handle: "rina_p" }, { kind: "public_handle", handle: "jamal_r", photoUrl: photo }]);
  assert.deepEqual(parsed.get("v2-2")?.map(row => row.display), [{ kind: "public_handle", handle: "ana" }, { kind: "anonymous" }]);
});

test("without a usable quote the strip says the XLM given, with no estimate note", () => {
  const html = render([cause("v2-29", "A water tank")], new Map([["v2-29", [anonymous("1")]]]));
  assert.match(items(html)[0], /<span>gave 25\.00 XLM to<\/span>/);
  assert.doesNotMatch(html, /market estimate|\$/);
});

test("eight causes at most, in Home's order, two donations each", () => {
  const causes = Array.from({ length: 10 }, (_, index) => cause(`v2-${40 - index}`, `Cause ${40 - index}`));
  const donations = new Map(causes.map(row => [row.id, [anonymous("1"), anonymous("2"), anonymous("3")]]));
  const html = render(causes, donations);
  const links = items(html);
  assert.equal(links.length, 8 * 2 * 2);
  assert.deepEqual(links.slice(0, 16).map(link => link.match(/href="([^"]+)"/)?.[1]).filter((href, index, all) => all.indexOf(href) === index),
    causes.slice(0, 8).map(row => `/cause/${row.id}`));
  assert.doesNotMatch(html, /--live-time/, "sixteen donations do not set a time of their own either");
});

test("the newest gift comes first across every cause, then the loop goes round (owner, 12 Dec 2026)", () => {
  const at = (id: string, seconds: number): HomePublicDonation => ({ ...anonymous(id), createdAt: String(NOW - seconds) });
  const causes = [cause("v3-3", "Three"), cause("v3-2", "Two"), cause("v3-1", "One")];
  const donations = new Map([["v3-3", [at("a", 300), at("b", 900)]], ["v3-2", [at("c", 10), at("d", 600)]], ["v3-1", [at("e", 100)]]]);
  assert.deepEqual(homeTickerDonations(causes, donations, false).map(({ donation }) => donation.id), ["c", "e", "a", "d", "b"]);
  const html = render(causes, donations);
  assert.deepEqual([...html.matchAll(/data-live-key="([^"]+)"/g)].map(match => match[1]), ["v3-2:c", "v3-1:e", "v3-3:a", "v3-2:d", "v3-3:b"],
    "only the first pass carries the keys the strip resumes by");
});

test("the strip goes on from where it would be: leaving Home and coming back never starts it over", () => {
  const { liveTickerPosition } = liveTicker;
  const items = [{ key: "c", left: 0 }, { key: "e", left: 300 }, { key: "a", left: 620 }];
  // The first visit starts at the newest gift.
  const first = liveTickerPosition(items, 900, 30, null, 1_000);
  assert.deepEqual(first, { position: 0, clock: { key: "c", into: 0, at: 1_000 } });
  // Ten seconds later (Home left and opened again) it stands 300 px on, at the next gift, not back at the first.
  const back = liveTickerPosition(items, 900, 30, first.clock, 11_000);
  assert.equal(back.position, 300);
  assert.deepEqual(back.clock, { key: "e", into: 0, at: 11_000 });
  // Round the end of a pass it carries on from the start.
  assert.equal(liveTickerPosition(items, 900, 30, { key: "a", into: 250, at: 0 }, 2_000).position, 30);
  // A new gift joins at the start of the loop: the one being read keeps its place on screen.
  const grown = [{ key: "n", left: 0 }, ...items.map(item => ({ ...item, left: item.left + 280 }))];
  const kept = liveTickerPosition(grown, 1_180, 30, { key: "e", into: 40, at: 5_000 }, 5_000);
  assert.equal(kept.position, 620);
  assert.deepEqual(kept.clock, { key: "e", into: 40, at: 5_000 });
  // A gift that left the strip starts it at the newest again.
  assert.equal(liveTickerPosition(items, 900, 30, { key: "gone", into: 10, at: 0 }, 9_000).position, 0);
  // Nothing laid out: nowhere to go.
  assert.equal(liveTickerPosition([], 0, 30, first.clock, 9_000).position, 0);
});

test("the strip is placed through its running slide before the first paint, again for other donations or another loop time", () => {
  assert.match(read("../components/HomeDonationTicker.tsx"), /useLayoutEffect\(\(\) => \{\s*if \(track\.current && seconds !== null\) placeLiveTicker\(track\.current, seconds\);\s*\}, \[seconds, shown\]\);/);
  const source = read("../lib/ui/live-ticker.ts");
  assert.match(source, /track\.getAnimations\(\)\[0\]/);
  assert.match(source, /slide\.currentTime = placed\.position \/ \(pass \/ seconds\) \* 1000;/);
});

test("the strip slides at one reading speed: its loop's time is one pass's measured width at 32 px a second, 12 s at least", () => {
  const { liveTickerSeconds, LIVE_TICKER_PX_PER_SECOND, LIVE_TICKER_MIN_SECONDS } = liveTicker;
  assert.equal(LIVE_TICKER_PX_PER_SECOND, 32);
  assert.equal(LIVE_TICKER_MIN_SECONDS, 12);
  // Two long donations (about 1,010 px a pass) take about half a minute, where the old count gave them twelve seconds.
  assert.equal(liveTickerSeconds(1010), 31.6);
  assert.equal(liveTickerSeconds(640), 20);
  // The speed is the same however many donations there are: twice the width, twice the time.
  assert.equal(liveTickerSeconds(4800), 150);
  assert.equal(1010 / liveTickerSeconds(1010)!, 1010 / 31.6);
  for (const width of [480, 1200, 2400, 5000]) assert.ok(Math.abs(width / liveTickerSeconds(width)! - 32) < 0.1, `${width} px`);
  // A short strip never comes round in under twelve seconds.
  assert.equal(liveTickerSeconds(120), 12);
  assert.equal(liveTickerSeconds(384), 12);
  assert.equal(liveTickerSeconds(385), 12);
  assert.equal(liveTickerSeconds(400), 12.5);
  // Nothing laid out yet: no time.
  for (const width of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(liveTickerSeconds(width), null);
});

test("the strip measures half its doubled track now and again on every resize, and stops watching when it goes", () => {
  const observers: { callback: () => void; targets: unknown[]; disconnected: boolean }[] = [];
  class FakeObserver {
    record: { callback: () => void; targets: unknown[]; disconnected: boolean };
    constructor(callback: () => void) { this.record = { callback, targets: [], disconnected: false }; observers.push(this.record); }
    observe(target: unknown) { this.record.targets.push(target); }
    disconnect() { this.record.disconnected = true; }
  }
  const track = { scrollWidth: 2 * 1010 };
  const reports: (number | null)[] = [];
  const stop = liveTicker.watchLiveTicker(track, seconds => reports.push(seconds), FakeObserver);
  assert.deepEqual(reports, [31.6], "measured at once, before the first paint");
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].targets, [track]);
  // Another language, or the short phone's smaller type: the track's width changes and the time follows.
  track.scrollWidth = 2 * 1280;
  observers[0].callback();
  track.scrollWidth = 2 * 200;
  observers[0].callback();
  assert.deepEqual(reports, [31.6, 40, 12]);
  stop();
  assert.equal(observers[0].disconnected, true);
  // Without ResizeObserver the first measure stands.
  const once: (number | null)[] = [];
  liveTicker.watchLiveTicker({ scrollWidth: 2 * 640 }, seconds => once.push(seconds), undefined)();
  assert.deepEqual(once, [20]);
  // The component measures before paint, again for other donations or another language, and keeps no count-based time.
  const source = read("../components/HomeDonationTicker.tsx");
  assert.match(source, /useLayoutEffect\(\(\) => \{\s*const element = track\.current;\s*if \(!element\) return;\s*return watchLiveTicker\(element, setSeconds\);\s*\}, \[shown, locale\]\);/);
  assert.match(source, /<div ref=\{track\} className=\{styles\.track\} style=\{style\} data-live-track="">/);
  assert.doesNotMatch(source, /items\.length \* 4|Math\.max\(12,/);
});

test("every word on the strip is translated: Live, Anonymous, gave, to, the estimate note and the group label", () => {
  const causes = [cause("v2-29", "A water tank")];
  const donations = new Map([["v2-29", [anonymous("1")]]]);
  const expected = {
    tl: ["Mga live na donasyon", "Live na", "Hindi nagpakilala", "nagbigay ng $5", "tantiya sa merkado", " sa<"],
    id: ["Donasi LIVE", "LIVE", "Anonim", "memberi $5", "estimasi pasar", " untuk<"],
    vi: ["Quyên góp trực tiếp", "Trực tiếp", "Ẩn danh", "đã tặng $5", "ước tính thị trường", " cho<"],
  };
  for (const [locale, words] of Object.entries(expected)) {
    const html = render(causes, donations, { locale, prices: quote() });
    for (const word of words) assert.ok(html.includes(word), `${locale}: ${word}`);
    assert.doesNotMatch(html, />Live<|Anonymous|gave|market estimate|Live donations/, locale);
  }
});

test("the strip's styles follow the prototype: 48 px strip, 32 px face, 46 x 32 thumbnail, short-phone sizes, motion rules", () => {
  assert.match(css, /\.row \{[^}]*height: 48px;[^}]*margin: 12px 0 0;[^}]*border-radius: 24px;[^}]*background: #476cff1a;/);
  assert.match(css, /\.dot \{[^}]*width: 8px; height: 8px;[^}]*background: #fb3748; animation: liveDot 1600ms ease-in-out infinite;/);
  assert.match(css, /\.word \{[^}]*color: #fb3748; font-size: 11px; font-weight: 600; line-height: 16px; letter-spacing: \.04em; text-transform: uppercase;/);
  assert.match(css, /\.window \{[^}]*mask-image: linear-gradient\(90deg, transparent, #000 14px, #000 calc\(100% - 28px\), transparent\);/);
  assert.match(css, /\.track \{ display: flex; width: max-content; animation: liveSlide var\(--live-time, 24s\) linear infinite; \}/);
  assert.match(css, /@keyframes liveSlide \{ to \{ transform: translateX\(-50%\); \} \}/);
  assert.match(css, /\.item \{[^}]*height: 48px;[^}]*gap: 8px; padding: 0 0 0 14px;[^}]*font-size: 14px;[^}]*line-height: 20px;[^}]*transition: scale 150ms ease-out;/);
  assert.match(css, /\.item:active \{ scale: \.96; \}/);
  assert.match(css, /\.face \{[^}]*width: 32px; height: 32px;[^}]*border-radius: 999px; background: var\(--sl-fill\);/);
  assert.match(css, /\.thumb \{ flex: none; width: 46px; height: 32px; border-radius: 4px; object-fit: cover; \}/);
  assert.match(css, /:global\(\[data-fit="short"\]\) > \.row \{ height: 42px; margin-top: 8px; border-radius: 21px; \}/);
  assert.match(css, /:global\(\[data-fit="short"\]\) > \.row \.item \{ height: 42px; gap: 6px; font-size: 13px; line-height: 18px; \}/);
  assert.match(css, /:global\(\[data-fit="short"\]\) > \.row \.face \{ width: 28px; height: 28px; font-size: 11px; \}/);
  assert.match(css, /:global\(\[data-fit="short"\]\) > \.row \.thumb \{ width: 40px; height: 28px; \}/);
  // Hover pauses only where a pointer hovers; focus pauses everywhere.
  assert.match(css, /\.row:focus-within \.track \{ animation-play-state: paused; \}/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{ \.row:hover \.track \{ animation-play-state: paused; \} \}/);
  assert.doesNotMatch(css.replace(/@media \(hover: hover\) and \(pointer: fine\) \{[^\n]*\n/, ""), /:hover/);
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /\.dot, \.track \{ animation: none; \}/);
  assert.match(reduced, /\.window \{ overflow-x: auto; scrollbar-width: none; \}/);
  assert.match(reduced, /\.item\[aria-hidden="true"\] \{ display: none; \}/);
  assert.match(reduced, /\.item \{ transition: none; \}/);
});

test("Home reads the strip as soon as the picks are known, beside the wallet card, and keeps it with its causes", () => {
  const page = read("../app/page.tsx");
  const effect = page.slice(page.indexOf("useEffect(() => {\n    if (!tickerIds) return;"), page.indexOf("// Once Home has settled"));
  assert.match(page, /const tickerCauses = catalog\.status === "ready" \? homeTickerCauses\(openHomeCauses\(catalog\)\) : \[\];/);
  assert.match(page, /const tickerIds = tickerCauses\.map\(cause => cause\.id\)\.join\(","\);/);
  // The strip's row stands from the first paint only when the page itself came with a cause that has a donor.
  assert.match(page, /const stripComing = page !== null && tickerCauses\.some\(cause => cause\.donorCount\);/);
  // A public GET: it never waited on the wallet card's Server Action, so it no longer waits for the screen to settle.
  assert.doesNotMatch(effect, /whenScreenSettled/);
  assert.match(effect, /const request = new AbortController\(\);\s*readHomeRecentDonations\(tickerIds\.split\(","\)\.map\(id => \(\{ id \}\)\), request\.signal, giftAt\)/);
  // Owner, 12 Dec 2026: while Home is open a gift confirmed anywhere (the landing snapshot's Realtime push) reads it again.
  assert.match(effect, /\}, \[tickerIds, giftAt\]\);/);
  const live = page.slice(page.indexOf("const [giftAt, setGiftAt]"), page.indexOf("useEffect(() => {\n    if (!tickerIds) return;"));
  assert.match(live, /if \(!supabaseConfigured\(\)\) return;/);
  assert.match(live, /\.on\("postgres_changes", \{ event: "UPDATE", schema: "public", table: "landing_stats_snapshot" \}/);
  assert.match(live, /return \(\) => \{ void supabase\.removeChannel\(channel\); \};/);
  assert.match(effect, /return \(\) => \{ request\.abort\(\); \};/);
  // A re-read catalog with the same open causes keeps the strip it drew: it never drops out and comes back.
  assert.match(page, /recentDonations: recent && recent\.ids === tickerIds \? recent\.donations : null,/);
  // Owner decisions 1 and 2: the device's copy (under ten minutes) is drawn before the first paint, then read again.
  const layout = page.slice(page.indexOf("useLayoutEffect(() => {\n    if (lastPublic.catalog"), page.indexOf("// Each section reads on its own"));
  // A page load reads it at the time the boot script held the strip's row (lib/home-public-copy.ts). The row stays held
  // until the strip's own read answers or fails (owner, 13 Dec 2026: an older copy let the strip push the picks down).
  assert.match(layout, /const held = Number\(document\.documentElement\.dataset\.homeLive\);[\s\S]*if \(held > 0\) setLiveHeld\(true\);\s*const copy = readPublicCopy\(held > 0 \? held : undefined\);/);
  assert.doesNotMatch(layout, /removeAttribute/);
  assert.match(page, /const liveSettled = catalog\.status !== "loading" && \(!tickerIds \|\| recent\?\.ids === tickerIds \|\| recentFailed === tickerIds\);/);
  assert.match(page, /if \(!liveSettled\) return;\s*document\.documentElement\.removeAttribute\("data-home-live"\);\s*setLiveHeld\(false\);/);
  assert.match(page, /\.catch\(\(\) => \{ if \(!request\.signal\.aborted\) setRecentFailed\(tickerIds\);/);
  assert.match(page, /liveHold: \(liveHeld \|\| stripComing\) && !liveSettled,/);
  assert.match(read("../components/screens/PrototypeHomeScreen.tsx"), /hold=\{catalog\.status === "loading" \|\| !!liveData\?\.liveHold\}/);
  // The LIVE mark is kept in the same task as each copy the strip is drawn from, so no Home left in between leaves a
  // mark for another copy; and on mount and when the dollars-only rule changes.
  assert.match(page, /useEffect\(\(\) => \{ dollarsOnlyNow\.current = dollarsOnly; keepLiveMark\(dollarsOnly\); \}, \[dollarsOnly\]\);/);
  assert.match(page, /keepPublicCopy\("catalog", next\);\s*keepLiveMark\(dollarsOnlyNow\.current\);/);
  assert.match(page, /keepPublicCopy\("recent", \{ ids: tickerIds, donations: \[\.\.\.donations\] \}\);\s*keepLiveMark\(dollarsOnlyNow\.current\);/);
  assert.equal(page.match(/keepLiveMark\(/g)?.length, 3, "no other place keeps the mark");
  assert.match(page, /if \(figure\) keepPublicCopy\("vault", figure\);/);
  // The first reads still start together, before anything else.
  // The three reads start together; a stale first catalog read is read once more past the warm copies (lib/catalog-fresh.ts).
  assert.match(page, /setTimeout\(\(\) => \{\n\s*void loadWallet\(\); void loadVault\(\);\n\s*void loadCatalog\(\)\.then\(now => \{ if \(now && catalogStale\(now\)\) \{ readPastWarmCopies\(\); void loadCatalog\(\); \} \}\);\n\s*\}, 0\)/);
  assert.match(read("../components/screens/PrototypeHomeScreen.tsx"), /<HomeDonationTicker causes=\{openCauses\} donations=\{liveData\?\.recentDonations\} hold=\{catalog\.status === "loading" \|\| !!liveData\?\.liveHold\} \/>/);
});

test("a v3 gift is USDC, exactly; once the phase is `default` the strip shows no XLM at all (owner decision, 7 Dec 2026)", () => {
  const causes = [cause("v3-4", "Clean water"), cause("v2-29", "A water tank")];
  const donations = new Map([["v3-4", [anonymous("1", "20000000")]], ["v2-29", [anonymous("1")]]]);
  // `off` (and a preview): unchanged, and a v3 gift (never on Home before `default`) would read as dollars, not XLM.
  const off = render(causes, donations);
  assert.match(items(off)[0], /<span>gave \$2\.00 to<\/span>/);
  assert.match(items(off)[1], /<span>gave 25\.00 XLM to<\/span>/);
  for (const prices of [null, quote()]) {
    const html = render(causes, donations, { prices, dollarsOnly: true });
    assert.equal(items(html).length, 2, "only the v3 gift, drawn twice");
    assert.match(items(html)[0], /<span>gave \$2\.00 to<\/span>/);
    assert.doesNotMatch(html, /XLM|market estimate/);
  }
  assert.equal(render([cause("v2-29", "A water tank")], new Map([["v2-29", [anonymous("1")]]]), { prices: quote(), dollarsOnly: true }), "");
});

test("after this tab's own confirmed gift, Home still draws its kept copy at once and reads past the warm copies (owner, 10 Dec: A)", () => {
  const store = new Map<string, string>(), session = new Map<string, string>();
  const window = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } } };
  const sessionStorage = { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => { session.set(key, value); } };
  Object.assign(globalThis, { window, sessionStorage });
  try {
    const at = 1_800_000_000_000;
    const catalog = { status: "ready" as const, causes: [], now: "1800000000", listed: true };
    keepPublicCopy("catalog", catalog, at);
    keepPublicCopy("recent", { ids: "", donations: [] }, at);
    keepPublicCopy("vault", { balance: "225200000", asset: "USDC" }, at);
    markCatalogFresh(sessionStorage, `0a1b2c3d${"e".repeat(56)}`, at + 60_000);
    // No skeleton after a gift: the copy from before it is drawn, and the read behind it asks past the edge.
    const after = readPublicCopy(at + 2 * 60_000);
    assert.deepEqual(after.catalog?.value, catalog);
    assert.deepEqual(after.recent?.value, { ids: "", donations: [] });
    assert.equal(after.vault?.value.balance, "225200000");
    assert.equal(catalogFreshQuery(sessionStorage, at + 2 * 60_000), "&fresh=0a1b2c3d");
  } finally {
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  }
});

test("Home's public copy on the device: under ten minutes, well formed and same-origin photos only (owner decisions 1, 2)", () => {
  const store = new Map<string, string>();
  const window = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } } };
  Object.assign(globalThis, { window });
  try {
    const at = 1_800_000_000_000;
    const cause = { id: "v3-4", title: "Clean water", category: "Community", coverSrc: null, createdAt: "1700000000", fundingDeadline: "1900000000",
      goal: "1000000000", netTotal: "50000000", recentDonorCount: 1 };
    const catalog = { status: "ready" as const, causes: [cause], now: "1800000000", listed: true };
    const gift = { id: "g1", amountStroops: "10000000", createdAt: "1799999000", display: { kind: "public_handle" as const, handle: "ana", photoUrl: "/api/public/account-photo/ana" } };
    keepPublicCopy("catalog", catalog, at);
    keepPublicCopy("recent", { ids: "v3-4", donations: [["v3-4", [gift]]] }, at);
    keepPublicCopy("vault", { balance: "225200000", asset: "USDC" }, at + 1000);
    // Each part keeps its own time; all three are drawn while under ten minutes old.
    const copy = readPublicCopy(at + 9 * 60_000);
    assert.deepEqual(copy.catalog?.value, catalog);
    assert.deepEqual(copy.recent?.value.donations, [["v3-4", [gift]]]);
    assert.deepEqual(copy.vault, { at: at + 1000, value: { balance: "225200000", asset: "USDC" } });
    // Ten minutes or older, or from the future (a wrong clock): not drawn.
    const none = { catalog: undefined, recent: undefined, vault: undefined };
    assert.deepEqual(readPublicCopy(at + 10 * 60_000 + 1000), none);
    assert.deepEqual(readPublicCopy(at - 1), none);
    // A malformed part (a figure that is not whole units, a photo from another origin) is dropped alone.
    keepPublicCopy("catalog", { ...catalog, causes: [{ ...cause, netTotal: "5.5" }] }, at);
    keepPublicCopy("recent", { ids: "v3-4", donations: [["v3-4", [{ ...gift, display: { ...gift.display, photoUrl: "https://evil.example/a.png" } }]]] }, at);
    const partial = readPublicCopy(at + 1000);
    assert.equal(partial.catalog, undefined);
    assert.equal(partial.recent, undefined);
    assert.equal(partial.vault?.value.balance, "225200000");
    keepPublicCopy("recent", { ids: "v3-4", donations: [["v3-4", [{ ...gift, display: { ...gift.display, photoUrl: "//evil.example/a.png" } }]]] }, at);
    assert.equal(readPublicCopy(at + 1000).recent, undefined);
    // Unreadable storage reads as no copy.
    store.set("salapi:home-public:v1", "{not json");
    assert.deepEqual(readPublicCopy(at), {});
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

// A page load of Home never moves (12 Dec 2026): when this device's copy draws the strip at hydration, its row is held
// in the server's HTML by a boot script that runs before the first paint. A first-ever open holds nothing (decision 1).
test("while the catalog loads, the strip's row is held only for a page load whose copy draws it, never as an empty space", () => {
  const held = render([], null, { hold: true });
  assert.match(held, /^<div class="row hold" aria-hidden="true" data-live-hold="">/);
  assert.match(held, /<span class="word">Live<\/span>/);
  assert.doesNotMatch(held, /data-live-ticker|data-testid|role="group"/, "a held row is not the strip: no tests or readers find it");
  assert.equal(render([], null), "", "without the hold, nothing is drawn as before");
  // 22 Dec 2026: causes that came in the page's HTML are drawn before the strip's donations are read, so the row stands.
  assert.match(render([cause("v3-1", "One")], null, { hold: true }), /^<div class="row" aria-hidden="true" data-live-hold="drawn">/);
  assert.match(css, /\.hold \{ display: none; \}\n:global\(html\[data-home-live\]\) \.hold \{ display: flex; \}/);
  assert.match(read("../components/HomeCausePicks.module.css"),
    /:global\(html\[data-home-live\] \[data-fit="short"\] > \[data-live-hold\]\) \+ \.causes > \.heading \{ margin-top:8px; \}/);
});

test("the boot script marks <html data-home-live> before the first paint only while the copy Home reads then draws the strip", () => {
  assert.doesNotThrow(() => new Function(HOME_LIVE_BOOT_SCRIPT), "the boot script parses");
  const at = 1_800_000_000_000;
  const run = (copy: unknown, { now = at + 60_000, path = "/app", raw = undefined as string | undefined, broken = false } = {}) => {
    const attributes = new Map<string, string>();
    runInNewContext(HOME_LIVE_BOOT_SCRIPT, {
      location: { pathname: path },
      localStorage: { getItem: (key: string) => {
        if (broken) throw new Error("storage blocked");
        assert.equal(key, "salapi:home-public:v1");
        return raw ?? JSON.stringify(copy);
      } },
      document: { documentElement: { setAttribute: (name: string, value: string) => { attributes.set(name, value); } } },
      Date: { now: () => now },
    });
    return attributes.get("data-home-live") ?? null;
  };
  // live: [drawn while the kept donations are under ten minutes old, drawn once they are not].
  const copy = { catalog: { at, value: {} }, recent: { at: at + 1000, value: {} }, live: [true, false] };
  assert.equal(run(copy), String(at + 60_000), "the clock it held for is what Home reads the copy at");
  assert.equal(run(copy, { path: "/" }), String(at + 60_000));
  assert.equal(run({ ...copy, live: [false, true] }), null, "fresh donations that draw no strip hold nothing");
  // The donations ten minutes old while the catalog is not: Home draws the catalog's own donors, as the mark's second
  // answer says, so the row is held exactly when they draw the strip.
  const older = { catalog: { at: at + 5 * 60_000, value: {} }, recent: { at, value: {} } };
  const later = { now: at + 10 * 60_000 };
  assert.equal(run({ ...older, live: [false, true] }, later), String(at + 10 * 60_000));
  assert.equal(run({ ...older, live: [true, false] }, later), null);
  assert.equal(run({ catalog: copy.catalog, live: [false, true] }), String(at + 60_000), "no donations kept: the second answer");
  // Owner (13 Dec 2026): a catalog ten minutes or older still holds the row when this device last drew the strip, by
  // either answer; Home then draws the strip from its fresh read, the row held until that read answers.
  assert.equal(run(copy, { now: at + 10 * 60_000 }), String(at + 10 * 60_000));
  assert.equal(run({ ...copy, live: [false, true] }, { now: at + 60 * 60_000 }), String(at + 60 * 60_000));
  assert.equal(run({ ...copy, live: [false, false] }, { now: at + 10 * 60_000 }), null, "an old copy that drew no strip holds nothing");
  // A clock set back, no catalog, or no answer: nothing is held.
  assert.equal(run(copy, { now: at + 500 }), null);
  assert.equal(run({ recent: copy.recent, live: [true, true] }), null);
  assert.equal(run({ ...copy, live: null }), null);
  assert.equal(run({ ...copy, live: [] }), null);
  assert.equal(run({ ...copy, live: ["catalog", "recent"] }), null, "only a true answer holds");
  assert.equal(run({ catalog: copy.catalog, recent: copy.recent }), null, "a first open (no mark yet) holds nothing");
  // Only Home's own paths, and never a throw: blocked storage or a broken copy hold nothing.
  for (const path of ["/you", "/causes", "/landing"]) assert.equal(run(copy, { path }), null, path);
  assert.equal(run(null, { broken: true }), null);
  assert.equal(run(null, { raw: "{not json" }), null);
  assert.equal(run(null, { raw: "null" }), null);
  // It runs in <head> with the page's nonce, beside the other boot scripts (never 'unsafe-inline').
  assert.match(read("../app/layout.tsx"), /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: HOME_LIVE_BOOT_SCRIPT \}\} \/>\s*<\/head>/);
});

test("Home marks whether the next page load draws the strip, with the kept donations and without them, as it draws it", () => {
  const store = new Map<string, string>();
  const window = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } } };
  Object.assign(globalThis, { window });
  const live = () => (JSON.parse(store.get("salapi:home-public:v1") ?? "{}") as { live?: unknown }).live ?? null;
  try {
    const at = 1_800_000_000_000;
    const open = (id: string, recentDonors?: HomePublicDonation[]) => ({ id, title: id, category: "Community", coverSrc: null, createdAt: "1700000000",
      fundingDeadline: "1900000000", goal: "1000000000", netTotal: "50000000", recentDonorCount: 1, ...recentDonors ? { recentDonors } : {} });
    const gift = anonymous("g1", "10000000");
    keepPublicCopy("catalog", { status: "ready", causes: [open("v3-4")], now: "1800000000", listed: true }, at);
    keepLiveMark(false, at + 1000);
    assert.deepEqual(live(), [false, false], "no donation yet: the next load holds nothing");
    keepPublicCopy("recent", { ids: "v3-4", donations: [["v3-4", [gift]]] }, at);
    keepLiveMark(false, at + 1000);
    assert.deepEqual(live(), [true, false], "drawn from the kept donations, and not once they are ten minutes old");
    // Donations read for other causes than the catalog's are not drawn, so they hold nothing.
    keepPublicCopy("recent", { ids: "v3-9", donations: [["v3-9", [gift]]] }, at);
    keepLiveMark(false, at + 1000);
    assert.deepEqual(live(), [false, false]);
    // A catalog row's own donors draw the strip with the catalog alone.
    keepPublicCopy("catalog", { status: "ready", causes: [open("v2-7", [gift])], now: "1800000000", listed: true }, at);
    keepLiveMark(false, at + 1000);
    assert.deepEqual(live(), [true, true]);
    // Once the phase is `default` the strip is dollars only: a Cause v2 donation is not drawn, so nothing is held.
    keepLiveMark(true, at + 1000);
    assert.deepEqual(live(), [false, false]);
    // Read again with no donation, a cause draws none; once that read is ten minutes old, its row's own donors are drawn.
    keepPublicCopy("catalog", { status: "ready", causes: [open("v3-5", [gift])], now: "1800000000", listed: true }, at);
    keepPublicCopy("recent", { ids: "v3-5", donations: [["v3-5", []]] }, at);
    keepLiveMark(true, at + 1000);
    assert.deepEqual(live(), [false, true]);
    // A catalog ten minutes old draws nothing on the next load.
    keepLiveMark(true, at + 10 * 60_000);
    assert.equal(live(), null);
    keepPublicCopy("catalog", { status: "ready", causes: [open("v2-7", [gift])], now: "1800000000", listed: true }, at);
    // The copy's other parts are kept as they were.
    assert.equal(readPublicCopy(at + 1000).catalog?.value.causes[0]?.id, "v2-7");
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});
