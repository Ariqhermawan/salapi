"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { analytics, campaignQuery, GA_SCRIPT_SRC, META_SCRIPT_SRC, X_SCRIPT_SRC } from "@/lib/analytics";
import { whenScreenSettled } from "@/lib/ui/screen-settled";

/** Never later than this after the first tracked page: about when they came on a slow phone before they waited. */
const TAGS_AT_LATEST_MS = 8_000;
let asked = false;
/** The wait is over: a tag not on the page yet may be added. */
let due = false;

/**
 * Adds gtag.js, fbevents.js and uwt.js, each once. Created by the app's own nonce'd bundle, so the CSP's
 * 'strict-dynamic' admits them (proxy.ts lists their hosts too, for older browsers).
 *
 * fbevents.js reads the address bar when it arrives, for every page view queued before it. So after a wait it is added
 * only at an address Meta may see (lib/analytics `metaMayRead`), else at the next page that has one.
 */
function addTags(anyAddress = false) {
  due = true;
  const config = analytics.config;
  if (!config) return;
  const sources = [config.gaId && GA_SCRIPT_SRC(config.gaId), config.pixelId && (anyAddress || analytics.metaMayRead()) && META_SCRIPT_SRC,
    config.xPixelId && X_SCRIPT_SRC];
  for (const src of sources) {
    if (!src || document.querySelector(`script[src="${src}"]`)) continue;
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    document.body.appendChild(script);
  }
}

/**
 * The tags are the heaviest scripts of a first visit (about 360 KB), and right after the load event they took the line
 * from the cause photos. So they come once the first screen's own reads and photos are in (lib/ui/screen-settled.ts).
 * Page views and events made before then wait in the tags' own queues; a visit that ends before is not counted.
 * An ad click does not wait: Meta and X read its click id from this address, and a short visit counts too.
 */
function loadTags() {
  if (due) return addTags();
  if (asked) return;
  asked = true;
  if (campaignQuery(window.location.search).query) {
    if (document.readyState === "complete") addTags(true);
    else window.addEventListener("load", () => addTags(true), { once: true });
    return;
  }
  const latest = window.setTimeout(addTags, TAGS_AT_LATEST_MS);
  whenScreenSettled(() => { window.clearTimeout(latest); addTags(); });
}

/**
 * GA4, the Meta Pixel and the X Pixel (lib/analytics). Mounted only when one of their ids is set. Calls made before the
 * scripts arrive wait in the tags' own queues. A page view is sent once per client navigation, after the screen's first
 * paint. Nothing loads before the first tracked page (never on an auth callback) or, in denied-until-consent mode, before
 * consent.
 */
export default function ThirdPartyAnalytics() {
  const pathname = usePathname();
  const [consent, setConsent] = useState(0);

  useEffect(() => analytics.onConsent(() => setConsent(value => value + 1)), []);
  useEffect(() => {
    if (!pathname || !analytics.config) return;
    const count = () => { if (analytics.pageView(pathname)) loadTags(); };
    // At once: the first page (an ad click), a hidden tab (it paints nothing), and the web version's popup (its frame is taken
    // away as its flow ends, with the gift Meta still has to hear of).
    if (!asked || document.hidden || window.parent !== window) return count();
    // A later screen is painted first: the tags' own work held it back 20 to 60 ms on a slow phone. One already left by then
    // is not counted (Meta reads the address bar).
    const address = window.location.pathname;
    window.requestAnimationFrame(() => window.setTimeout(() => { if (window.location.pathname === address) count(); }, 0));
  }, [pathname, consent]);

  return null;
}
