"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePhoneLayer } from "@/components/cause/CauseParts";
import { MENU_TIP_KEY } from "@/components/HomeAccountButton";
import { useT } from "@/components/I18nProvider";
import { donateTabWord, homeCopy } from "@/lib/i18n/revamp-home";
import { isLocalPreview } from "@/lib/local-preview";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { homeIsQuiet } from "@/lib/ui/home-quiet";
import { HOME_TOUR_KEY, HOME_TOUR_METADATA_KEY, placeBubble, tourDone, TOUR_LINES, type TourBox, type TourPlace } from "@/lib/ui/home-tour";
import styles from "./HomeTour.module.css";

const CHECK_MS = 1500;
const CHECKS = 20;
/** The lit part keeps this much room around it. */
const PAD = 6;

const drawn = (el: Element | null | undefined) => (el && el.getClientRects().length ? el : null);
const action = (index: number) => () => drawn(document.querySelector('[data-tour="wallet-actions"]')?.children[index]);
const tab = (index: number) => () => drawn(document.querySelectorAll(".sl-tabbar .sl-tabbar-tab")[index]);
/** The same order as TOUR_LINES: the four wallet actions, the Donate, Cause and Activity tabs (BottomNav's order), the
 *  Disaster Vault card (the phone's tile or the web version's own) and the account photo. */
const TARGETS: (() => Element | null)[] = [action(0), action(1), action(2), action(3), tab(1), tab(2), tab(3),
  () => [...document.querySelectorAll('a[href="/vault"]')].find(drawn) ?? null,
  () => drawn(document.querySelector('[data-testid="home-account-button"]'))];

const seenHere = () => { try { window.localStorage.setItem(HOME_TOUR_KEY, "1"); } catch { /* The account keeps it. */ } };
/** Written when the tour ends, not when it shows: the account update re-reads the photo and the balance on Home, which
 *  would stir under the tour. ponytail: one try; if it fails, this device still knows and another may show it once more. */
const seenOnAccount = () => void createSupabaseBrowser().auth.updateUser({ data: { [HOME_TOUR_METADATA_KEY]: true } }).catch(() => {});

/**
 * K12 (Ariq, 20 Dec 2026; source v4.2 has no onboarding): once per account, after sign-in, Home walks through the four
 * wallet actions and the rest of Salapi one part at a time, as the MenuTip does (components/HomeAccountButton.tsx). It
 * waits until nothing else is on screen, never shows to a guest, and Skip on any step ends it for good. Its last step is
 * the photo, so it stands in for the MenuTip.
 */
export default function HomeTour() {
  const { locale, t } = useT();
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const [steps, setSteps] = useState<number[] | null>(null);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const preview = isLocalPreview;
    if (preview ? !new URLSearchParams(window.location.search).has("home-tour") : !supabaseConfigured()) return;
    try { if (window.localStorage.getItem(HOME_TOUR_KEY) === "1") return; } catch { return; }
    let alive = true;
    let timer = 0;
    void (async () => {
      if (!preview) {
        try {
          const { data } = await createSupabaseBrowser().auth.getSession();
          const user = data.session?.user;
          if (!alive || !user || user.is_anonymous) return;
          if (tourDone(user.user_metadata)) return seenHere();
        } catch { return; }
      }
      // The tour's last step says what the photo does: the MenuTip would say it again.
      try { window.localStorage.setItem(MENU_TIP_KEY, "1"); } catch { /* It may show after the tour; harmless. */ }
      let checks = 0;
      timer = window.setInterval(() => {
        checks += 1;
        let quiet = false;
        try { quiet = homeIsQuiet(); } catch { checks = CHECKS; }
        const found = quiet ? TARGETS.flatMap((find, index) => (find() ? [index] : [])) : [];
        if (found.length) { setSteps(found); seenHere(); }
        if (found.length || checks >= CHECKS) window.clearInterval(timer);
      }, CHECK_MS);
    })();
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  if (!steps) return null;
  const end = () => { setSteps(null); if (!isLocalPreview) seenOnAccount(); };
  const index = steps[at];
  const titles = [copy("Top up"), copy("Withdraw"), copy("Send"), copy("Receive"), donateTabWord(locale), copy("Cause"),
    t("nav.activity"), copy("Disaster Vault"), copy("Your profile and settings")];
  const last = at === steps.length - 1;
  return <TourStep find={TARGETS[index]} title={titles[index]} body={copy(TOUR_LINES[index])}
    count={copy("{n} of {total}").replace("{n}", String(at + 1)).replace("{total}", String(steps.length))}
    step={at} total={steps.length} skip={copy("Skip")} next={copy(last ? "Got it" : "Next")}
    onSkip={end} onNext={() => (last ? end() : setAt(at + 1))} />;
}

