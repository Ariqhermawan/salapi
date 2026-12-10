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
  const prefetched = useRef(new Set<string>());
  const warmed = useRef(new Set<string>());
  const hidden = tabBarHidden(path, params);
  // The tab just tapped, lit at once while its screen loads (source TabBar: the tap sets the active tab). It is
  // dropped as soon as the path moves, so activeTab() lights the bar again (Back to the old path included).
  const [tapped, setTapped] = useState<{ tab: string; on: string } | null>(null);
  if (tapped && tapped.on !== path) setTapped(null);

  // Once the screen's own data has settled, warm the other tab screens in full while the phone is idle (their server
  // parts carry no data; each reads its own on the client), so a tap switches at once instead of waiting on a server
  // round trip. Never while the screen is still loading, never on Data Saver or a 2G/3G-class connection: the warm-up
  // downloads the other screens' scripts. Kept for Next's prefetch lifetime and warmed again if Next drops it.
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
  const active = tapped?.on === path ? tapped.tab : activeTab(path);

  function prefetch(id: string) {
    // Warm only a tab the user is about to open, not every tab on every mount.
    // Prefetch renders the route shell; its client data reads do not mount.
    if (id === path || prefetched.current.has(id) || warmed.current.has(id) || !items.some(item => item.id === id)) return;
    prefetched.current.add(id);
    try {
      router.prefetch(id, {
        // Installed Next requires its string-enum kind in the options type.
        // Auto stops at loading boundaries instead of eagerly rendering data.
        kind: "auto" as TabPrefetchKind,
        onInvalidate: () => { prefetched.current.delete(id); },
      });
    } catch {
      prefetched.current.delete(id);
    }
  }

  return (
    <TabBar
      items={items}
      active={active}
      onPrefetch={prefetch}
      onNav={(id) => {
        // A tab's base URL must still clear query/hash state on its section.
        // Read browser location only in the click handler, not during SSR.
        const currentTabPath = path === "/" ? "/app" : path;
        if (id !== currentTabPath || window.location.search || window.location.hash) {
          setTapped({ tab: id, on: path });
          // With a newer build out, the tab opens as a full page load on it (lib/ui/auto-update.ts).
          if (navigateFreshIfReady(id)) return;
          router.push(id);
        }
      }}
    />
  );
}
