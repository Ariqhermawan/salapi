"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { analytics, GA_SCRIPT_SRC, META_SCRIPT_SRC, X_SCRIPT_SRC } from "@/lib/analytics";

type IdleWindow = Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number };
let requested = false;

/**
 * Adds gtag.js and fbevents.js the way next/script's `lazyOnload` does (after the window's load event, in idle time),
 * without shipping next/script: they never hold up the first render, hydration or a tap. Created by the app's own
 * nonce'd bundle, so the CSP's 'strict-dynamic' admits them (proxy.ts lists their hosts too, for older browsers).
 */
function loadWhenIdle(sources: string[]) {
  if (requested) return;
  requested = true;
  const win = window as IdleWindow;
  const add = () => {
    for (const src of sources) {
      if (document.querySelector(`script[src="${src}"]`)) continue;
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.body.appendChild(script);
    }
  };
  const idle = () => win.requestIdleCallback ? win.requestIdleCallback(add, { timeout: 4000 }) : window.setTimeout(add, 1);
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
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
    loadWhenIdle([config.gaId && GA_SCRIPT_SRC(config.gaId), config.pixelId && META_SCRIPT_SRC, config.xPixelId && X_SCRIPT_SRC]
      .filter((src): src is string => Boolean(src)));
  }, [pathname, consent]);

  return null;
}