function TourStep({ find, title, body, count, step, total, skip, next, onSkip, onNext }: {
  find: () => Element | null; title: string; body: string; count: string; step: number; total: number;
  skip: string; next: string; onSkip: () => void; onNext: () => void;
}) {
  const layer = usePhoneLayer();
  const id = useId();
  const nextButton = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  // Home redraws often (balance, prices): the step's own listeners and focus stay put, they only read the newest Skip.
  const skipNow = useRef(onSkip);
  useLayoutEffect(() => { skipNow.current = onSkip; });
  const [spot, setSpot] = useState<{ box: TourBox; place: TourPlace } | null>(null);
  // Measured before paint, so a new step never shows its words at the last step's spot.
  useLayoutEffect(() => {
    const place = () => {
      const target = find();
      const host = layer?.getBoundingClientRect();
      if (!target || !host || !layer?.offsetWidth) return setSpot(null);
      // The drawn phone is scaled on a computer: layer pixels, not screen pixels.
      const scale = host.width / layer.offsetWidth;
      const rect = target.getBoundingClientRect();
      const box = { x: (rect.left - host.left) / scale - PAD, y: (rect.top - host.top) / scale - PAD, w: rect.width / scale + PAD * 2, h: rect.height / scale + PAD * 2 };
      setSpot({ box, place: placeBubble(box, { w: layer.offsetWidth, h: layer.offsetHeight }) });
    };
    find()?.scrollIntoView({ block: "nearest" });
    place();
    window.addEventListener("resize", place);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") return skipNow.current();
      if (event.key !== "Tab") return;
      // Focus stays on the card's two buttons: the page under the dim is out of reach while the tour is open.
      const buttons = [...(card.current?.querySelectorAll("button") ?? [])];
      if (!buttons.length) return;
      event.preventDefault();
      const focused = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(focused + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
    };
    window.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => nextButton.current?.focus({ preventScroll: true }));
    return () => { window.removeEventListener("resize", place); window.removeEventListener("keydown", onKey); window.cancelAnimationFrame(frame); };
  }, [layer, find]);
  if (!layer || !spot) return null;
  const { box, place } = spot;
  return createPortal(<div className={styles.layer} role="dialog" aria-modal="true" aria-labelledby={`${id}t`} aria-describedby={`${id}b`} data-testid="home-tour">
    <span className={styles.spot} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true" />
    <div ref={card} key={step} className={styles.bubble} data-below={place.below || undefined} style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom }}>
      <span className={styles.arrow} style={{ left: place.arrow }} aria-hidden="true" />
      <div className={styles.head}><strong id={`${id}t`}>{title}</strong><span>{count}</span></div>
      <p id={`${id}b`}>{body}</p>
      <div className={styles.foot}>
        <span className={styles.dots} aria-hidden="true">{Array.from({ length: total }, (_, dot) => <i key={dot} data-on={dot === step || undefined} />)}</span>
        <button type="button" className={styles.skip} onClick={onSkip}>{skip}</button>
        <button ref={nextButton} type="button" className={styles.next} onClick={onNext} data-testid="home-tour-next">{next}</button>
      </div>
    </div>
  </div>, layer);
}
