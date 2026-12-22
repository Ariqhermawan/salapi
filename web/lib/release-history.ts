import type { ReleaseNote } from "./release-notes.ts";

/** The What's new history (Ariq, 23 Dec 2026): the last 30 days by date, today included, in Jakarta time (WIB), which is
 *  the calendar the notes are dated in. The newest notes come with the app; older ones are read from
 *  `/release-notes/<language>.json` when Settings > What's new opens, so they never add to a first visit. */
export const HISTORY_DAYS = 30;
/** One note in one language. */
export type HistoryNote = { id: number; date: string; items: readonly string[] };
/** `id` is the day's newest note: the version Salapi was at when that day ended. */
export type HistoryDay = { date: string; id: number; items: string[] };

const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const wibToday = (now: number) => iso(now + WIB_OFFSET_MS);
export const addDays = (date: string, days: number) => iso(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS);
export const addMonths = (month: string, months: number) => iso(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + months, 1)).slice(0, 7);

/** The app's own notes in one language, then the archive's below them. The archive can come from a newer deployment and
 *  hold notes the running app has too; those count once. */
export function joinNotes(recent: readonly ReleaseNote[], archive: readonly HistoryNote[], locale: string): HistoryNote[] {
  const oldest = recent.at(-1)?.id ?? Infinity;
  return [
    ...recent.map(({ id, date, items }) => ({ id, date, items: items[locale as keyof typeof items] ?? items.en })),
    ...archive.filter(note => note.id < oldest),
  ];
}

/** The first and last date of the history. When a phone's clock runs behind, the newest note stands in
 *  for today. */
export function historyRange(notes: readonly HistoryNote[], now: number): { from: string; to: string } {
  const today = wibToday(now), newest = notes[0]?.date ?? today;
  const to = newest > today ? newest : today;
  return { from: addDays(to, 1 - HISTORY_DAYS), to };
}

/** The dates that have notes, newest first, each with all its points. */
export function historyDays(notes: readonly HistoryNote[], now: number): HistoryDay[] {
  const { from } = historyRange(notes, now);
  const days = new Map<string, HistoryDay>();
  for (const { id, date, items } of notes) {
    if (date < from) continue;
    const day = days.get(date);
    days.set(date, { date, id: Math.max(id, day?.id ?? 0), items: [...(day?.items ?? []), ...items] });
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** A month ("2026-12") as calendar cells, weeks from Sunday as the Create cause calendar: null before the 1st. */
export function monthCells(month: string): (string | null)[] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  return [...Array<null>(new Date(first).getUTCDay()).fill(null), ...Array.from({ length: count }, (_, day) => iso(first + day * DAY_MS))];
}

const isNote = (value: unknown): value is HistoryNote => {
  const note = value as Partial<HistoryNote> | null;
  return !!note && typeof note === "object" && typeof note.id === "number" && typeof note.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(note.date)
    && Array.isArray(note.items) && note.items.every(item => typeof item === "string");
};

/** Reads one language's archive. A plain file at a fixed address, not an `import()`: it can always be asked for again,
 *  offline first or from a tab older than the latest deployment. Throws when it could not be read. */
export async function readArchive(locale: string): Promise<HistoryNote[]> {
  const response = await fetch(`/release-notes/${locale}.json`, { credentials: "omit", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Release notes answered ${response.status}`);
  const notes: unknown = await response.json();
  if (!Array.isArray(notes) || !notes.every(isNote)) throw new Error("Release notes were not a list of notes");
  return notes;
}
