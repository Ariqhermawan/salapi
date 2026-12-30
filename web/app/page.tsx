"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { homeWalletOverview } from "@/app/home-read-actions";
import type { CauseV5HomeRow } from "@/lib/cause-v5-view";
import type { HomeFirstReads } from "@/lib/server/homeFirstReads";
import type { MarketPriceResult } from "@/lib/market-prices";
import { shortOverWhole } from "@/lib/cause-v2-catalog";
import { catalogStale, noteLiveGift, readPastWarmCopies } from "@/lib/catalog-fresh";
import { keepLiveMark, keepPublicCopy, readPublicCopy } from "@/lib/home-public-copy";
import { formatUsdcList } from "@/lib/usdc-money";
import { requireWalletState } from "@/lib/wallet-state";
import {
  homeTickerCauses, openHomeCauses, readHomeListedCauses, readHomeRecentDonations, readPublicHomeCauses,
  type HomeCauseCatalog, type HomeListedCauses, type HomeRecentDonations,
} from "@/lib/home-campaigns";
import { isLocalPreview } from "@/lib/local-preview";
import { connectionAllowsExtras, whenScreenSettled } from "@/lib/ui/screen-settled";
import { coldStartDone } from "@/lib/ui/cold-start";
import { orReload } from "@/lib/ui/or-reload";
import { clearPrivateCache, knownOwner, pageReadStands, PRIVATE_CACHE_INVALIDATED, PRIVATE_KEYS, readCached, rememberOwner, revalidateCached, writeCached } from "@/lib/ui/private-cache";
import { keptOwnCauses, privateCacheOwner, readOwnCauses, warmActivity, warmPrivateReads } from "@/lib/ui/private-read";
import { sessionCookieOwner } from "@/lib/ui/session-owner";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { useUsdcSignInOffer } from "@/components/UsdcSignInOffer";
import { useNoSessionCookie } from "@/components/SessionCookieHint";
import { useCatalogDollarsOnly } from "@/components/XlmDisplayProvider";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import PrototypeHomeScreen, { type HomeWebParts, type PrototypeHomeLiveData } from "@/components/screens/PrototypeHomeScreen";
import { useWelcome } from "@/components/welcome/WelcomeProvider";
import { COMPUTER, useWebView } from "@/components/WebView";

/** Local preview only: `/app?organizer=3` draws an organizer's Home from sample data. */
const PreviewOrganizerHome = dynamic(() => import("@/components/cause-v5/PreviewHome"));
/** The computer's Home and the guest welcome, each loaded only where it shows (in the page's own HTML then): a phone that
 *  shows neither used to wait for about 150 KB of their code and styles (22 Dec 2026). */
const WebHome = dynamic(() => orReload(import("@/components/web/WebHome")));
const WebHomeDonate = dynamic(() => orReload(import("@/components/web/WebHomeDonate")));
const Welcome = dynamic(() => orReload(import("@/components/welcome/Welcome")));
/** An organizer's own Cause v5 causes, loaded for them only: its words alone are 44 KB. Its place shimmers until that code
 *  arrives (as high as its own two waiting rows): without it React held back all of Home, the balance and the read too. */
const OrganizerCauses = dynamic(() => import("@/components/cause-v5/HomeCauses"),
  { loading: () => <div className="sl-skel" style={{ height: 178, borderRadius: 16 }} aria-hidden="true" /> });
function PreviewHome() {
  const organizer = useSearchParams().get("organizer");
  return organizer ? <PreviewOrganizerHome organizer={organizer} /> : <PrototypeHomeScreen />;
}

export default function Home({ first = null, reads = null }: {
  /** The open causes the page itself came with (app/app/page.tsx); null and Home starts from its own read. */
  first?: HomeCauseCatalog | null;
  /** A signed-in person's own: read by the server while this code was loading, each following the page when it is done. */
  reads?: HomeFirstReads | null }) {
  if (isLocalPreview) return <PreviewHome />;
  return <LiveHome first={first} reads={reads} />;
}

type HomeWalletOverview = Awaited<ReturnType<typeof homeWalletOverview>>;
type HomeCatalogState = HomeCauseCatalog & { status: "loading" | "ready" | "unavailable"; listed?: HomeListedCauses };
/** The LIVE strip's donations with the ticker causes they were read for (ids joined by ","): a re-read catalog with the
 *  same open causes keeps the strip, so it never drops out and comes back. */
