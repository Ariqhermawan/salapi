"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { readInboxLatest } from "@/app/inbox-actions";
import { inboxHasNew, noteInboxLatest, readInboxMark } from "@/lib/inbox-mark";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { whenScreenSettled } from "@/lib/ui/screen-settled";

/** When the newest notice was last asked for: going in and out of Home asks once in five minutes, not every time. */
let asked = 0;

/** The Home bell keeps its dot until Notifications is opened (DESIGN.md "In-app alert"). The dot is a notice newer
 *  than the last time this account opened the inbox on this device (`lib/inbox-mark.ts`); globals.css draws it on the
 *  Home bell from `html[data-inbox-new]`, so Home itself does not change. The session is read locally, with no
 *  request; a guest never has a dot. Without a dot, the newest payment and identity result are asked for once Home has
 *  settled: they come while the app is closed, or while another device is in use. */
export default function InboxBell() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    if (isLocalPreview || !supabaseConfigured() || (pathname !== "/app" && pathname !== "/")) { delete root.dataset.inboxNew; return; }
    let alive = true, stop = () => {};
    void createSupabaseBrowser().auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (!alive) return;
      const known = !!user && user.is_anonymous !== true;
      const show = () => { if (known && inboxHasNew(readInboxMark(user.id))) root.dataset.inboxNew = ""; else delete root.dataset.inboxNew; };
      show();
      if (!known || "inboxNew" in root.dataset || Date.now() - asked < 5 * 60_000) return;
      stop = whenScreenSettled(() => {
        asked = Date.now();
        void readInboxLatest().then(latest => {
          if (!alive || latest?.ownerId !== user.id) return;
          noteInboxLatest(user.id, latest.at);
          show();
        }).catch(() => { /* A later visit asks again. */ });
      });
    }).catch(() => { delete root.dataset.inboxNew; });
    return () => { alive = false; stop(); };
  }, [pathname]);
  return null;
}
