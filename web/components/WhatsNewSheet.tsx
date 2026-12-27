"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { BottomSheet } from "@/components/screens/AccountKit";
import { Btn } from "@/components/ui/kit";
import { shellCopy } from "@/lib/i18n/app-shell";
import { isLocalPreview } from "@/lib/local-preview";
import type { ReleaseNote } from "@/lib/release-notes";
import { hasAuthCookie } from "@/lib/supabase/client";
import { readGuards } from "@/lib/ui/auto-update";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { localStore, markRead, startSeen, unreadNotes } from "@/lib/whats-new";
import styles from "./WhatsNewSheet.module.css";

export const INTL: Record<string, string> = { en: "en", tl: "fil", id: "id", vi: "vi" };

/** The release notes as dated lists in the reader's language, as text, never as HTML; notes of one day share its date. The What's new sheet and the
 *  update card (UpdateStrip) both draw them; the card sets `--sl-notes-size` and `--sl-notes-line` for its smaller text. */
export function ReleaseNoteList({ notes }: { notes: readonly ReleaseNote[] }) {
  const { locale } = useT();
  const date = new Intl.DateTimeFormat(INTL[locale] ?? "en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return notes.map((note, i) => <section key={note.id} className={styles.release}>
    {note.date !== notes[i - 1]?.date ? <h3 className={styles.date}>{date.format(new Date(`${note.date}T00:00:00Z`))}</h3> : null}
    <ul className={styles.items}>
      {(note.items[locale] ?? note.items.en).map(item => <li key={item}>{item}</li>)}
    </ul>
  </section>);
}

/** "What's new in Salapi" (owner decision 11 Dec 2026, after Catatu's update popup; not in source v4.2): the release
 *  notes as dated lists, a hint that they stay in You, and one "Got it". */
export function WhatsNewSheet({ open, notes, onClose }: { open: boolean; notes: readonly ReleaseNote[]; onClose: () => void }) {
  const { locale } = useT();
  return <BottomSheet open={open} onClose={onClose} title={shellCopy(locale, "What's new in Salapi")} closeLabel={shellCopy(locale, "Close")}>
    <div className={styles.body} data-testid="whats-new">
      <ReleaseNoteList notes={notes} />
      <p className={styles.hint}>{shellCopy(locale, "You can read this again in Profile > What's new.")}</p>
    </div>
    <div className={styles.actions}><Btn onClick={onClose}>{shellCopy(locale, "Got it")}</Btn></div>
  </BottomSheet>;
}

/** The fallback for an update that came without the card (an automatic reload, You's row, a deployment that sent no
 *  notes): opens the sheet once on Home for notes this device has not read, once all of Home is there and has stood still for a
 *  second (27 Dec 2026: it used to cover a Home that was still filling in) and only at a safe moment
 *  (no other sheet, no money action waiting, page in view). The start's mark is set by UpdateStrip, which is the one
 *  reader of `appUpdate.justUpdated()`. Elsewhere it waits for the next visit to Home. */
export function WhatsNewOnHome() {
  const pathname = usePathname();
  const home = pathname === "/app" || pathname === "/";
  const [notes, setNotes] = useState<readonly ReleaseNote[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!home || open) return;
    return whenScreenSettled(() => {
      // The design preview shows it only when asked (`/app?whats-new=show`), so screenshots stay the source's.
      if (isLocalPreview && !new URLSearchParams(window.location.search).has("whats-new")) return;
      // UpdateStrip normally set the mark already; if its boundary hydrated later, a signed-in browser still counts as returning.
      const fresh = unreadNotes(startSeen(localStore(), hasAuthCookie()));
      const guards = readGuards(document, window.sessionStorage, false);
      if (!fresh.length || document.visibilityState !== "visible" || guards.sheetOpen || guards.pendingAction) return;
      setNotes(fresh);
      setOpen(true);
    });
  }, [home, open]);
  return <WhatsNewSheet open={open} notes={notes} onClose={() => { markRead(localStore()); setOpen(false); }} />;
}
