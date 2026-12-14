"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  RiAddLine,
  RiHandHeartFill,
  RiHandHeartLine,
  RiHome5Fill,
  RiHome5Line,
  RiPulseFill,
  RiPulseLine,
  RiUserFill,
  RiUserLine,
} from "@remixicon/react";
import { TabBar, type Tab } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { activeTab, tabBarHidden, tabsToWarm, type ConnectionHint } from "@/lib/ui/app-tabs";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { navigateFreshIfReady } from "@/lib/ui/auto-update";

type TabPrefetchKind = NonNullable<Parameters<ReturnType<typeof useRouter>["prefetch"]>[1]>["kind"];

/** A tapped tab whose screen has still not come this long after the tap loads as a new page. */
const STALLED_TAP_MS = 2_000;

/** Where the bar's word differs from the language table's word for the same English (source `TabBar.tsx`,
 *  `BAR_WORDS`). Tagalog's table turns "Donate" into "Magbigay", the Donate button's word on a cause; on the bar
 *  it stays "Donate" (the coordinator's call, 2026-11-30; Ariq: "donate, lumrah juga kek nya di semua negara"). */
const BAR_WORDS: Record<string, Partial<Record<string, string>>> = {
  Donate: { tl: "Donate" },
  // The source's Indonesian table names the You tab "Akun" (id.ts); the app's "Kamu" is the pronoun, kept elsewhere.
  You: { id: "Akun" },
};
const barWord = (locale: string, en: string) => BAR_WORDS[en]?.[locale] ?? homeCopy(locale as Parameters<typeof homeCopy>[0], en);

export default function BottomNav() {
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const { t, locale } = useT();
  const warmed = useRef(new Set<string>());
  const hidden = tabBarHidden(path, params);
  // The tab just tapped, lit at once while its screen loads (source TabBar: the tap sets the active tab). It is
  // dropped as soon as the path or query moves, so activeTab() lights the bar again (Back to the old path included).
  const here = `${path}?${params}`;
  const [tapped, setTapped] = useState<{ tab: string; on: string } | null>(null);
  if (tapped && tapped.on !== here) setTapped(null);

  // A tap whose screen has still not come after STALLED_TAP_MS loads it as a new page, as a refresh would. Next holds a
  // tap until a prefetch of its screen that is still on the way has landed, however long that takes: the idle warm-up
  // below, when no copy of the screen is kept yet (owner report, 14 Dec 2026: the landing's phone opened on You, Home
  // lit, You stayed on screen).
  useEffect(() => {
    if (!tapped) return;
    const timer = window.setTimeout(() => {
      const { pathname, search, hash } = window.location;
      if (pathname + search + hash !== tapped.tab) window.location.assign(tapped.tab);
    }, STALLED_TAP_MS);
    return () => window.clearTimeout(timer);
  }, [tapped]);

  // Once the screen's own data has settled, warm the other tab screens in full while the phone is idle (their server
  // parts carry no data; each reads its own on the client), so a tap switches at once instead of waiting on a server
  // round trip. Never while the screen is still loading, never on Data Saver or a 2G/3G-class connection: the warm-up
  // downloads the other screens' scripts. Kept for Next's prefetch lifetime and warmed again if Next drops it.
  // Only then: a tab is never prefetched on hover, focus or press. Next holds a tap until a prefetch of its screen that
  // is still on the way has arrived, and a prefetch is the browser's lowest priority, so on a busy connection (the
  // landing's phone with Donate's photos loading) the tapped screen waited behind every photo while its own answer had
  // long come (owner report, 12 Dec 2026: Home lit, Donate still on screen, taps again did nothing).
  useEffect(() => {
    if (hidden) return;
    const targets = tabsToWarm(path).filter(id => !warmed.current.has(id));
    if (!targets.length || !connectionAllowsExtras(navigator as Navigator & { connection?: ConnectionHint })) return;
    return whenScreenSettled(() => {
      for (const id of targets) {
        if (warmed.current.has(id)) continue;
        warmed.current.add(id);
        try {
          router.prefetch(id, { kind: "full" as TabPrefetchKind, onInvalidate: () => { warmed.current.delete(id); } });
        } catch {
          warmed.current.delete(id);
        }
      }
    }, { window, document, performance });
  }, [hidden, path, router]);

  // A task flow, a cause page and a receipt pin their own bar where the tab bar sits, and pre-auth or standalone
  // screens have no app nav (source `App.tsx`, `inFlow`). The rules live in `lib/ui/app-tabs.ts`.
  if (hidden) return null;

  const items: Tab[] = [
    { id: "/app", label: t("nav.home"), icon: ({ size, active } = {}) => active ? <RiHome5Fill size={size} /> : <RiHome5Line size={size} /> },
    { id: "/causes", label: barWord(locale, "Donate"), icon: ({ size, active } = {}) => active ? <RiHandHeartFill size={size} /> : <RiHandHeartLine size={size} /> },
    { id: "/create", label: homeCopy(locale, "Cause"), icon: ({ size } = {}) => <RiAddLine size={size} />, fab: true },
    { id: "/activity", label: t("nav.activity"), icon: ({ size, active } = {}) => active ? <RiPulseFill size={size} /> : <RiPulseLine size={size} /> },
    { id: "/you", label: BAR_WORDS.You[locale] ?? t("common.you"), icon: ({ size, active } = {}) => active ? <RiUserFill size={size} /> : <RiUserLine size={size} /> },
  ];

  // A pushed screen keeps its parent tab lit (source `App.tsx`, `active`): Learn and Notifications light Home,
  // the legal pages and the organizer's side light You, a receipt lights Activity.
  const active = tapped?.on === here ? tapped.tab : activeTab(path);

  return (
    <TabBar
      items={items}
      active={active}
      onNav={(id) => {
        // A tab's base URL must still clear query/hash state on its section.
        // Read browser location only in the click handler, not during SSR.
        const currentTabPath = path === "/" ? "/app" : path;
        if (id !== currentTabPath || window.location.search || window.location.hash) {
          // Tapped again while its screen is on the way: the first tap's wait still counts.
          if (tapped?.tab !== id || tapped.on !== here) setTapped({ tab: id, on: here });
          // With a newer build out, the tab opens as a full page load on it (lib/ui/auto-update.ts).
          if (navigateFreshIfReady(id)) return;
          router.push(id);
        }
      }}
    />
  );
}
