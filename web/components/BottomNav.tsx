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
import { useWebLayoutShown, useWebView } from "@/components/WebView";
import { donateTabWord, homeCopy } from "@/lib/i18n/revamp-home";
import { activeTab, TAB_LINK_ATTR, tabBarHidden, tabLinkTarget, tabsToWarm, webKeepsMenu, type ConnectionHint } from "@/lib/ui/app-tabs";
import { openTab } from "@/lib/ui/app-navigation";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { navigateFreshIfReady } from "@/lib/ui/auto-update";

type TabPrefetchKind = NonNullable<Parameters<ReturnType<typeof useRouter>["prefetch"]>[1]>["kind"];

/** A tapped tab whose screen has still not come this long after the tap loads as a new page. */
const STALLED_TAP_MS = 2_000;

export default function BottomNav() {
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const { t, locale } = useT();
  // The web version draws this bar as the menu in the page's top row (app/globals.css): slim once the page has scrolled.
  const web = useWebView();
  const [slim, setSlim] = useState(false);
  // The web Home is scrolled into Donate, its last part (WebHomeDonate). Kept while another page is open: Home then opens at its own top.
  const [inDonate, setInDonate] = useState(false);
  const warmed = useRef(new Set<string>());
  const webLayout = useWebLayoutShown();
  const hidden = tabBarHidden(path, params) && !(webLayout && webKeepsMenu(path));
  // The tab just tapped, lit at once while its screen loads (source TabBar: the tap sets the active tab). It is
  // dropped as soon as the path or query moves, so activeTab() lights the bar again (Back to the old path included).
  const here = `${path}?${params}`;
  const [tapped, setTapped] = useState<{ tab: string; href: string; on: string } | null>(null);
  if (tapped && tapped.on !== here) setTapped(null);
  const hereNow = useRef(here);
  useEffect(() => { hereNow.current = here; }, [here]);

  // A link marked as a move to another tab (Home's "See all" to Donate) lights that tab as it is tapped, as a tab tap
  // does. Only a tap Next's Link took as an in-app move counts (it prevents the default; a modified click, which opens
  // a new tab, it leaves alone). Read on the window, after the Link's own handler on the document.
  useEffect(() => {
    if (hidden) return;
    const onClick = (event: MouseEvent) => {
      if (!event.defaultPrevented || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>(`a[${TAB_LINK_ATTR}]`);
      const target = link ? tabLinkTarget(link.href, window.location.origin) : null;
      if (target) setTapped({ ...target, on: hereNow.current });
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [hidden]);

  // A tap whose screen has still not come after STALLED_TAP_MS loads it as a new page, as a refresh would. Next holds a
  // tap until a prefetch of its screen that is still on the way has landed, however long that takes: the idle warm-up
  // below, when no copy of the screen is kept yet (owner report, 14 Dec 2026: the landing's phone opened on You, Home
  // lit, You stayed on screen).
  useEffect(() => {
    if (!tapped) return;
    const timer = window.setTimeout(() => {
      const { pathname, search, hash } = window.location;
      if (pathname + search + hash !== tapped.href) window.location.assign(tapped.href);
    }, STALLED_TAP_MS);
    return () => window.clearTimeout(timer);
  }, [tapped]);

  useEffect(() => {
    const main = document.getElementById("app-content");
    if (hidden || !web || !main) return;
    const onScroll = () => {
      setSlim(main.scrollTop > 18);
      if (path !== "/app") return;
      const donate = main.querySelector("[data-home-donate]")?.getBoundingClientRect();
      setInDonate(!!donate?.height && donate.top < main.clientHeight * .4); // no height: hidden, the window is narrow
    };
    onScroll();
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [hidden, web, path]);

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

  const create = homeCopy(locale, "Cause");
  const items: Tab[] = [
    { id: "/app", label: t("nav.home"), icon: ({ size, active } = {}) => active ? <RiHome5Fill size={size} /> : <RiHome5Line size={size} /> },
    // Donate's word is shared with Home's causes section and the Donate page's title (lib/i18n/revamp-home.ts).
    { id: "/causes", label: donateTabWord(locale), icon: ({ size, active } = {}) => active ? <RiHandHeartFill size={size} /> : <RiHandHeartLine size={size} /> },
    { id: "/create", label: web ? <><span className="sl-tabbar-short">{create}</span><span className="sl-tabbar-long">{homeCopy(locale, "Create a cause")}</span></> : create, icon: ({ size } = {}) => <RiAddLine size={size} />, fab: true },
    { id: "/activity", label: t("nav.activity"), icon: ({ size, active } = {}) => active ? <RiPulseFill size={size} /> : <RiPulseLine size={size} /> },
    // The tab at /you is named Profile in every language (Ariq, 17 Dec 2026, tester D7); the route stays /you.
    { id: "/you", label: t("nav.profile"), icon: ({ size, active } = {}) => active ? <RiUserFill size={size} /> : <RiUserLine size={size} /> },
  ];

  // A pushed screen keeps its parent tab lit (source `App.tsx`, `active`): Learn and Notifications light Home,
  // the legal pages and the organizer's side light You, a receipt lights Activity.
  const homeDonate = path === "/app" && inDonate;
  const active = tapped?.on === here ? tapped.tab : homeDonate ? "/causes" : activeTab(path);

  return (
    <TabBar
      label={t("nav.main")}
      // Narrow windows show the icons alone, so there the words come with the pointer.
      items={web ? items.map(item => ({ ...item, title: item.fab ? homeCopy(locale, "Create a cause") : String(item.label) })) : items}
      slim={web && slim}
      active={active}
      onNav={(id) => {
        // A tab's base URL must still clear query/hash state on its section.
        // Read browser location only in the click handler, not during SSR.
        const currentTabPath = path === "/" ? "/app" : path;
        // Donate is lit under Home: its tap goes to its top there.
        if (id === "/causes" && homeDonate) {
          document.getElementById("app-content")?.scrollTo({ top: document.querySelector<HTMLElement>("[data-home-donate]")?.offsetTop });
          return;
        }
        if (id !== currentTabPath || window.location.search || window.location.hash) {
          // Tapped again while its screen is on the way: the first tap's wait still counts.
          if (tapped?.tab !== id || tapped.on !== here) setTapped({ tab: id, href: id, on: here });
          // With a newer build out, the tab opens as a full page load on it (lib/ui/auto-update.ts).
          if (navigateFreshIfReady(id)) return;
          // Create is a task over the screen it was opened from: Back and Cancel lead there.
          if (id === "/create") { router.push(id); return; }
          // A tab already visited opens where it was left; a tap on the open one goes to its top (below). Home left in its
          // Donate part opens at its top: "Home" never lands in Donate.
          if (id === "/app" && inDonate) router.push(id);
          else openTab(id, () => router.push(id), web);
        } else document.getElementById("app-content")?.scrollTo({ top: 0 }); // smooth, or at once with reduced motion (.sl-main)
      }}
    />
  );
}
