import { RELEASE_NOTES, type ReleaseNote } from "./release-notes.ts";

/** The newest note id this person has read on this device. */
export const SEEN_KEY = "salapi.whats-new.seen.v1";
/** Home shows the sheet this long after it appears (owner rule 10 Dec 2026: Home draws whole first). */
export const WHATS_NEW_DELAY_MS = 800;
const SHOWN_AT_MOST = 5;
export const HISTORY_AT_MOST = 20;
type Store = Pick<Storage, "getItem" | "setItem"> | null;

export function localStore(): Store {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

const latestId = (notes: readonly ReleaseNote[]) => notes[0]?.id ?? 0;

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

export function markRead(store: Store, notes: readonly ReleaseNote[] = RELEASE_NOTES): void {
  try { store?.setItem(SEEN_KEY, String(latestId(notes))); } catch { /* Shown again next start, harmless. */ }
}
