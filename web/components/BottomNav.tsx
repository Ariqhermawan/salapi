"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef } from "react";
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

type TabPrefetchKind = NonNullable<Parameters<ReturnType<typeof useRouter>["prefetch"]>[1]>["kind"];

export default function BottomNav() {
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const { t, locale } = useT();
  const prefetched = useRef(new Set<string>());

  // Pre-auth / standalone screens have no app nav — keeps the tab bar from
  // bleeding onto onboarding, sign-in, and the offline screen (and from
  // falsely lighting the Home tab there).
  if (
    path === "/onboarding" ||
    (path === "/create" && process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") ||
    (path === "/wallet/setup" && process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") ||
    path === "/signin" ||
    path === "/receive" ||
    path === "/you/invite" ||
    path === "/you/kyc-tier" ||
    path === "/you/verify" ||
    path.startsWith("/you/verify/preview") ||
    path === "/you/heard" ||
    path === "/offline" ||
    path.startsWith("/docs") ||
    path === "/send" ||
    (path === "/vaults/room" && process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") ||
    (path === "/vaults/join" && process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") ||
    (path.startsWith("/vaults/rooms/") && process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1") ||
    /^\/activity\/[^/]+$/.test(path) ||
    path === "/topup" ||
    path === "/withdraw" ||
    /^\/manage\/[^/]+\/updates\/new$/.test(path) ||
    /^\/manage\/[^/]+\/(edit|goal|settings|release|proof|updates\/[^/]+)$/.test(path) ||
    path.startsWith("/cause/") ||
    path.startsWith("/donate/") ||
    (path === "/campaigns" && (params.has("id") || params.get("create") === "1")) ||
    path.startsWith("/circles/") ||
    path === "/arisan/new" ||
    path === "/arisan/join" ||
    path === "/arisan/funding" ||
    path.startsWith("/vault/contribute") ||
    path.startsWith("/vault/success/")
  ) {
    return null;
  }

  const items: Tab[] = [
    { id: "/app", label: t("nav.home"), icon: ({ size, active } = {}) => active ? <RiHome5Fill size={size} /> : <RiHome5Line size={size} /> },
    { id: "/causes", label: locale === "tl" ? "Donate" : homeCopy(locale, "Donate"), icon: ({ size, active } = {}) => active ? <RiHandHeartFill size={size} /> : <RiHandHeartLine size={size} /> },
    { id: "/create", label: homeCopy(locale, "Cause"), icon: ({ size } = {}) => <RiAddLine size={size} />, fab: true },
    { id: "/activity", label: t("nav.activity"), icon: ({ size, active } = {}) => active ? <RiPulseFill size={size} /> : <RiPulseLine size={size} /> },
    { id: "/you", label: t("common.you"), icon: ({ size, active } = {}) => active ? <RiUserFill size={size} /> : <RiUserLine size={size} /> },
  ];

  // Highlight the tab whose section the current path is under. If the path
  // belongs to no tab (e.g. /topup, /withdraw, /receive, /transparency,
  // /paluwagan, /savings), highlight NOTHING rather than falsely lighting Home.
  const active =
    path === "/" || path === "/app"
      ? "/app"
      : path === "/causes" || path.startsWith("/causes/") || path.startsWith("/organizer/") ? "/causes"
      : path === "/vault" || path.startsWith("/vaults") ? "/app"
      : path === "/create" ? "/create"
      : path === "/campaigns" ? "/create"
      : /^\/(arisan|paluwagan|savings)(\/|$)/.test(path)
        ? "/app"
      : path === "/saved" ? "/you"
        : path.startsWith("/tx/") ? "/activity"
      : path.startsWith("/manage") ? "/you"
      : path === "/settings" || path.startsWith("/settings/") ? "/you"
      : path === "/you" || path.startsWith("/you/") ? "/you"
        : items.find((i) => i.id !== "/app" && path.startsWith(i.id))?.id ?? "";

  function prefetch(id: string) {
    // Warm only a tab the user is about to open, not every tab on every mount.
    // Prefetch renders the route shell; its client data reads do not mount.
    if (id === path || prefetched.current.has(id) || !items.some(item => item.id === id)) return;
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
        if (id !== currentTabPath || window.location.search || window.location.hash) router.push(id);
      }}
    />
  );
}
