"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { analytics, GA_SCRIPT_SRC, META_SCRIPT_SRC, X_SCRIPT_SRC } from "@/lib/analytics";
import { whenScreenSettled } from "@/lib/ui/screen-settled";

let requested = false;
/** Never later than this after the first tracked page: a screen that keeps reading must not lose its page view. */
const TAGS_AT_LATEST_MS = 12_000;

/**
 * Adds gtag.js, fbevents.js and uwt.js once the first screen's own reads and photos are in (lib/ui/screen-settled.ts):
 * together they are the heaviest scripts of a first visit (about 360 KB), and right after the load event they took the
 * line from the cause photos. Page views and events made before then wait in the tags' own queues, so none is lost.
 * Created by the app's own nonce'd bundle, so the CSP's 'strict-dynamic' admits them (proxy.ts lists their hosts too,
 * for older browsers).
 */
function loadAfterFirstScreen(sources: string[]) {
  if (requested) return;
  requested = true;
  const add = () => {
    window.clearTimeout(latest);
    for (const src of sources) {
      if (document.querySelector(`script[src="${src}"]`)) continue;
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.body.appendChild(script);
    }
  };
  const latest = window.setTimeout(add, TAGS_AT_LATEST_MS);
  whenScreenSettled(add);
}

/**
 * GA4 and the Meta Pixel (lib/analytics). Mounted only when one of their ids is set. Calls made before the scripts
 * arrive wait in gtag's and fbq's queues. A page view is sent once per client navigation. Nothing loads before the
 * first tracked page (never on an auth callback) or, in denied-until-consent mode, before consent.
 */
export default function ThirdPartyAnalytics() {
  const pathname = usePathname();
  const [consent, setConsent] = useState(0);

  useEffect(() => analytics.onConsent(() => setConsent(value => value + 1)), []);
  useEffect(() => {
    const config = analytics.config;
    if (!pathname || !config || !analytics.pageView(pathname)) return;
    loadAfterFirstScreen([config.gaId && GA_SCRIPT_SRC(config.gaId), config.pixelId && META_SCRIPT_SRC, config.xPixelId && X_SCRIPT_SRC]
      .filter((src): src is string => Boolean(src)));
  }, [pathname, consent]);

  return null;
}
