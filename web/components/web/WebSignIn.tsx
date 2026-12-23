"use client";

import { useEffect, useState } from "react";
import Welcome, { type WelcomeAtSignIn } from "@/components/welcome/Welcome";
import { readPublicHomeCauses, type HomeCauseCatalog } from "@/lib/home-campaigns";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";

/**
 * Sign in's web layout on a computer: the guest welcome itself (Ariq, 23 Dec 2026: Welcome A v2, its mockup's own look,
 * before it the cards on WebSignInStage). It opens on the causes the page came with (app/signin/page.tsx) and reads them
 * itself only when the page had none in time, and again after each gift, as Home does under its welcome. With no open
 * cause, or a read that fails, the words stand alone in the middle (Ariq, 19 Dec 2026). SignInScreen loads this file
 * where it shows, so a phone never fetches it.
 */
export default function WebSignIn({ first, atSignIn }: { first: HomeCauseCatalog | null; atSignIn: WelcomeAtSignIn }) {
  const [catalog, setCatalog] = useState(first);
  const giftAt = useLiveGiftAt("signin-causes");
  const [had] = useState(first !== null);
  useEffect(() => {
    if (had && !giftAt) return;
    const request = new AbortController();
    readPublicHomeCauses(request.signal).then(setCatalog)
      .catch(() => { if (!request.signal.aborted) setCatalog(drawn => drawn ?? { causes: [], now: "0" }); });
    return () => request.abort();
  }, [had, giftAt]);
  return <Welcome catalog={catalog} atSignIn={atSignIn} />;
}