type HomeRecent = { ids: string; donations: HomeRecentDonations };
/** Home's public sections as last drawn in this tab (the same for every visitor): a return to Home shows them at once
 *  and reads them again behind. */
const lastPublic: { catalog: HomeCatalogState | null; recent: HomeRecent | null } =
  { catalog: null, recent: null };

/** The wallet card's last verified answer for this tab's account (lib/ui/private-cache.ts), or null. */
function keptWallet(owner: string | null) {
  const kept = readCached<HomeWalletOverview>(owner, PRIVATE_KEYS.homeWallet)?.value;
  if (!kept || kept.ownerId !== owner) return null;
  try { return { wallet: requireWalletState(kept.wallet), handle: kept.handle, organizer: kept.organizer ? owner : null }; } catch { return null; }
}
type KeptHandle = { ownerId: string; handle: string | null; organizer?: true };
/** The account's @username as Home last read it (null: it has none), or undefined when this device has no answer. A money
 *  write drops the balance (keptWallet) but never this, so Home never greets a signed-in account as a guest after one. */
function keptHandle(owner: string | null): string | null | undefined {
  const kept = readCached<KeptHandle>(owner, PRIVATE_KEYS.homeHandle)?.value;
  return kept && kept.ownerId === owner && (kept.handle === null || typeof kept.handle === "string") ? kept.handle : undefined;
}
/** The account again when it runs a Cause v5 cause. Kept with the name, so after a money write Home still reads those
 *  causes beside the wallet card, not after it. */
function keptOrganizer(owner: string | null): string | null {
  return readCached<KeptHandle>(owner, PRIVATE_KEYS.homeHandle)?.value.organizer === true ? owner : null;
}

