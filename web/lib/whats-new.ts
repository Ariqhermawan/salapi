import { RELEASE_NOTES, type ReleaseNote } from "./release-notes.ts";

/** The newest note id this person has read on this device. */
export const SEEN_KEY = "salapi.whats-new.seen.v1";
/** Home shows the sheet this long after it appears (owner rule 10 Dec 2026: Home draws whole first). */
export const WHATS_NEW_DELAY_MS = 800;
const SHOWN_AT_MOST = 5;
type Store = Pick<Storage, "getItem" | "setItem"> | null;

export function localStore(): Store {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

const latestId = (notes: readonly ReleaseNote[]) => notes[0]?.id ?? 0;

/** The version people see (owner, 23 Dec 2026: a number a person can read, never a commit code): v4.2 plus the newest
 *  release note's number. It goes up by itself with every change people can notice, and stays the same for a deployment
 *  that brings no note. The deployed commit (lib/app-version.ts) is for the team only. */
export const releaseVersion = (id: number): string => `v4.2.${id}`;
export const APP_VERSION = releaseVersion(latestId(RELEASE_NOTES));

/** Read once per start. With no mark yet, someone who used Salapi before (`returning`: the start came from an update,
 *  or this browser is already signed in) has the newest note left unread; anyone else is new, so everything counts as
 *  read and nothing shows. Later starts return the mark as it is. */
export function startSeen(store: Store, returning: boolean, notes: readonly ReleaseNote[] = RELEASE_NOTES): number {
  let raw: string | null = null;
  try { raw = store?.getItem(SEEN_KEY) ?? null; } catch { /* Treated as a first start. */ }
  if (raw !== null && /^\d{1,6}$/.test(raw)) return Number(raw);
  const seen = returning ? latestId(notes) - 1 : latestId(notes);
  try { store?.setItem(SEEN_KEY, String(seen)); } catch { /* Nothing shows then; never a loop. */ }
  return seen;
}

/** Pure: the notes still unread, newest first, at most five. */
export function unreadNotes(seen: number, notes: readonly ReleaseNote[] = RELEASE_NOTES): ReleaseNote[] {
  return notes.filter(note => note.id > seen).slice(0, SHOWN_AT_MOST);
}

/** Marks every note up to the newest of `notes` read. Never lowers the mark: a tab still on an older build (or a card
 *  that read a newer build's notes) never brings back notes that were already read. */
export function markRead(store: Store, notes: readonly ReleaseNote[] = RELEASE_NOTES): void {
  try {
    const raw = store?.getItem(SEEN_KEY) ?? null;
    const kept = raw !== null && /^\d{1,6}$/.test(raw) ? Number(raw) : -1;
    if (latestId(notes) > kept) store?.setItem(SEEN_KEY, String(latestId(notes)));
  } catch { /* Shown again next start, harmless. */ }
}

const lines = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "").slice(0, 3).map(item => item.slice(0, 600))
  : [];

/** Pure: the notes a newer deployment sent with its stamp (`/version.json?since=`), read as untrusted data. Only
 *  well-formed notes above `since` (the newest note of the build that is running: its own notes are never shown as
 *  what the update brings, Catatu's rule), newest first, at most five, plain text with English standing in for a
 *  missing language. Anything else is no notes, and the card says so. */
export function servedNotes(raw: unknown, since: number): ReleaseNote[] {
  if (!Array.isArray(raw)) return [];
  const notes: ReleaseNote[] = [];
  for (const entry of raw.slice(0, SHOWN_AT_MOST)) {
    const note = entry as { id?: unknown; date?: unknown; items?: Record<string, unknown> } | null;
    if (!note || typeof note.id !== "number" || !Number.isSafeInteger(note.id) || note.id <= since
      || typeof note.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(note.date) || Number.isNaN(Date.parse(`${note.date}T00:00:00Z`))
      || !note.items || typeof note.items !== "object") continue;
    const en = lines(note.items.en);
    if (!en.length) continue;
    const said = note.items;
    const own = (locale: "tl" | "id" | "vi") => { const list = lines(said[locale]); return list.length ? list : en; };
    notes.push({ id: note.id, date: note.date, items: { en, tl: own("tl"), id: own("id"), vi: own("vi") } });
  }
  return notes.sort((a, b) => b.id - a.id);
}
