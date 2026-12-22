import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { RELEASE_NOTES, type ReleaseNote } from "../lib/release-notes.ts";
import { SEEN_KEY, markRead, startSeen, unreadNotes } from "../lib/whats-new.ts";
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
  const phrases = ["What's new in Salapi", "What's new", "See what changed in recent updates", "You can read this again in Profile > What's new.", "Got it", "Close"] as const;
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
