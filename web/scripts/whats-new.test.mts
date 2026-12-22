import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { RELEASE_NOTES, type ReleaseNote } from "../lib/release-notes.ts";
import { SEEN_KEY, markRead, servedNotes, startSeen, unreadNotes } from "../lib/whats-new.ts";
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
  assert.ok(RELEASE_NOTES.length <= 40, "every first visit downloads this file and Profile shows 20: delete the oldest notes down to 20");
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
  const phrases = ["What's new in Salapi", "What's new", "See what changed in recent updates", "You can read this again in Profile > What's new.", "Got it", "Close", "No release notes for this update.", "Hide details", "A new version of Salapi", "Later", "Your money stays safe on-chain."] as const;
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
  assert.match(you, /notes=\{RELEASE_NOTES\.slice\(0, HISTORY_AT_MOST\)\}/);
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
    return { ok: true, json: async () => ({ version: "4.2.1 · test", build: "dpl_newer_1", notes: [note(newest + 1), note(newest)] }) };
  };
  try {
    const { appUpdate } = await import("../lib/app-update.ts");
    appUpdate.init({ version: "4.2.0 · test", build: "dpl_running" });
    assert.equal(await appUpdate.check(), "ready");
    assert.match(asked[0], new RegExp(`^/version\\.json\\?since=${newest}&t=\\d+$`));
    assert.deepEqual(appUpdate.notes().map(n => n.id), [newest + 1], "this build's own newest note is never what the update brings");
  } finally { Object.assign(g, saved); }
});

test("the stamp route sends this deployment's notes above ?since, and none without it", () => {
  const route = read("../app/version.json/route.ts");
  assert.match(route, /const notes = since && \/\^\\d\{1,6\}\$\/\.test\(since\) \? unreadNotes\(Number\(since\)\) : \[\];/);
  assert.match(route, /Response\.json\(\{ version: appVersion\(\), build: appBuild\(\), notes \}/);
  assert.deepEqual(unreadNotes(RELEASE_NOTES[0].id), [], "an app on this build gets no notes back");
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
  assert.match(card, /No release notes for this update\./, "no notes is said, never filled with this build's own");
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
