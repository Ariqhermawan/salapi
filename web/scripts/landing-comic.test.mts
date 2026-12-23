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

// 24 Dec 2026: the browser measures the whole path again on each read of a place along it, so the 2,500 reads of one
// drawing, made twice, froze the landing for 1.5 s and more under its loading veil. comic.js keeps its own table instead.
test("the coin's way is worked out once with arithmetic, never read from the browser, and lies on the way as written", () => {
  const js = file("comic.js");
  for (const name of ["comic.js", "landing.js"]) assert.doesNotMatch(file(name), /getPointAtLength|getTotalLength/, name);
  // Drawn once as the page opens: the observer's first answer finds the same width.
  assert.match(js, /new ResizeObserver\(\(\) => \{ if \(comic\.clientWidth !== drawn\) drawPage\(\); \}\)\.observe\(comic\);/);

  const from = js.indexOf("  function measure("), to = js.indexOf("  let table = []");
  assert.ok(from > 0 && to > from);
  type Table = [number, number, number][];
  const { measure, pointAt } = new Function(`${js.slice(from, to)}\nreturn { measure, pointAt };`)() as {
    measure(path: string): Table; pointAt(table: Table, length: number): { x: number; y: number } };
  const ways = [...js.matchAll(/^ {4}"(M[^"]+)",$/gm)].map(([, way]) => way);
  assert.equal(ways.length, 2, "a computer's way and a phone's");
  for (const way of ways) {
    assert.match(way, /^M[\d. ]+(?:[CL][\d. ]+)+$/, "only the commands measure() knows");
    // The same way walked again here in 4,000 steps a piece, between its control points (de Casteljau).
    const steps = way.match(/[MCL][^MCL]*/g)!.map(step => ({ command: step[0], n: step.slice(1).trim().split(" ").map(Number) }));
    const walked: Table = [];
    let at = [0, 0], length = 0;
    const go = (point: number[]) => { length += walked.length ? Math.hypot(point[0] - at[0], point[1] - at[1]) : 0; walked.push([length, point[0], point[1]]); at = point; };
    const between = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const { command, n } of steps) {
      assert.equal(n.length, command === "C" ? 6 : 2, `${command}${n}`);
      if (command === "M") { go(n); continue; }
      const hull = [at, ...(command === "C" ? [n.slice(0, 2), n.slice(2, 4), n.slice(4)] : [n])];
      for (let i = 1; i <= 4000; i++) {
        let points = hull;
        while (points.length > 1) points = points.slice(1).map((point, j) => between(points[j], point, i / 4000));
        go(points[0]);
      }
    }
    const table = measure(way), total = table.at(-1)![0];
    assert.ok(Math.abs(total - length) < 0.1, `${total} long, walked ${length}`);
    let next = 0, worst = 0;
    for (let i = 0; i <= 2000; i++) {
      const goal = length * i / 2000, point = pointAt(table, goal);
      while (next < walked.length - 1 && walked[next][0] < goal) next++;
      worst = Math.max(worst, Math.hypot(point.x - walked[next][1], point.y - walked[next][2]));
    }
    // In hundredths of the page's width: 0.1 is 1.4 px on a 1440 px page, half the trail's own line.
    assert.ok(worst < 0.1, `a place is ${worst} away from the way`);
    assert.deepEqual(pointAt(table, 0), { x: steps[0].n[0], y: steps[0].n[1] });
    assert.deepEqual(pointAt(table, total + 1), { x: steps.at(-1)!.n.at(-2), y: steps.at(-1)!.n.at(-1) });
  }
});

test("the comic belongs to the first page alone, says nothing it cannot keep, and moves only for those who want it", () => {
  assert.match(file("comic.css"), /\[data-lp='app'\] :is\(\.hero-scene, \.below\) \{ display: none; \}/);
  // Off the first screen: a drawing in the comic loads as it comes near.
  for (const [image] of part('<div class="below">', "<script").matchAll(/<img [^>]*>/g)) assert.match(image, / loading="lazy"/, image);
  assert.match(file("comic.js"), /prefers-reduced-motion: reduce/);
  // Testnet money: every place that names an amount to receive also says it is test money.
  assert.match(landing, /<b>100 USDC<\/b>test money/);
  assert.doesNotMatch(landing + JSON.stringify(rows), /\bguarantee|\bpasti untung|\bpassive income/i);
  // Owner, 24 Dec 2026: the server still holds the wallets' keys, and the Disaster Vault is hidden.
  assert.doesNotMatch(landing + JSON.stringify(rows), /non-?custodial|\bvault\b/i);
});
