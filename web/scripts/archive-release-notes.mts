// Moves older release notes out of the app's first download, never out of the history:
//   node --experimental-strip-types scripts/archive-release-notes.mts
// The newest KEEP stay in lib/release-notes.ts (Home and the update card need five); the rest go to the top of
// public/release-notes/<language>.json, which Settings > What's new reads when it opens. scripts/whats-new.test.mts asks
// for this when the list grows too long, and fails if a note is in neither place.
import { readFileSync, writeFileSync } from "node:fs";
import { RELEASE_NOTES } from "../lib/release-notes.ts";

const KEEP = 10;
const LANGUAGES = ["en", "tl", "id", "vi"] as const;
const file = (path: string) => new URL(`../${path}`, import.meta.url);

const moved = RELEASE_NOTES.slice(KEEP);
if (!moved.length) {
  console.log(`Nothing to move: ${RELEASE_NOTES.length} notes, ${KEEP} stay.`);
  process.exit(0);
}
const source = readFileSync(file("lib/release-notes.ts"), "utf8").replaceAll("\r\n", "\n");
const from = source.indexOf(`  {\n    id: ${moved[0].id},\n`);
if (from < 0 || !source.endsWith("  },\n];\n")) throw new Error("lib/release-notes.ts is not laid out as expected; nothing was moved.");

for (const language of LANGUAGES) {
  const path = file(`public/release-notes/${language}.json`);
  const archived = JSON.parse(readFileSync(path, "utf8")) as { id: number }[];
  const known = new Set(archived.map(note => note.id));
  const added = moved.filter(note => !known.has(note.id)).map(note => ({ id: note.id, date: note.date, items: note.items[language] }));
  writeFileSync(path, `[\n${[...added, ...archived].map(note => JSON.stringify(note)).join(",\n")}\n]\n`);
}
writeFileSync(file("lib/release-notes.ts"), `${source.slice(0, from)}];\n`);
console.log(`Moved ${moved.length} notes (${moved.at(-1)!.id} to ${moved[0].id}); ${KEEP} stay.`);