function LiveHome({ first, reads }: { first: HomeCauseCatalog | null; reads: HomeFirstReads | null }) {
  const photo = useAccountPhoto();
  // The web version (lib/web-view.ts): Home also draws its computer layout, which CSS shows on a computer only.
  const webView = useWebView();
  const router = useRouter();
  // No session cookie: a guest from the server's HTML on (the root layout read the request's cookies), so the card does
  // not grow from the balance's 128 px to the guest's 154 px once the session read says the same.
  const noSessionCookie = useNoSessionCookie();
  const welcome = useWelcome();
  const guest = noSessionCookie || photo.code === "unauthenticated" || (!supabaseConfigured() && photo.status === "ready" && !photo.profile);
  const dollarsOnly = useCatalogDollarsOnly();
  const [initialWallet] = useState(() => keptWallet(knownOwner()));
  const [wallet, setWallet] = useState<PrototypeHomeLiveData["wallet"]>(initialWallet?.wallet ?? null);
  // undefined: a signed-in account whose @username this device has not read yet (its greeting row waits, empty). On a
  // page load the session cookie alone (read by the root layout, so the server's HTML and the first render agree) says
  // whether that row waits; "Welcome to Salapi" is only ever a guest's (owner, 13 Dec 2026: a cold start greeted the
  // account as a guest for a moment).
  const [handle, setHandle] = useState<string | null | undefined>(() =>
    initialWallet ? initialWallet.handle : knownOwner() ? keptHandle(knownOwner()) : noSessionCookie || !supabaseConfigured() ? null : undefined);
  // The account that runs a Cause v5 cause: its causes take the place of the picks, read for that account only.
  const [organizer, setOrganizer] = useState<string | null>(() => initialWallet ? initialWallet.organizer : keptOrganizer(knownOwner()));
  const [ownCauses, setOwnCauses] = useState<{ owner: string; rows: CauseV5HomeRow[] } | null>(null);
  const [ownFailed, setOwnFailed] = useState(false);
  // [C25] Decided on the server by the root layout, so the guest pill's first render is already right.
  const usdcSignInGrant = useUsdcSignInOffer();
  const [walletError, setWalletError] = useState("");
  const [page, setPage] = useState<HomeCatalogState | null>(() => first && { status: "ready", ...first, listed: true });
  const [catalog, setCatalog] = useState<HomeCatalogState>(lastPublic.catalog ?? page ?? { status: "loading", causes: [], now: "0" });
  // The LIVE strip's donations, kept with the causes they were read for, so a catalog with other causes never shows them.
  const [recent, setRecent] = useState<HomeRecent | null>(lastPublic.recent);
  // The boot script held the LIVE row (lib/home-public-copy.ts): it stays until the donations for these causes answer or
  // fail, so the picks never move down when the strip comes in.
  const [liveHeld, setLiveHeld] = useState(false);
  const [recentFailed, setRecentFailed] = useState("");
  const walletRequest = useRef(0);
  // Whose balance is on screen: the page's own (below), or the answer of Home's read, which that one never replaces.
  const walletFrom = useRef<"page" | "read" | null>(null);
  const [pagePrices, setPagePrices] = useState<MarketPriceResult | null>(null);
  const catalogRequest = useRef<AbortController | null>(null);
  // The phase's dollars-only rule, for the LIVE mark kept with each copy below (set by the mark's own effect).
  const dollarsOnlyNow = useRef(dollarsOnly);

  // A cold start (the app was closed and opened again): the session cookie names the account at once, so the card this
  // device kept for it (lib/ui/private-cache.ts, under an hour old) is drawn before the first paint instead of after
  // getSession and the Server Action. After hydration, never in it: the server's HTML always has the skeleton.
  useLayoutEffect(() => {
    if (initialWallet) return;
    const owner = sessionCookieOwner();
    if (!owner) return;
    rememberOwner(owner);
    const kept = keptWallet(owner);
    if (kept) { setHandle(kept.handle); setWallet(kept.wallet); setOrganizer(kept.organizer); return; }
    // Before the first paint: the kept name, or an empty greeting row (never "Welcome to Salapi" for a signed-in account).
    setHandle(keptHandle(owner));
    setOrganizer(keptOrganizer(owner));
  }, [initialWallet]);

  // The public sections this device last read (under ten minutes old) before the first paint, when this tab has none.
  // On a page load whose copy draws the LIVE strip, the boot script held its row (lib/home-public-copy.ts) and noted its
  // clock: the copy is read at that time, so the strip it held is drawn in it. The mark serves this first draw only.
  useLayoutEffect(() => {
    if (lastPublic.catalog && lastPublic.recent) return;
    const held = Number(document.documentElement.dataset.homeLive);
    // The held row stays until the strip's own read answers (below), however old the copy (owner, 13 Dec 2026).
    if (held > 0) setLiveHeld(true);
    const copy = readPublicCopy(held > 0 ? held : undefined);
    // The newer of this device's copy and the page's own causes, so no figure goes back to an older one.
    const kept = copy.catalog && !(page && BigInt(page.now) >= BigInt(copy.catalog.value.now)) ? copy.catalog.value : page;
    if (!lastPublic.catalog && kept) { lastPublic.catalog = kept; setCatalog(kept); }
    if (!lastPublic.recent && copy.recent) {
      lastPublic.recent = { ids: copy.recent.value.ids, donations: new Map(copy.recent.value.donations) };
      setRecent(lastPublic.recent);
    }
  }, [page]);

  // What the server read for this account while the app's code was loading (lib/server/homeFirstReads.ts): drawn at once,
  // and Home's own reads below still run behind it and replace it, as they do a kept card. It is drawn for the account this
  // page belongs to and never over a newer answer, nor after money moved from this device (pageReadStands), so a page the
  // router kept shows no older balance. In a transition, as the quote (components/MarketPricesProvider.tsx).
  useLayoutEffect(() => {
    if (!reads) return;
    let active = true;
    const own = (owner: string | null) => { if (pageReadStands(owner, PRIVATE_KEYS.homeHandle)) setOrganizer(owner); };
    // One that never arrived (the line broke) is no answer: Home's own read says what is wrong.
    const follow = <T,>(read: Promise<T | null>, draw: (value: T) => void) => void Promise.resolve(read).catch(() => null)
      .then(value => { if (active && value) startTransition(() => draw(value)); });
    follow(reads.wallet, value => {
      if (walletFrom.current === "read" || !pageReadStands(value.ownerId, PRIVATE_KEYS.homeWallet)) return;
      walletFrom.current = "page";
      own(value.organizer);
      setWallet(value.wallet); setWalletError("");
    });
    follow(reads.causes, value => {
      own(value.organizer);
      if (value.first && !lastPublic.catalog) setPage({ status: "ready", ...value.first, listed: true });
    });
    // Never over what Home's own read has drawn, which is newer.
    follow(reads.own, value => {
      if (pageReadStands(value.ownerId, PRIVATE_KEYS.ownCauses)) setOwnCauses(current => current ?? { owner: value.ownerId, rows: value.rows });
    });
    follow(reads.prices, setPagePrices);
    return () => { active = false; };
  }, [reads]);

  // Each section reads on its own and fills when its read finishes: the wallet card (one Server Action for balance and
  // @username), the cause picks and the web version's Vault figure (public GETs). None waits for another.
  // Stale-while-revalidate: the card this tab last read for this account shows at once (never after a money write,
  // which drops it), and the read always runs behind it and replaces it.
  const loadWallet = useCallback(async () => {
    const request = ++walletRequest.current;
    setWalletError("");
    const owner = await privateCacheOwner().catch(() => null);
    if (request !== walletRequest.current) return;
    const kept = keptWallet(owner);
    // The page's own balance, on screen now and newer than any kept one.
    const pageOwn = () => walletFrom.current === "page" && pageReadStands(owner, PRIVATE_KEYS.homeWallet);
    if (kept) { setHandle(kept.handle); if (!pageOwn()) { setWallet(kept.wallet); setOrganizer(kept.organizer); } }
    else { const name = keptHandle(owner); if (name !== undefined) setHandle(name); }
    const since = Date.now();
    try {
      const answer = owner
        ? await revalidateCached(owner, PRIVATE_KEYS.homeWallet, fresh => homeWalletOverview(fresh),
          value => value.ownerId === owner && !("ok" in value.wallet && value.wallet.ok === false))
        : await homeWalletOverview();
      if (request !== walletRequest.current) return;
      // The server answered for no account or another one (signed out elsewhere): what was kept for this session's
      // account leaves the device and the screen, and the answer belongs to no account of this session either. When
      // Auth could not answer, it is a failed read like any other, never a sign-out.
      if (owner && answer.ownerId !== owner) {
        if (answer.ownerId === undefined) throw new Error("Authentication is unavailable.");
        clearPrivateCache();
        setOrganizer(null); setOwnCauses(null);
        setHandle(null); setWallet(null); setWalletError("Your wallet balance is unavailable.");
        return;
      }
      const { wallet: state, handle: name } = answer;
      setHandle(name);
      setOrganizer(answer.organizer && answer.ownerId || null);
      try {
        setWallet(requireWalletState(state));
        walletFrom.current = "read";
        // The name on its own key (kept with the same answer the card keeps), so a money write leaves it.
        if (owner) writeCached(owner, PRIVATE_KEYS.homeHandle, { ownerId: owner, handle: name, ...(answer.organizer ? { organizer: true } : {}) } satisfies KeptHandle, { since });
      }
      catch { if (!kept && !pageOwn()) setWalletError("Your wallet balance is unavailable."); }
    } catch {
      if (request !== walletRequest.current || kept) return;
      // A name this device already read stays; one never read falls back to the plain greeting.
      setHandle(current => current === undefined ? null : current);
      if (!pageOwn()) setWalletError("Your wallet balance is unavailable.");
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    catalogRequest.current?.abort();
    const request = new AbortController();
    catalogRequest.current = request;
    // A catalog already drawn in this tab stays while it is read again.
    setCatalog(current => current.status === "ready" ? current : { status: "loading", causes: [], now: "0" });
    try {
      const result = await readPublicHomeCauses(request.signal);
      // No cause is open for donations: ask the Causes catalog whether any cause is listed at all, so Home says
      // "none open right now" rather than "no causes yet" while causes wait for proof or payout.
      const listed: HomeListedCauses = result.causes.length > 0 || openHomeCauses(result).length > 0 ? true
        : result.partial ? null : await readHomeListedCauses(request.signal).catch(() => null);
      if (!request.signal.aborted) {
        // The same answer keeps the drawn catalog (and the strip read for it); a changed one replaces both.
        const drawn = lastPublic.catalog;
        const next = { status: "ready" as const, ...result, listed,
          ...(result.partial && drawn?.status === "ready" && !drawn.partial ? { partial: undefined, causes: shortOverWhole(drawn.causes, result.causes, cause => cause.id) } : {}) };
        // A warm copy can be older than the causes the page or this device drew: the newer figures stay.
        if (drawn?.status === "ready" && BigInt(next.now) < BigInt(drawn.now)) return result.now;
        const same = drawn?.status === "ready" && JSON.stringify(drawn) === JSON.stringify(next);
        if (!same) lastPublic.catalog = next;
        setCatalog(current => same && current === drawn ? current : next);
        if (!result.partial) keepPublicCopy("catalog", next);
        keepLiveMark(dollarsOnlyNow.current);
        return result.now;
      }
    } catch {
      if (!request.signal.aborted) setCatalog(current => current.status === "ready" ? current : { status: "unavailable", causes: [], now: "0" });
    }
  }, []);

  useEffect(() => {
    // A stale warm copy is drawn at once, then read once more past the warm copies (lib/catalog-fresh.ts).
    const task = setTimeout(() => {
      void loadWallet();
      void loadCatalog().then(now => { if (now && catalogStale(now)) { readPastWarmCopies(); void loadCatalog(); } });
    }, 0);
    return () => {
      clearTimeout(task);
      walletRequest.current++;
      catalogRequest.current?.abort();
    };
  }, [loadWallet, loadCatalog]);

  // A money write while Home stays mounted (the web version's Quick donate frame, another tab or app window) drops the
  // kept card: read it again, as a remount does on the phone (lib/ui/private-cache.ts).
  useEffect(() => {
    const invalidated = (event: Event) => {
      const keys = (event as CustomEvent<unknown>).detail;
      if (Array.isArray(keys) && keys.includes(PRIVATE_KEYS.homeWallet)) void loadWallet();
    };
    window.addEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
    return () => window.removeEventListener(PRIVATE_CACHE_INVALIDATED, invalidated);
  }, [loadWallet]);

  // The LIVE strip reads as soon as the picks are known (from this device's copy, that is beside the catalog's own
  // re-read): a public GET, so it runs beside the wallet card's Server Action instead of after it. A failed read leaves
  // the strip out, as the prototype does with no donations; one the copy drew stays.
  const tickerCauses = catalog.status === "ready" ? homeTickerCauses(openHomeCauses(catalog)) : [];
  const tickerIds = tickerCauses.map(cause => cause.id).join(",");
  // Causes that came in the page's HTML are on screen seconds before the strip's donations. One with a donor will draw
  // the strip, so its row stands from the first paint and never pushes the cards down under a finger.
  const stripComing = page !== null && tickerCauses.some(cause => cause.donorCount);
  // A gift confirmed anywhere updates the landing's one-row snapshot (lib/server/landingStats.ts), followed here over
  // Supabase Realtime as the landing does: while Home is open the strip reads its donations again then, so it stays live.
  const [giftAt, setGiftAt] = useState("");
  useEffect(() => {
    if (!supabaseConfigured()) return;
    const supabase = createSupabaseBrowser();
    const channel = supabase.channel("home-live-strip")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }, payload => {
        const at = Date.parse(String((payload.new as { as_of?: unknown } | null)?.as_of ?? ""));
        if (Number.isFinite(at) && at > 0) setGiftAt(String(at));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);
  useEffect(() => {
    if (!tickerIds) return;
    const request = new AbortController();
    readHomeRecentDonations(tickerIds.split(",").map(id => ({ id })), request.signal, giftAt)
      .then(donations => {
        if (request.signal.aborted) return;
        lastPublic.recent = { ids: tickerIds, donations };
        setRecent(lastPublic.recent);
        keepPublicCopy("recent", { ids: tickerIds, donations: [...donations] });
        keepLiveMark(dollarsOnlyNow.current);
      })
      .catch(() => { if (!request.signal.aborted) setRecentFailed(tickerIds); /* No strip. */ });
    return () => { request.abort(); };
  }, [tickerIds, giftAt]);
  // Owner (13 Dec 2026): every figure is live. The same gift reads the cause picks (their raised totals and bars) and the
  // web version's Vault figure again, past the warm copies; each keeps what it shows until the new answer, and the figures roll.
  useEffect(() => {
    if (!giftAt) return;
    noteLiveGift(giftAt);
    void loadCatalog();
  }, [giftAt, loadCatalog]);
  // The organizer's own rows, again with every gift: a GET, so it runs beside the wallet card's read, and the rows this
  // device last kept are drawn meanwhile (below). One failed read leaves the rows already drawn; with none drawn, or none
  // to draw (a launch still on its way), Home is the one everyone has.
  useEffect(() => {
    if (!organizer) return;
    let active = true;
    void readOwnCauses(organizer).catch(() => null).then(rows => {
      if (!active) return;
      setOwnFailed(!rows);
      if (rows) setOwnCauses({ owner: organizer, rows });
    });
    return () => { active = false; };
  }, [organizer, giftAt]);
  const liveSettled = catalog.status !== "loading" && (!tickerIds || recent?.ids === tickerIds || recentFailed === tickerIds);
  useEffect(() => {
    if (!liveSettled) return;
    document.documentElement.removeAttribute("data-home-live");
    setLiveHeld(false);
  }, [liveSettled]);
  useEffect(() => () => document.documentElement.removeAttribute("data-home-live"), []);

  // What the next page load draws from this device's copy (its LIVE strip, or none), for the boot script to hold: kept
  // with every copy of the catalog or the donations (above, in the same task), and here on mount and when the rule changes.
  useEffect(() => { dollarsOnlyNow.current = dollarsOnly; keepLiveMark(dollarsOnly); }, [dollarsOnly]);

  // Once Home has settled, the first tap on Activity, Send or Receive is warmed: their private reads run now, in the
  // background, as plain GETs (never the Server Action queue). A guest reads nothing.
  // The wallet's four screens come with it, as the tabs do (BottomNav): Add money and Receive whole, as their server part
  // only checks the session. Send's and Withdraw's carries the balance and is never kept, so Send comes as its loading frame
  // and its code, and Withdraw is drawn by Add money's code. A computer opens them as popups (WebMoneyPopup).
  useEffect(() => {
    if (guest || photo.status !== "ready" || !photo.profile) return;
    // Activity's list only waits on the network, and longest of all: asked for now.
    void warmActivity().catch(() => {});
    return whenScreenSettled(() => {
      void warmPrivateReads().catch(() => {});
      if (webView || !connectionAllowsExtras()) return;
      const whole = { kind: "full" } as unknown as Parameters<typeof router.prefetch>[1];
      router.prefetch("/topup", whole);
      router.prefetch("/receive", whole);
      router.prefetch("/send");
      void import("@/components/screens/SendScreen").catch(() => {});
    });
  }, [guest, photo.status, photo.profile, webView, router]);

  // Donate's list is the same for everyone: read ahead too, so the first tap on it draws its cards at once. Its code is the
  // one the tab bar warms beside this (BottomNav). A computer draws Donate itself under Home (WebHomeDonate), which reads it.
  const donateUnder = webView && !welcome.open;
  useEffect(() => connectionAllowsExtras() ? whenScreenSettled(() => {
    if (donateUnder && matchMedia(COMPUTER).matches) return;
    void import("@/components/screens/CauseV1CausesScreen").then(screen => screen.warmBrowse(dollarsOnlyNow.current)).catch(() => {});
  }) : undefined, [donateUnder]);

  const ownRows = ownCauses && ownCauses.owner === organizer ? ownCauses.rows : keptOwnCauses(organizer);
  // Opened from the phone's icon, a waiting picture covers Home (lib/ui/cold-start.ts) until all it opens with is here: the
  // balance or its refusal, the first causes, and an organizer's own. A guest's comes whole from the server.
  const whole = catalog.status !== "loading" && (guest || (wallet !== null || walletError !== "") && !(organizer && !ownRows && !ownFailed));
  useEffect(() => { if (whole) coldStartDone(); }, [whole]);

  const web: HomeWebParts | undefined = webView ? ({ causes, mine }) => <WebHome causes={causes} mine={mine} now={catalog.now} waiting={catalog.status === "loading"} /> : undefined;
  // "Personal" is the same word in all four languages.
  // Every cause of theirs, the earlier kinds too, as the same answer kept it (app/api/account/causes); null when it is not known.
  const ownTotal = readCached<{ total?: number | null }>(organizer, PRIVATE_KEYS.ownCauses)?.value.total ?? null;
  const own = organizer && !guest && (ownRows ? ownRows.length > 0 : !ownFailed)
    ? { balanceLabel: "Personal", list: <OrganizerCauses rows={ownRows} total={ownTotal} /> } : undefined;
  const home = <PrototypeHomeScreen web={web} organizer={own} liveData={{
    guest,
    handle: handle ?? null,
    handlePending: handle === undefined,
    photoUrl: photo.status === "ready" ? photo.profile?.photoUrl ?? null : null,
    photoLoading: !guest && photo.status === "loading",
    wallet,
    walletLoading: wallet === null && !walletError,
    walletError,
    prices: pagePrices,
    catalog,
    liveHold: (liveHeld || stripComing) && !liveSettled,
    recentDonations: recent && recent.ids === tickerIds ? recent.donations : null,
    usdcSignInGrant,
    onRetryWallet: () => { void loadWallet(); },
    onRetryCatalog: () => { void loadCatalog(); },
  }} />;
  // The guest welcome over Home's door, once (components/welcome; the root layout decides it before the first paint).
  // Home reads under it as usual, so Continue as guest shows Home already drawn.
  return welcome.open ? <><Welcome catalog={catalog.status === "loading" ? null : catalog} />{home}</>
    : donateUnder ? <>{home}<WebHomeDonate ready={catalog.status !== "loading"} /></> : home;
}
