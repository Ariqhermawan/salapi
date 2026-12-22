import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { RELEASE_NOTES, type ReleaseNote } from "../lib/release-notes.ts";
import { addDays, addMonths, historyDays, historyRange, joinNotes, monthCells, readArchive, wibToday, type HistoryNote } from "../lib/release-history.ts";
import { APP_VERSION, SEEN_KEY, markRead, servedNotes, startSeen, unreadNotes } from "../lib/whats-new.ts";
import { SHELL_COPY } from "../lib/i18n/app-shell.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const LOCALES = ["en", "tl", "id", "vi"] as const;

function store(init: Record<string, string> = {}) {
  const map = new Map(Object.entries(init));
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
}
const note = (id: number): ReleaseNote => ({ id, date: "2026-12-11", items: { en: [`n${id}`], tl: [`n${id}`], id: [`n${id}`], vi: [`n${id}`] } });
const NOTES = [note(7), note(6), note(5), note(4), note(3), note(2), note(1)];

test("release notes: ids only go down, dates never go up, every language says as much as English", () => {
  assert.ok(RELEASE_NOTES.length > 0);
  assert.ok(RELEASE_NOTES.length <= 30, "every first visit downloads this file: move the older notes with node --experimental-strip-types scripts/archive-release-notes.mts");
  RELEASE_NOTES.forEach((entry, i) => {
    const next = RELEASE_NOTES[i + 1];
    if (next) {
      assert.ok(entry.id > next.id, `id ${entry.id} must be above ${next.id}`);
      assert.ok(entry.date >= next.date, `${entry.date} before ${next.date}`);
    }
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(!Number.isNaN(Date.parse(`${entry.date}T00:00:00Z`)));
    const count = entry.items.en.length;
    assert.ok(count >= 1 && count <= 3, "one to three points per entry");
    for (const locale of LOCALES) {
      assert.equal(entry.items[locale].length, count, `${entry.id} ${locale}`);
      for (const item of entry.items[locale]) {
        assert.ok(item.trim().length > 0 && item.length <= 280, `${entry.id} ${locale}: ${item}`);
        assert.doesNotMatch(item, /\bQA\b|#\d+|\.tsx?\b/, "no QA, PR numbers or file names");
      }
    }
  });
});

test("a first start with no update and no sign-in is someone new: everything counts as read", () => {
  const s = store();
  assert.equal(startSeen(s, false, NOTES), 7);
  assert.equal(s.map.get(SEEN_KEY), "7");
  assert.deepEqual(unreadNotes(7, NOTES), []);
});

test("a first start of someone who used Salapi before leaves only the newest note unread", () => {
  const s = store();
  assert.equal(startSeen(s, true, NOTES), 6);
  assert.deepEqual(unreadNotes(6, NOTES).map(n => n.id), [7]);
});

test("a kept mark wins, broken marks are a first start, a broken store never throws", () => {
  assert.equal(startSeen(store({ [SEEN_KEY]: "3" }), true, NOTES), 3);
  assert.equal(startSeen(store({ [SEEN_KEY]: "abc" }), false, NOTES), 7);
  assert.equal(startSeen(store({ [SEEN_KEY]: "-1" }), true, NOTES), 6);
  const broken = { getItem: () => { throw Error("blocked"); }, setItem: () => { throw Error("blocked"); } };
  assert.equal(startSeen(broken, false, NOTES), 7);
  assert.doesNotThrow(() => markRead(broken, NOTES));
  assert.equal(startSeen(null, true, []), -1);
  assert.deepEqual(unreadNotes(-1, []), []);
});

test("unread is newest first and at most five; reading marks the newest", () => {
  assert.deepEqual(unreadNotes(0, NOTES).map(n => n.id), [7, 6, 5, 4, 3]);
  assert.deepEqual(unreadNotes(5, NOTES).map(n => n.id), [7, 6]);
  const s = store({ [SEEN_KEY]: "2" });
  markRead(s, NOTES);
  assert.equal(s.map.get(SEEN_KEY), "7");
});

test("every new phrase has three non-empty translations, and the hint names each language's Profile tab and row", () => {
  const phrases = ["What's new in Salapi", "What's new", "See what changed in recent updates", "You can read this again in Profile > What's new.", "Got it", "Close", "Small improvements behind the scenes.", "Hide details", "A new version of Salapi", "Later", "Your money stays safe on-chain.",
    "Last 30 days", "Loading older notes…", "Could not load older notes.", "No updates in the last 30 days.", "Pick a date", "Previous month", "Next month", "Show all {n}", "Try again"] as const;
  for (const phrase of phrases) {
    const row = SHELL_COPY[phrase];
    assert.equal(row.length, 3, phrase);
    row.forEach(text => assert.ok(text.trim(), phrase));
  }
  const [tl, id, vi] = SHELL_COPY["You can read this again in Profile > What's new."];
  const [rowTl, rowId, rowVi] = SHELL_COPY["What's new"];
  // The tab is Profile since 17 Dec 2026 (Ariq): the hint uses the bar's own word in each language.
  assert.ok(tl.includes(`Profile > ${rowTl}`) && id.includes(`Profil > ${rowId}`) && vi.includes(`Hồ sơ > ${rowVi}`));
});

test("wiring: one reader of justUpdated sets the mark, Home hosts the sheet, You keeps the history", () => {
  const shell = read("../components/AppShell.tsx");
  assert.match(shell, /const version = appUpdate\.justUpdated\(\);[\s\S]{0,600}startSeen\(localStore\(\), Boolean\(version\) \|\| hasAuthCookie\(\)\);/);
  // Owner, 12 Dec 2026: an update with no note is quiet; What's new is the only thing an update ever shows.
  const effect = shell.slice(shell.indexOf("const version = appUpdate.justUpdated();"), shell.indexOf("const home = pathname"));
  assert.doesNotMatch(effect, /showToast/, "no version toast after an update");
  assert.match(read("../app/layout.tsx"), /<UpdateStrip[^\n]*\n\s*<WhatsNewOnHome \/>/);
  const sheet = read("../components/WhatsNewSheet.tsx");
  assert.match(sheet, /const home = pathname === "\/app" \|\| pathname === "\/";/);
  assert.match(sheet, /readGuards\(document, window\.sessionStorage, false\)/);
  assert.match(sheet, /guards\.sheetOpen \|\| guards\.pendingAction/);
  assert.match(sheet, /document\.visibilityState !== "visible"/);
  assert.doesNotMatch(sheet, /dangerouslySetInnerHTML/);
  const you = read("../components/screens/SettingsScreen.tsx");
  assert.match(you, /title=\{c\.checkForUpdates\}[\s\S]*title=\{shellCopy\(locale, "What's new"\)\}/, "the row sits under Check for updates");
  assert.match(you, /onClick=\{\(\) => \{ markRead\(localStore\(\)\); setWhatsNewOpen\(true\); \}\}/);
  assert.match(you, /icon=\{doodle\("whats-new"\)\}\s*title=\{shellCopy\(locale, "What's new"\)\}/, "its own doodle, not the Check for updates arrows");
  assert.ok(existsSync(new URL("../public/you-doodles/whats-new.png", import.meta.url)));
  assert.match(you, /<WhatsNewHistory open=\{whatsNewOpen\} onClose=/);
  assert.match(read("../../docs/product/plan-v42.md"), /\| What's new sesudah update \|[^\n]*Keputusan owner 11 Des 2026/);
});

test("in the web version the shared sheet (What's new among them) opens as a card in the window's middle, only there", () => {
  const css = readFileSync(new URL("../components/screens/AccountKit.module.css", import.meta.url), "utf8");
  const blocks = css.split("@media (min-width: 1024px) and (pointer: fine) {").slice(1);
  assert.equal(blocks.length, 2, "one block for the sheet, one for the toast");
  for (const block of blocks) {
    const rules = block.slice(0, block.indexOf("\n}\n")).split("\n").filter(line => /^\s+:global|^\s+\./.test(line));
    assert.ok(rules.length > 0);
    for (const line of rules) assert.match(line, /^\s+:global\(html\[data-view="web"\]\) /, line);
  }
  assert.match(css, /:global\(html\[data-view="web"\]\) \.sheet \{ width: min\(520px, 100% - 48px\);[^}]*margin: auto;/);
  assert.match(css, /:global\(html\[data-view="web"\]\) \.toast \{[^}]*max-width: min\(420px, 100% - 32px\); margin-inline: auto; \}/);
  // Home's own sheets follow, in a block of their own (they are portaled out of .liveHome).
  assert.match(readFileSync(new URL("../components/screens/PrototypeHomeScreen.module.css", import.meta.url), "utf8"),
    /@media \(min-width:1024px\) and \(pointer:fine\) \{\n  :global\(html\[data-view="web"\]\) \.backdrop \{ align-items:center; \}\n  :global\(html\[data-view="web"\]\) \.sheet \{ width:min\(480px, 100% - 48px\); margin:0 auto;/);
  // The phone sheet itself is unchanged: a bar from the bottom edge.
  assert.match(css, /^\.sheet \{ position: relative; width: 100%;[^}]*border-radius: 24px 24px 0 0;/m);
  assert.match(readFileSync(new URL("../components/WhatsNewSheet.tsx", import.meta.url), "utf8"), /import \{ BottomSheet \} from "@\/components\/screens\/AccountKit";/);
});

test("reading never lowers the mark: an older build or a card that read newer notes never brings old notes back", () => {
  const s = store({ [SEEN_KEY]: "9" });
  markRead(s, NOTES);
  assert.equal(s.map.get(SEEN_KEY), "9");
  markRead(s, [note(10), ...NOTES]);
  assert.equal(s.map.get(SEEN_KEY), "10");
});

test("the notes a newer deployment sends are read as untrusted data, and the running build's own never count", () => {
  const raw = [note(5), note(9), note(8), note(7), note(6), note(10)];
  // Above `since` only (Catatu's rule), newest first, at most five of what was sent.
  assert.deepEqual(servedNotes(raw, 6).map(n => n.id), [9, 8, 7]);
  assert.deepEqual(servedNotes(raw, 9).map(n => n.id), []);
  for (const bad of [null, undefined, "x", {}, 7]) assert.deepEqual(servedNotes(bad, 0), [], String(bad));
  const broken = [
    { id: "11", date: "2026-12-17", items: { en: ["a"] } }, { id: 1.5, date: "2026-12-17", items: { en: ["a"] } },
    { id: 12, date: "17 Dec", items: { en: ["a"] } }, { id: 13, date: "2026-13-45", items: { en: ["a"] } },
    { id: 14, date: "2026-12-17", items: { en: [] } }, { id: 15, date: "2026-12-17" }, null,
  ];
  assert.deepEqual(servedNotes(broken, 0), []);
  const [only] = servedNotes([{ id: 20, date: "2026-12-17", items: { en: ["One", 2, " ", "<b>x</b>", "Four"], id: ["Satu"], vi: "x" } }], 0);
  assert.deepEqual(only.items.en, ["One", "<b>x</b>", "Four"], "plain strings only, three at most; markup stays text");
  assert.deepEqual(only.items.id, ["Satu"]);
  assert.deepEqual(only.items.tl, only.items.en, "a missing language falls back to English");
  assert.deepEqual(only.items.vi, only.items.en);
  assert.equal(servedNotes([{ id: 21, date: "2026-12-17", items: { en: ["x".repeat(2000)] } }], 0)[0].items.en[0].length, 600);
});

test("a newer build's notes reach the running app with its stamp, above this build's newest note", async () => {
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, document: g.document, fetch: g.fetch };
  const asked: string[] = [];
  const newest = RELEASE_NOTES[0].id;
  g.window = { location: { pathname: "/app", search: "" } };
  g.document = { visibilityState: "visible", addEventListener: () => {} };
  g.fetch = async (url: string) => {
    asked.push(url);
    return { ok: true, json: async () => ({ version: "4.2.0 · abc1234", build: "dpl_newer_1", notes: [note(newest + 1), note(newest)] }) };
  };
  try {
    const { appUpdate } = await import("../lib/app-update.ts");
    appUpdate.init({ version: APP_VERSION, build: "dpl_running" });
    assert.equal(await appUpdate.check(), "ready");
    assert.match(asked[0], new RegExp(`^/version\\.json\\?since=${newest}&t=\\d+$`));
    assert.deepEqual(appUpdate.notes().map(n => n.id), [newest + 1], "this build's own newest note is never what the update brings");
    assert.equal(appUpdate.next(), "4.2.0", "a commit code in an older deployment's version is never shown");
  } finally { Object.assign(g, saved); }
});

test("the stamp route sends this deployment's notes above ?since, and none without it", () => {
  const route = read("../app/version.json/route.ts");
  assert.match(route, /const notes = since && \/\^\\d\{1,6\}\$\/\.test\(since\) \? unreadNotes\(Number\(since\)\) : \[\];/);
  assert.match(route, /Response\.json\(\{ version: APP_VERSION, commit: appCommit\(\), build: appBuild\(\), notes \}/);
  assert.deepEqual(unreadNotes(RELEASE_NOTES[0].id), [], "an app on this build gets no notes back");
});

test("people see v4.2.<newest note>; the commit is for the team and never drawn", () => {
  assert.equal(APP_VERSION, `v4.2.${RELEASE_NOTES[0].id}`, "a change people notice raises the number by itself");
  // One source: no screen writes a version of its own, and the commit goes only to /version.json and the feedback page.
  const files = ["app", "components", "lib"].flatMap(dir => (readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }) as string[])
    .filter(file => /\.tsx?$/.test(file)).map(file => `${dir}/${file.replaceAll("\\", "/")}`));
  const using = (pattern: RegExp) => files.filter(file => pattern.test(read(`../${file}`))).sort();
  assert.deepEqual(using(/["'`]v?4\.2\.\d/), []);
  assert.deepEqual(using(/appCommit\(/), ["app/version.json/route.ts", "app/you/feedback/page.tsx", "lib/app-version.ts"]);
  const feedback = read("../components/screens/YouFeedbackScreen.tsx");
  assert.match(feedback, /\[p\.techVersion, APP_VERSION\]/);
  assert.deepEqual(feedback.match(/^.*\bcommit\b.*$/gm)?.map(line => line.trim()), [
    "export default function YouFeedbackScreen({ commit, about }: {", "/** The deployed commit, sent with the note for the team and never drawn: people see the version. */", "commit?: string;",
    '// "Technical info is sent along": the same four facts the sheet shows travel with the note, then the commit and what it is about.',
    "if (commit) facts.push(`Commit: ${commit}`);",
  ], "sent with the note, on no line that draws");
});

test("the update card is Catatu's: versions, What's new folded open in the card, Later and Update; opened notes are read", () => {
  const shell = read("../components/AppShell.tsx");
  const card = shell.slice(shell.indexOf("export function UpdateStrip"), shell.indexOf("export function TopFade"));
  assert.match(card, /useState<typeof served \| null>\(null\);[\s\S]*const notesOpen = openedNotes === notes;/, "folded at first, as Catatu's card, and again for an even newer build");
  assert.match(card, /const toggleNotes = \(open: boolean\) => \{ if \(open\) markRead\(localStore\(\), notes\); setOpenedNotes\(open \? notes : null\); \};/,
    "notes opened in the card are read, even when a tab tap loads the newer build instead of Update");
  assert.equal(card.split("markRead(").length, 2, "unopened ones still reach Home's What's new");
  assert.match(card, /aria-expanded=\{notesOpen\} aria-controls=\{notesId\}/);
  assert.match(card, /event\.key !== "Escape" \|\| !notesOpen\) return;\s*event\.preventDefault\(\);\s*toggleNotes\(false\);\s*more\.current\?\.focus\(\);/);
  assert.match(card, /shellCopy\(locale, notesOpen \? "Hide details" : "What's new"\)/);
  assert.match(card, /<ReleaseNoteList notes=\{notes\} \/>/);
  assert.match(card, /"Installed \{version\}", \{ version: stamp\.version \}/);
  assert.match(card, /<button type="button" className=\{styles\.cardLater\}[\s\S]{0,120}>\{shellCopy\(locale, "Later"\)\}<\/button>\s*<button type="button" className=\{styles\.cardGo\} onClick=\{update\}>/,
    "Later then Update, in the card's foot");
  assert.match(card, /Small improvements behind the scenes\./, "no notes is said, never filled with this build's own");
  assert.match(card, /notes\.length \? "What's new in Salapi" : "A new version of Salapi"/, "with no notes the title promises none");
  assert.doesNotMatch(card, /RELEASE_NOTES/, "the card never shows the running build's notes");
  assert.doesNotMatch(shell + read("../components/WhatsNewSheet.tsx"), /dangerouslySetInnerHTML/);
  assert.doesNotMatch(card, /role="dialog"|aria-modal/, "the card is no sheet: it never holds an automatic update back");
  const css = read("../components/AppShell.module.css");
  assert.match(css, /\.strip \{[^}]*max-width: 440px;[^}]*margin-inline: auto;/, "one card width on a phone and in the web version");
  assert.match(css, /\.cardBody \{ min-height: 0; overflow-y: auto;/, "only the middle scrolls");
  assert.match(css, /\.cardFoot \{ flex: none;/, "Update stays in view");
  assert.match(read("../components/web/WebHome.module.css"), /\.phoneSwitch \{ position:static; z-index:auto;/, "the web Home's Phone version button stays under the card");
  assert.match(read("../components/WhatsNewSheet.tsx"), /note\.date !== notes\[i - 1\]\?\.date \? <h3/, "one date for the notes of one day");
});

const archived = (locale: string) => JSON.parse(read(`../public/release-notes/${locale}.json`)) as HistoryNote[];
/** Numbers taken on a branch and changed before the merge: no note ever carried them. */
const NEVER_USED = [83, 84, 86, 89, 148];

test("no release note is ever lost: every number is in the app's list or in the archive, in all four languages", () => {
  const ids = joinNotes(RELEASE_NOTES, archived("en"), "en").map(entry => entry.id);
  const [newest, oldest] = [ids[0], ids.at(-1)!];
  const missing = Array.from({ length: newest - oldest + 1 }, (_, i) => oldest + i).filter(id => !ids.includes(id) && !NEVER_USED.includes(id));
  assert.deepEqual(missing, [], "deleted instead of moved (scripts/archive-release-notes.mts), or a number was skipped: use the next free one");
  // The archive may one day drop its far end, but never a note the 30 days still show.
  const end = archived("en").at(-1)!;
  assert.ok(end.id === 1 || end.date < addDays(RELEASE_NOTES[0].date, -30), `the archive stops at ${end.id}, ${end.date}`);
  for (const locale of LOCALES) {
    const notes = archived(locale);
    assert.deepEqual(notes.map(({ id, date, items }) => [id, date, items.length]), archived("en").map(({ id, date, items }) => [id, date, items.length]), locale);
    assert.ok(notes[0].id < RELEASE_NOTES.at(-1)!.id, "a note is in one place only");
    notes.forEach((entry, i) => {
      if (notes[i + 1]) assert.ok(entry.id > notes[i + 1].id && entry.date >= notes[i + 1].date, `${locale} ${entry.id}`);
      for (const item of entry.items) assert.ok(item.trim() && item.length <= 280 && !/\bQA\b|#\d+|\.tsx?\b/.test(item), `${locale} ${entry.id}`);
    });
  }
});

test("the archive is its own download: nothing in the app imports it, only the history reads it", () => {
  for (const path of ["../components/WhatsNewSheet.tsx", "../components/WhatsNewHistory.tsx", "../components/AppShell.tsx", "../lib/whats-new.ts", "../lib/release-history.ts"]) {
    assert.doesNotMatch(read(path), /(from|import\()\s*["'`][^"'`]*release-notes\/(en|tl|id|vi|\$)/, path);
  }
  assert.match(read("../lib/release-history.ts"), /fetch\(`\/release-notes\/\$\{locale\}\.json`/);
});

test("the history is 30 days ending today in Jakarta, across a month and a year", () => {
  assert.equal(wibToday(Date.parse("2026-12-22T16:59:59Z")), "2026-12-22");
  assert.equal(wibToday(Date.parse("2026-12-22T17:00:00Z")), "2026-12-23", "midnight in Jakarta is 17:00 UTC");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  const on = (id: number, date: string): HistoryNote => ({ id, date, items: [`n${id}`] });
  const notes = [on(5, "2027-01-10"), on(4, "2027-01-10"), on(3, "2026-12-31"), on(2, "2026-12-12"), on(1, "2026-12-11")];
  const now = Date.parse("2027-01-10T05:00:00Z");
  assert.deepEqual(historyRange(notes, now), { from: "2026-12-12", to: "2027-01-10" });
  assert.deepEqual(historyDays(notes, now), [
    { date: "2027-01-10", id: 5, items: ["n5", "n4"] }, { date: "2026-12-31", id: 3, items: ["n3"] }, { date: "2026-12-12", id: 2, items: ["n2"] },
  ], "the 30th day counts, the 31st does not, a day without notes is left out; a day carries its newest note's number");
  assert.deepEqual(historyDays(notes, Date.parse("2027-03-01T05:00:00Z")), [], "nothing new in 30 days");
  for (const slow of ["2027-01-08T05:00:00Z", "2020-01-01T05:00:00Z"])
    assert.deepEqual(historyRange(notes, Date.parse(slow)), { from: "2026-12-12", to: "2027-01-10" }, "a clock running behind counts from the newest note");
});

test("a month is laid out from Sunday, with its own number of days", () => {
  assert.deepEqual(monthCells("2026-11").slice(0, 2), ["2026-11-01", "2026-11-02"]);
  assert.equal(monthCells("2026-11").length, 30);
  assert.deepEqual(monthCells("2026-12").slice(0, 3), [null, null, "2026-12-01"], "1 Dec 2026 is a Tuesday");
  assert.equal(monthCells("2026-12").at(-1), "2026-12-31");
  assert.equal(monthCells("2028-02").at(-1), "2028-02-29");
});

test("the archive joins below the app's own notes once, in the reader's language, and a failed read throws", async () => {
  const joined = joinNotes([note(7), note(6)], [{ id: 7, date: "2026-12-11", items: ["twice"] }, { id: 5, date: "2026-12-11", items: ["old"] }], "id");
  assert.deepEqual(joined.map(entry => [entry.id, entry.items[0]]), [[7, "n7"], [6, "n6"], [5, "old"]]);
  assert.deepEqual(joinNotes([note(7)], [], "vi").map(entry => entry.id), [7], "without the archive the app's own notes stay");
  const g = globalThis as Record<string, unknown>;
  const saved = g.fetch;
  try {
    const good = [{ id: 1, date: "2026-12-11", items: ["one"] }];
    g.fetch = async () => ({ ok: true, json: async () => good });
    assert.deepEqual(await readArchive("en"), good);
    for (const bad of [{}, null, [{ id: "1" }], [{ id: 1, date: "11 Dec", items: ["x"] }], [{ id: 1, date: "2026-12-11", items: [2] }]]) {
      g.fetch = async () => ({ ok: true, json: async () => bad });
      await assert.rejects(readArchive("en"));
    }
    g.fetch = async () => ({ ok: false, status: 404 });
    await assert.rejects(readArchive("en"));
    g.fetch = async () => { throw new TypeError("offline"); };
    await assert.rejects(readArchive("en"));
  } finally { g.fetch = saved; }
});
