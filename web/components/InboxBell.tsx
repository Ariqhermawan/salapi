"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { inboxHasNew, readInboxMark } from "@/lib/inbox-mark";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

/** The Home bell keeps its dot until Notifications is opened (DESIGN.md "In-app alert"). The dot is a notice newer
 *  than the last time this account opened the inbox on this device (`lib/inbox-mark.ts`); globals.css draws it on the
 *  Home bell from `html[data-inbox-new]`, so Home itself does not change. The session is read locally, with no
 *  request; a guest never has a dot. */
export default function InboxBell() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    if (isLocalPreview || !supabaseConfigured() || (pathname !== "/app" && pathname !== "/")) { delete root.dataset.inboxNew; return; }
    let alive = true;
    void createSupabaseBrowser().auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (!alive) return;
      if (user && user.is_anonymous !== true && inboxHasNew(readInboxMark(user.id))) root.dataset.inboxNew = "";
      else delete root.dataset.inboxNew;
    }).catch(() => { delete root.dataset.inboxNew; });
    return () => { alive = false; };
  }, [pathname]);
  return null;
}
