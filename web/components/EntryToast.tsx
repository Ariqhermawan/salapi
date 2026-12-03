"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/components/I18nProvider";
import { joinedReferralInviter } from "@/app/signin/actions";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { TOAST_EVENT, takeQueuedToast, takeSignInPending } from "@/lib/entry-toast";
import { entryCopy } from "@/lib/i18n/home-entry";
import styles from "./EntryToast.module.css";

/** The phone's toast (source `state/toast.tsx`): plain text in a dark pill, 2.2 s, one at a time, drawn in
 *  `#phone-layer` so it lies over the page and never moves it. It also says "Signed in" once a sign-in that left
 *  for Google comes back with a session. */
export default function EntryToast() {
  const { locale } = useT();
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(0);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let alive = true;
    const show = (next: string | null) => {
      if (!next || !alive) return;
      setHost(document.getElementById("phone-layer"));
      setText(next); setOpen(true); setShown(count => count + 1);
    };
    const onToast = () => show(takeQueuedToast());
    window.addEventListener(TOAST_EVENT, onToast);
    queueMicrotask(() => show(takeQueuedToast()));
    const pending = takeSignInPending();
    if (pending && !isLocalPreview && supabaseConfigured()) {
      void (async () => {
        try {
          const { data } = await createSupabaseBrowser().auth.getSession();
          const user = data.session?.user;
          if (!user || user.is_anonymous !== false) return;
          const by = pending.by ? await joinedReferralInviter().catch(() => null) : null;
          show(by ? entryCopy(locale, "Joined with @{name}'s link", { name: by }) : entryCopy(locale, "Signed in"));
        } catch { /* A sign-in that cannot be confirmed says nothing. */ }
      })();
    }
    return () => { alive = false; window.removeEventListener(TOAST_EVENT, onToast); };
    // The locale only words the one sign-in toast read on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setOpen(false), 2200);
    return () => window.clearTimeout(timer);
  }, [open, shown]);

  if (text === null || !host) return null;
  return createPortal(<div className={styles.toast} role="status" data-open={open} data-testid="phone-toast">{text}</div>, host);
}
