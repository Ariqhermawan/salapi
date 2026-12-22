import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// The landing's two panels, comic and questions (owner, 23 Dec 2026). The English stands in index.html; comic.js puts the
// Indonesian or Filipino row of comic-words.js in its place. A line changed in one file and not in the other would stay
// English without a word, so this reads both.
const file = (name: string) => readFileSync(new URL(`../public/landing/${name}`, import.meta.url), "utf8");
const landing = file("index.html").replace(/<!--[^]*?-->/g, "");
const rows = (() => {
  const window: { COMIC_WORDS?: string[][] } = {};
  new Function("window", file("comic-words.js"))(window);
  return window.COMIC_WORDS!;
})();
const part = (from: string, to: string) => landing.slice(landing.indexOf(from), landing.indexOf(to, landing.indexOf(from)));
// The two regions whose alts and aria-labels comic.js translates.
const drawn = part('<div class="hero-scene">', "</main>") + part('<div class="below">', "<script");

/** Every line comic.js looks up: what an element marked data-t holds, and the alts and aria-labels of the drawings. */
function linesOnPage() {
  const lines: string[] = [];
  for (const open of landing.matchAll(/<(\w+)(?: [^>]*?)? data-t(?=[ >])[^>]*>/g)) {
    const start = open.index + open[0].length;
    let depth = 1;
    for (const tag of landing.slice(start).matchAll(new RegExp(`<(/?)${open[1]}[ >]`, "g"))) {
      depth += tag[1] ? -1 : 1;
      if (depth === 0) { lines.push(landing.slice(start, start + tag.index)); break; }
    }
  }
  for (const tag of drawn.matchAll(/<\w[^>]*>/g)) for (const name of ["alt", "aria-label"]) {
    if (name === "aria-label" && tag[0].includes("data-copy-aria=")) continue;
    const text = tag[0].match(new RegExp(` ${name}="([^"]+)"`))?.[1];
    if (text && text !== "Stellar") lines.push(text); // a name, the same in every language
  }
  return lines;
}

test("every line of the comic has an Indonesian and a Filipino one, and none is left over", () => {
  const lines = linesOnPage();
  assert.ok(lines.length > 60, `only ${lines.length} lines found`);
  const known = new Set(rows.map(([en]) => en));
  assert.deepEqual([...new Set(lines)].filter(line => !known.has(line)), [], "on the page, not in comic-words.js");
  assert.deepEqual([...known].filter(line => !lines.includes(line)), [], "in comic-words.js, not on the page");
  assert.equal(known.size, rows.length, "a line is written twice in comic-words.js");
  for (const row of rows) {
    assert.equal(row.length, 3, row[0]);
    assert.ok(row.every(text => text.trim()), row[0]);
    // The same tags in each language, so a bold name or a link is never lost.
    const tags = row.map(text => (text.match(/<\/?\w+/g) ?? []).sort().join());
    assert.deepEqual(tags, [tags[0], tags[0], tags[0]], row[0]);
  }
});

test("every drawing the comic names is there, and no other is shipped", () => {
  const sources = ["index.html", "comic.js", "comic.css"].map(file).join("\n");
  const named = new Set([...sources.matchAll(/\/landing\/comic\/([\w-]+\.webp)/g)].map(([, name]) => name));
  // The falling pictures of the finished jar are u-1 … u-N, named by comic.js as it draws them.
  const files = readdirSync(new URL("../public/landing/comic/", import.meta.url));
  assert.deepEqual([...named].filter(name => !files.includes(name)), [], "named, not there");
  assert.deepEqual(files.filter(name => !named.has(name) && !/^u-\d+\.webp$/.test(name)), [], "there, not named");
});

test("the comic belongs to the first page alone, says nothing it cannot keep, and moves only for those who want it", () => {
  assert.match(file("comic.css"), /\[data-lp='app'\] :is\(\.hero-scene, \.below\) \{ display: none; \}/);
  // Off the first screen: a drawing in the comic loads as it comes near.
  for (const [image] of part('<div class="below">', "<script").matchAll(/<img [^>]*>/g)) assert.match(image, / loading="lazy"/, image);
  assert.match(file("comic.js"), /prefers-reduced-motion: reduce/);
  // Testnet money: every place that names an amount to receive also says it is test money.
  assert.match(landing, /<b>100 USDC<\/b>test money/);
  assert.doesNotMatch(landing + JSON.stringify(rows), /\bguarantee|\bpasti untung|\bpassive income/i);
});
