"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  RiArrowDownLine,
  RiArrowDownSLine,
  RiArrowUpLine,
  RiErrorWarningLine,
  RiEyeLine,
  RiEyeOffLine,
  RiInformationLine,
  RiNotification3Line,
  RiQrCodeLine,
  RiRefreshLine,
  RiSendPlaneLine,
  RiGoogleFill,
  RiMoonLine,
  RiSunLine,
} from "@remixicon/react";
import { usePathname, useSearchParams } from "next/navigation";
import { PROTOTYPE_CAUSES, type PrototypeCause } from "@/lib/prototype-causes";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { previewReferralNoticeIsNew, previewUsdcBalanceCents } from "@/lib/local-preview";
import { useT } from "@/components/I18nProvider";
import { donateTabWord, homeCopy } from "@/lib/i18n/revamp-home";
import { entryCopy } from "@/lib/i18n/home-entry";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { homeFit } from "@/lib/home-fit";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import MoneyFlow from "@/components/ui/MoneyFlow";
import HomeDonationTicker from "@/components/HomeDonationTicker";
import HomeCausePicks from "@/components/HomeCausePicks";
import HomeAccountButton from "@/components/HomeAccountButton";
import HomeLanguageMenu from "@/components/HomeLanguageMenu";
import HomeTour from "@/components/HomeTour";
import { useGoogleDirect } from "@/components/useGoogleDirect";
import { Ico } from "@/components/ui/icons";
import { setThemeChoice, useThemeChoice } from "@/lib/ui/theme-store";
import { useHideBalance } from "@/lib/ui/hide-balance";
import { openHomeCauses, type HomeCause, type HomeCauseCatalog, type HomeListedCauses, type HomeRecentDonations } from "@/lib/home-campaigns";
import { estimateUsdc, formatMarketValue, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { formatUsdcList, formatUsdcLocal } from "@/lib/usdc-money";
import type { Locale } from "@/lib/i18n/config";
import styles from "./PrototypeHomeScreen.module.css";

const DONORS = [
  { handle: "@jamal_r", amount: "$25" },
  { handle: "@ana.reyes", amount: "$5" },
];
const CAMPAIGN_ORDER = ["bantayan", "mei", "jakarta-kitchen", "bohol-library", "tita-ana", "baybayin-zines", "water-point", "river-cleanup"];
const USD = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const XLM_PER_USD = 8.92307692;
const MAX_STROOPS = 9_223_372_036_854_775_807n;
type BalanceCurrency = "USDC" | "XLM" | "PHP" | "IDR" | "VND";
const BALANCE_CURRENCIES: { id: BalanceCurrency; name: string }[] = [
  { id: "USDC", name: "USD Coin" },
  { id: "XLM", name: "Stellar Lumens" },
  { id: "PHP", name: "Philippine Peso" },
  { id: "IDR", name: "Indonesian Rupiah" },
  { id: "VND", name: "Vietnamese Dong" },
];
const FIAT_LOCALES: Record<Extract<BalanceCurrency, "PHP" | "IDR" | "VND">, Locale> = { PHP: "tl", IDR: "id", VND: "vi" };
const BALANCE_CURRENCY_KEY = "salapi_home_balance_currency.v1";
/** Below one XLM available, a USDC wallet's second line turns into a warning to contact support (DESIGN.md §1.5). It
 *  names no XLM: a USDC user never sees XLM, since network fees are Salapi's to cover (owner decision, 7 Dec 2026). */
const LOW_FEE_STROOPS = 10_000_000n;
const balanceCurrencyListeners = new Set<() => void>();
let balanceCurrencyMemory: BalanceCurrency = "USDC";

function isBalanceCurrency(value: string | null): value is BalanceCurrency {
  return BALANCE_CURRENCIES.some(currency => currency.id === value);
}

function readBalanceCurrency(): BalanceCurrency {
  try {
    const saved = window.localStorage.getItem(BALANCE_CURRENCY_KEY);
    if (isBalanceCurrency(saved)) balanceCurrencyMemory = saved;
  } catch { /* Keep the in-memory choice when storage is unavailable. */ }
  return balanceCurrencyMemory;
}

function subscribeBalanceCurrency(notify: () => void) {
  balanceCurrencyListeners.add(notify);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== BALANCE_CURRENCY_KEY && event.key !== null) return;
    balanceCurrencyMemory = isBalanceCurrency(event.newValue) ? event.newValue : "USDC";
    for (const listener of balanceCurrencyListeners) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    balanceCurrencyListeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

function saveBalanceCurrency(currency: BalanceCurrency) {
  balanceCurrencyMemory = currency;
  try { window.localStorage.setItem(BALANCE_CURRENCY_KEY, currency); }
  catch { /* The current page can still use the in-memory choice. */ }
  for (const listener of balanceCurrencyListeners) listener();
}

function useHomeBalanceCurrency(): BalanceCurrency {
  return useSyncExternalStore(subscribeBalanceCurrency, readBalanceCurrency, () => "USDC");
}

/** A ledger amount the server sent as digits (XLM stroops or USDC units, both i64 on Stellar); null when absent or malformed. */
function nativeStroops(value: string | undefined): bigint | null {
  if (!value || !/^(?:0|[1-9]\d{0,18})$/.test(value)) return null;
  const amount = BigInt(value);
  return amount <= MAX_STROOPS ? amount : null;
}

/** A USDC figure as the source prints it beside its USDC chip: grouped, two decimals, no "$" (the chip names the unit). */
function formatUsdcFigure(amount: number): string {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

function zeroDisplay(currency: BalanceCurrency): string {
  if (currency === "XLM") return "0";
  if (currency === "USDC") return formatUsdcFigure(0);
  const details = currency === "PHP" ? { locale: "en-PH", digits: 2 } : currency === "IDR" ? { locale: "id-ID", digits: 0 } : { locale: "vi-VN", digits: 0 };
  return new Intl.NumberFormat(details.locale, { style: "currency", currency, minimumFractionDigits: details.digits, maximumFractionDigits: details.digits }).format(0);
}

/** A USDC amount beside its USDC chip: exact, rounded toward zero to the cent, "< 0.01" below a cent, no "$". */
function formatUsdcChipFigure(units: bigint): string {
  return formatUsdcList(units).replace("$", "");
}

/**
 * A USDC wallet's figure in the chosen currency (PR-12): USDC is exact, with no "≈"; PHP, IDR and VND are the USDC
 * quote's estimate (formatUsdcLocal, "≈ ₱…"). Never XLM: for a USDC wallet XLM is only the network fee (owner decision,
 * 7 Dec 2026), so XLM is not offered as its balance currency. Null while a quote is unavailable.
 */
function usdcDisplay(units: bigint, currency: UsdcBalanceCurrency, prices: MarketPriceResult): string | null {
  if (currency === "USDC") return formatUsdcChipFigure(units);
  if (units === 0n) return `≈ ${zeroDisplay(currency)}`;
  return formatUsdcLocal(units, prices, FIAT_LOCALES[currency]);
}

/** The balance currencies a USDC wallet offers: every one but XLM. */
type UsdcBalanceCurrency = Exclude<BalanceCurrency, "XLM">;
const usdcBalanceCurrency = (currency: BalanceCurrency): UsdcBalanceCurrency => currency === "XLM" ? "USDC" : currency;

function displayEstimate(stroops: string, amount: bigint, currency: BalanceCurrency, prices: MarketPriceResult): string | null {
  // A browse surface never prints more than two XLM decimals (source `xlm(cents, 2)`; lib/format-stroops-display.ts).
  if (currency === "XLM") return formatXlmDisplay(amount, 2);
  if (amount === 0n) return zeroDisplay(currency);
  if (currency === "USDC") {
    const estimate = estimateUsdc(stroops, prices);
    return estimate === null ? null : formatUsdcFigure(estimate);
  }
  return formatMarketValue(stroops, prices, FIAT_LOCALES[currency]);
}

function formatUsdQuote(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 6, maximumFractionDigits: 6 }).format(amount);
}

function quoteUpdatedAt(prices: MarketPriceResult): number | null {
  return prices.status === "unavailable" ? null : Math.min(prices.assets.xlm.updatedAt, prices.assets.usdc.updatedAt) * 1000;
}

export type PrototypeHomeLiveData = {
  guest: boolean;
  handle: string | null;
  /** A signed-in account whose @username is not read yet: the greeting row keeps its height, empty, rather than greet a guest. */
  handlePending?: boolean;
  /** The account photo for the header button (useAccountPhoto in app/page.tsx); loading keeps a same-size shimmer. */
  photoUrl?: string | null;
  photoLoading?: boolean;
  /** The wallet state from the server. `asset: "USDC"` means this user's money is USDC (usdcForUser), so the card shows
   *  USDC first; `usdcUnits` without it is the USDC an XLM-first wallet also holds ([C10]). A guest never has either. */
  wallet: { address: string; pesos: number; nativeStroops?: string; asset?: "USDC"; usdcUnits?: string; xlmAvailableStroops?: string } | null;
  walletLoading: boolean;
  walletError: string;
  vaultBalanceStroops: string | null;
  /** The USDC vault's pool, already exact dollars ("$12.34"; phase only, [C8]). Null for the XLM vault, which reads "≈ $". */
  vaultExactLabel?: string | null;
  vaultLoading: boolean;
  catalog: HomeCauseCatalog & { status: "loading" | "ready" | "unavailable"; listed?: HomeListedCauses };
  /** The LIVE strip's confirmed Cause v2 donations, read after Home's own data has settled; null until then. */
  recentDonations?: HomeRecentDonations | null;
  /** The LIVE row the boot script held, kept until its donations answer (app/page.tsx). */
  liveHold?: boolean;
  /** [C25] The rollout phase is not `off`: a guest's Sign in offers the 100 Testnet USDC that signing in brings. */
  usdcSignInGrant?: boolean;
  onRetryWallet: () => void;
  onRetryCatalog: () => void;
};

/** The web version's own parts of Home (components/web/WebHome.tsx), drawn inside Home's box so the wallet card, actions
 *  and LIVE strip are this screen's own, laid out across a computer's window (PrototypeHomeScreen.module.css). */
export type HomeWebParts = (parts: { causes: HomeCause[]; vault: ReactNode }) => ReactNode;

/** The web version's Light/Dark switch beside the bell (owner, 17 Dec 2026). It keeps the choice You › Appearance keeps
 *  (lib/ui/theme-store.ts), so both stay in step and a reload opens on it. From Device it goes to the other look from
 *  the one on screen. */
function WebThemeToggle({ label }: { label: string }) {
  const { theme } = useThemeChoice();
  const dark = theme === "dark";
  return <button type="button" className={`${styles.round} ${styles.webOnly}`} aria-label={label} aria-pressed={dark}
    onClick={() => setThemeChoice(dark ? "light" : "dark")}>
    {dark ? <RiSunLine size={22} aria-hidden="true" /> : <RiMoonLine size={22} aria-hidden="true" />}
  </button>;
}

/**
 * A guest's way in: always Salapi's own white "Sign in with Google" pill, as the prototype draws it (Home08
 * `.hc-signin`). Never Google's own button here: for a returning browser it draws a personalised white
 * "Continue as <name> · <email>" box, broken on the blue card and in Dark, and it names the last account on a shared
 * device. Home loads no Google script at all. On a computer the pill signs in from Home as the welcome does (Ariq, 20 Dec
 * 2026: "sign in di home web langsung ke google juga"; components/useGoogleDirect): Chrome's account list over Home,
 * else Google's page in this tab, then back to /app. Elsewhere (a phone, a tablet, another origin) it opens Sign in,
 * which starts Google the right way for that browser. Rendered only on the guest card, so a signed-in Home prepares nothing.
 */
function GuestSignIn({ grant, children }: { grant: boolean; children: ReactNode }) {
  const { locale } = useT();
  const direct = useGoogleDirect();
  const busy = direct.phase !== "idle";
  return <Link prefetch={false} href={`/signin?next=${encodeURIComponent("/app")}`} data-usdc-grant={grant ? "true" : undefined}
    aria-busy={busy || undefined} aria-disabled={busy || undefined}
    onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // A new tab or window keeps the link.
      if (busy || direct.start("/app")) event.preventDefault();
    }}>
    <RiGoogleFill size={16} aria-hidden="true" />{direct.phase === "signing" ? entryCopy(locale, "Signing you in…")
      : direct.phase === "opening" ? entryCopy(locale, "Opening Google…") : children}
  </Link>;
}

/** An organizer's own causes (components/cause-v5/HomeCauses.tsx) in place of the phone's cause picks, and what the
 *  wallet card is then called: it leaves the causes' money out, so it is not the "Total balance". Absent for everyone else. */
export type HomeOrganizerParts = { balanceLabel: string; list: ReactNode };

export default function PrototypeHomeScreen({ liveData, web, organizer }: { liveData?: PrototypeHomeLiveData; web?: HomeWebParts; organizer?: HomeOrganizerParts }) {
  const { locale } = useT();
  const { prices, loading: pricesLoading, refresh: refreshPrices } = useMarketPrices();
  const checkedPrices = validateMarketPrices(prices);
  const copy = (phrase: string) => homeCopy(locale, phrase);
  const homeRef = useRef<HTMLDivElement>(null);
  const currency = useHomeBalanceCurrency();
  const [balanceCents, setBalanceCents] = useState(241_226);
  const [newNotification, setNewNotification] = useState(false);
  // Hide balance, the same choice as You › Security's switch (lib/ui/hide-balance.ts), read before the first paint.
  const [hidden, setHidden] = useHideBalance();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState("Nov 6, 2026, 8:10:04 PM");
  const pathname = usePathname();
  const search = useSearchParams();
  const causes = useMemo(() => CAMPAIGN_ORDER
    .map(id => PROTOTYPE_CAUSES.find(cause => cause.id === id))
    .filter((cause): cause is PrototypeCause => cause !== undefined), []);
  const catalog = liveData?.catalog;
  // Every Home cause surface (picks, peek, LIVE ticker) reads these rows: a seeded example cause in the viewer's language.
  const openCauses = useMemo(() => catalog?.status === "ready" ? openHomeCauses(catalog).map(cause => localizeHomeCause(cause, locale)) : [],
    [catalog, locale]);
  const causesLayout = search.get("causes") === "b" || search.get("causes") === "c" ? search.get("causes") : "a";
  const greeting = liveData && !liveData.guest && liveData.handle
    ? copy("Welcome, {username}").replace("{username}", `@${liveData.handle}`)
    : liveData && !liveData.guest && liveData.handlePending ? "" : copy("Welcome to Salapi");

  useLayoutEffect(() => {
    const home = homeRef.current;
    const phone = home?.closest<HTMLElement>(".sl-app-frame");
    if (!home || !phone) return;
    const fit = () => {
      const { tier, zoom } = homeFit(phone.clientWidth, phone.clientHeight);
      home.dataset.fit = tier;
      home.style.setProperty("--home-zoom", String(zoom));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(phone);
    return () => observer.disconnect();
  }, []);

  const isLive = Boolean(liveData);
  const walletStroops = liveData && !liveData.guest ? nativeStroops(liveData.wallet?.nativeStroops) : null;
  // A guest's figures are never read: the demo signer's wallet is not theirs ([C25]).
  const walletUsdcUnits = liveData && !liveData.guest ? nativeStroops(liveData.wallet?.usdcUnits) : null;
  const usdcFirst = Boolean(liveData && !liveData.guest && liveData.wallet?.asset === "USDC");
  const xlmAvailable = usdcFirst ? nativeStroops(liveData?.wallet?.xlmAvailableStroops) : null;
  const walletHasBalance = Boolean(liveData && !liveData.guest && !liveData.walletLoading && !liveData.walletError && walletStroops !== null
    && (!usdcFirst || walletUsdcUnits !== null));
  // A USDC wallet is empty when it holds no USDC: Send and Withdraw move USDC for it. Otherwise native XLM, as before.
  const emptyWallet = walletHasBalance && (usdcFirst ? walletUsdcUnits === 0n : walletStroops === 0n);
  // [C10] An XLM-first wallet that also holds USDC shows it on the card's second line, in every phase.
  const heldUsdc = !usdcFirst && walletUsdcUnits !== null && walletUsdcUnits > 0n ? walletUsdcUnits : null;
  const feeLow = usdcFirst && xlmAvailable !== null && xlmAvailable < LOW_FEE_STROOPS;
  const walletStroopsText = liveData?.wallet?.nativeStroops ?? null;
  const usdcEstimate = walletStroops === null || walletStroopsText === null ? null : walletStroops === 0n ? 0 : estimateUsdc(walletStroopsText, checkedPrices);
  const displayBalance = walletStroops === null || walletStroopsText === null ? null : displayEstimate(walletStroopsText, walletStroops, currency, checkedPrices);
  const quoteTimestamp = quoteUpdatedAt(checkedPrices);
  const quoteTimeText = quoteTimestamp === null ? null : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium" }).format(quoteTimestamp);

  useEffect(() => {
    if (isLive) return;
    setBalanceCents(previewUsdcBalanceCents());
    setNewNotification(previewReferralNoticeIsNew());
  }, [isLive]);

  useEffect(() => {
    if (!currencyOpen && !pricesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setCurrencyOpen(false); setPricesOpen(false); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currencyOpen, pricesOpen]);

  const updateReady = !liveData && (pathname === "/" || pathname === "/app") && search.get("update") === "ready";
  const balanceUsd = USD(balanceCents);
  const balanceXlm = ((balanceCents / 100) * XLM_PER_USD).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toggleHidden = () => setHidden(!hidden);
  const entry = (phrase: Parameters<typeof entryCopy>[1], vars?: Record<string, string>) => entryCopy(locale, phrase, vars);
  const walletHref = (href: string) => liveData?.guest ? `/signin?next=${encodeURIComponent(href)}` : href;
  // While USDC is rolling out (the phase is not `off`), the guest's pill says what signing in brings: 100 Testnet USDC
  // from Salapi's grant. The card keeps its height; the demo signer's own wallet is never shown ([C25]).
  const guestSignIn = <GuestSignIn grant={!!liveData?.usdcSignInGrant}>
    {liveData?.usdcSignInGrant ? <span>{entry("Sign in to get 100 Testnet USDC")}</span> : copy("Sign in with Google")}
  </GuestSignIn>;

  return <div ref={homeRef} className={`${styles.home} sl-stagger${liveData ? ` ${styles.liveHome}` : ""}`} data-fit="full" data-testid={liveData ? "home-dashboard" : "prototype-home"}>
    <header className={styles.greeting}>
      {/* The web version only (owner, 17 Dec 2026): the way back to the landing page, as the landing's own App view has.
          A plain link: the landing is a static page outside the app. */}
      {web && <a href="/landing" className={`${styles.webBack} ${styles.webOnly}`} aria-label={copy("Back to Salapi’s home page")}>{Ico.back({ size: 20, c: "var(--sl-ink)" })}</a>}
      {/* The mark is a picture, not a control (source `Home08`). */}
      <span className={styles.mark}><Image src="/salapi-mark-prototype.svg" alt="Salapi" width={28} height={28} priority /></span>
      {/* The wordmark (owner pick H-D, 14 Dec 2026): the greeting stays as the page heading for screen readers only. */}
      <span className={styles.wordmark} aria-hidden="true" data-testid="home-wordmark">Salapi</span>
      <h1 className="sr-only">{greeting}</h1>
      {/* K8 (owner pick, 20 Dec 2026): the language pill, before the web version's theme button and the bell. */}
      <HomeLanguageMenu />
      {web && <WebThemeToggle label={copy("Dark theme")} />}
      <Link prefetch={false} href="/notifications" className={`${styles.round} ${newNotification ? styles.hasNotification : ""}`} aria-label={copy("Notifications")}>
        <RiNotification3Line size={24} aria-hidden="true" />{newNotification && <span className={styles.notificationDot} aria-hidden="true" />}
      </Link>
      <HomeAccountButton guest={liveData?.guest ?? false} handle={liveData?.handle ?? null} photoUrl={liveData?.photoUrl ?? null} photoLoading={liveData?.photoLoading ?? false} />
    </header>

    <section className={styles.balance} aria-label={liveData ? entry("Your Testnet wallet") : "Total balance"}>
      <div className={styles.balanceHeader}>
        <span><span className={styles.balanceLabel}>{liveData?.guest ? copy("Wallet") : organizer?.balanceLabel ?? copy("Total balance")}</span>
          {/* K11 Option A (owner pick, 20 Dec 2026; not in source Home08): the eye right after the label hides or shows the
              figure, the same choice as Security's Hide balance. A guest has no balance to hide. */}
          {liveData?.guest ? null : <button type="button" className={styles.eye} aria-label={copy("Hide balance")} aria-pressed={hidden}
            onClick={toggleHidden} data-testid="home-balance-eye">
            {hidden ? <RiEyeOffLine size={16} aria-hidden="true" /> : <RiEyeLine size={16} aria-hidden="true" />}
          </button>}
          <span className={styles.testnet}>Testnet</span></span>
        <span className={styles.stellar} role="img" aria-label="Powered by Stellar" />
      </div>
      {liveData ? liveData.guest ? <div className={styles.liveGuest}>
        <strong>{copy("Guest account")}</strong>{guestSignIn}
      </div> : <div className={styles.liveBalance}>
        {hidden ? <>
          {/* "Hide balance" (Figma 59) is on: no figure, the currency it would be in, and a second line that names no
              amount: a USDC wallet's plain Testnet line (K11 board), an XLM wallet's way to the switch in Security. */}
          <div className={styles.balanceAmount}>
            <strong aria-label={entry("Balance hidden")} data-home-balance-hidden>•••••</strong>
            <button type="button" className={styles.currency} aria-label={entry("Balance shown in {name}. Change", { name: usdcFirst ? usdcBalanceCurrency(currency) : currency })} onClick={() => setCurrencyOpen(true)}>
              {usdcFirst ? usdcBalanceCurrency(currency) : currency}<RiArrowDownSLine size={18} aria-hidden="true" />
            </button>
          </div>
          {usdcFirst ? <button type="button" className={styles.priceLine} aria-haspopup="dialog" onClick={() => setPricesOpen(true)}>
            <span>{entry("Testnet USDC · no real value")}</span><RiInformationLine size={16} aria-hidden="true" />
          </button> : <Link prefetch={false} href="/you/security" className={styles.priceLine}>{copy("Hidden. Show it in Security")}</Link>}
        </> :
          liveData.walletError ? <div role="status"><button type="button" className={styles.walletRetry} onClick={liveData.onRetryWallet}>{liveData.walletError} {copy("Retry")}</button></div> :
            liveData.walletLoading ? <div className={styles.balanceLoading} role="status" aria-busy="true" aria-label={entry("Loading wallet balance")}><span className={styles.balanceSkeleton} aria-hidden="true" /></div> :
              !walletHasBalance || walletStroops === null ? <p className={styles.liveBalanceState} role="status">{copy("Your wallet balance is unavailable.")}</p> :
                usdcFirst && walletUsdcUnits !== null ? <UsdcFirstBalance units={walletUsdcUnits} xlmAvailable={xlmAvailable} feeLow={feeLow}
                  currency={usdcBalanceCurrency(currency)} prices={checkedPrices} pricesLoading={pricesLoading} empty={emptyWallet}
                  onCurrency={() => setCurrencyOpen(true)} onPrices={() => setPricesOpen(true)} /> : <>
                <div className={styles.balanceAmount} data-native-stroops={walletStroops.toString()}>
                  <strong data-home-balance data-balance-currency={currency} aria-live="polite">
                    {currency === "XLM" ? displayBalance : displayBalance === null ? pricesLoading ? entry("Loading price…") : entry("Market price unavailable") : `≈ ${displayBalance}`}
                  </strong>
                  <button type="button" className={styles.currency} aria-label={entry("Balance shown in {name}. Change", { name: currency })} onClick={() => setCurrencyOpen(true)}>
                    {currency}<RiArrowDownSLine size={18} aria-hidden="true" />
                  </button>
                </div>
                {walletStroops === 0n ? <p className={styles.priceLine}>{entry("Add money to send or withdraw.")}</p> :
                  heldUsdc !== null ? <button type="button" className={styles.priceLine} data-home-usdc={heldUsdc.toString()} aria-haspopup="dialog"
                    onClick={() => setPricesOpen(true)}>
                    {/* [C10] The USDC this XLM-first wallet holds, exact, in place of the estimate line (the card cannot grow). */}
                    <span>{entry("Also {amount} USDC", { amount: formatUsdcChipFigure(heldUsdc) })}</span>
                    <RiInformationLine size={16} aria-hidden="true" />
                  </button> :
                  <button type="button" className={styles.priceLine} aria-label={copy("Price details")} data-price-status={checkedPrices.status}
                    onClick={() => setPricesOpen(true)}>
                    <span>{currency === "USDC"
                      ? `≈ ${formatXlmDisplay(walletStroops, 2)} XLM`
                      : usdcEstimate === null ? pricesLoading ? entry("Loading market price…") : entry("Market price unavailable") : `≈ ${formatUsdcFigure(usdcEstimate)} USDC`}</span>
                    <RiInformationLine size={16} aria-hidden="true" />
                  </button>}
              </>}
      </div> : <>
        <div className={styles.balanceAmount}>
          <strong>{hidden ? "•••••" : currency === "USDC" ? balanceUsd : balanceXlm}</strong>
          {!hidden && <button type="button" className={styles.currency} aria-label={`Balance shown in ${currency}. Change`} onClick={() => setCurrencyOpen(true)}>
            {currency}<RiArrowDownSLine size={18} aria-hidden="true" />
          </button>}
        </div>
        {hidden ? <button type="button" className={styles.priceLine} onClick={toggleHidden}>{copy("Hidden. Show it in Security")}</button> :
          <button type="button" className={styles.priceLine} aria-label={copy("Price details")} onClick={() => setPricesOpen(true)}>
            <span>≈ {currency === "USDC" ? balanceXlm + " XLM" : "$" + balanceUsd + " USDC"}</span><RiInformationLine size={16} aria-hidden="true" />
          </button>}
      </>}
    </section>

    <nav className={styles.actions} data-locale={locale} aria-label={copy("Wallet actions")} data-tour="wallet-actions">
      <Action href={walletHref("/topup")} label={copy("Top up")}><RiArrowDownLine size={20} aria-hidden="true" /></Action>
      <Action href={walletHref("/withdraw")} label={copy("Withdraw")} disabled={Boolean(!liveData?.guest && emptyWallet)}><RiArrowUpLine size={20} aria-hidden="true" /></Action>
      <Action href={walletHref("/send")} label={copy("Send")} disabled={Boolean(!liveData?.guest && emptyWallet)}><RiSendPlaneLine size={20} aria-hidden="true" /></Action>
      <Action href={walletHref("/receive")} label={copy("Receive")}><RiQrCodeLine size={20} aria-hidden="true" /></Action>
    </nav>

    {organizer ? <div className={styles.organizer}>{organizer.list}</div> : null}
    {/* After the wallet card, so Tab reaches Sign in first (it was the 21st stop, 22 Dec 2026); the web grid places each part by name. */}
    {liveData && web?.({ causes: openCauses, vault: <HomeVaultValue balance={liveData.vaultBalanceStroops} exact={liveData.vaultExactLabel ?? null} loading={liveData.vaultLoading} fallback={copy("View vault")} /> })}

    {catalog ? <HomeDonationTicker causes={openCauses} donations={liveData?.recentDonations} hold={catalog.status === "loading" || !!liveData?.liveHold} /> :
      <section className={styles.ticker} aria-label="Sample donation activity">
        <span className={styles.live}><i />SAMPLE</span>
        <div className={styles.tickerWindow}>
          <div className={styles.tickerTrack}>
            {[...causes, ...causes].flatMap((cause, index) => DONORS.map((donor, donorIndex) => {
              const copy = index >= causes.length;
              return <Link prefetch={false} key={`${index}-${cause.id}-${donorIndex}`} href={`/cause/${cause.id}`} className={styles.tickerItem} aria-hidden={copy || undefined} tabIndex={copy ? -1 : undefined}>
                <strong>{donor.handle}</strong><span>gave</span><strong>{donor.amount}</strong><span>to</span><span>{cause.id === "bantayan" ? "Bantayan Island school roofs" : cause.id === "mei" ? "Ate Mei needs dialysis" : cause.id === "jakarta-kitchen" ? "North Jakarta community kitchen" : cause.id === "bohol-library" ? "Barangay library in Bohol" : cause.title}</span>
              </Link>;
            }))}
          </div>
        </div>
      </section>}

    {organizer ? null : liveData ? <HomeCausePicks causes={openCauses} listed={liveData.catalog.listed ?? null} now={liveData.catalog.now} loading={liveData.catalog.status === "loading"}
      unavailable={liveData.catalog.status === "unavailable"} onRetry={liveData.onRetryCatalog} /> : <section className={styles.causes} aria-labelledby="prototype-home-causes">
      <div className={styles.sectionHeading}>
        <h2 id="prototype-home-causes">{donateTabWord(locale)}</h2>
        <Link prefetch={false} href="/causes" data-tab-link="">{copy("See all")}</Link>
      </div>
      {causesLayout === "b" ? <div className={styles.causeLayoutB} aria-label="Featured cause and more causes">
        {causes.slice(0, 3).map((cause, index) => index === 0 ? <Link prefetch={false} key={cause.id} href={`/cause/${cause.id}`} className={styles.featuredCause}>
          <span className={styles.featuredPhoto}>{cause.image ? <Image src={cause.image} alt="" fill sizes="150px" /> : <span className={styles.coverFallback}>♡</span>}{index === 0 && <span className={styles.ribbon}>FEATURED</span>}</span>
          <span className={styles.featuredBody}><strong>{cause.title}</strong><span className={styles.featuredProgress}><i style={{ width: `${Math.min(100, Math.round(cause.raised / cause.target * 100))}%` }} /></span><span className={styles.featuredMoney}>≈ {USD(cause.raised)} USDC</span><small>raised of {USD(cause.target)}</small></span>
        </Link> : null)}
        <div className={styles.featuredList}>{causes.slice(1, 3).map(cause => <Link prefetch={false} key={cause.id} href={`/cause/${cause.id}`} className={styles.featuredRow}>
          {cause.image ? <Image src={cause.image} alt="" width={32} height={32} /> : <span className={styles.rowFallback}>♡</span>}
          <span><strong>{cause.title}</strong><i><b style={{ width: `${Math.min(100, Math.round(cause.raised / cause.target * 100))}%` }} /></i></span>
          <small>{Math.round(cause.raised / cause.target * 100)}%</small>
        </Link>)}</div>
      </div> : causesLayout === "c" ? <div className={styles.causeLayoutC} aria-label="Causes grid">
        {causes.slice(0, 4).map((cause, index) => <Link prefetch={false} key={cause.id} href={`/cause/${cause.id}`} className={styles.causeTile} data-featured={index === 0 || undefined}>
          {cause.image ? <Image src={cause.image} alt="" fill sizes="156px" /> : <span className={styles.coverFallback}>♡</span>}
          <span className={styles.causeTileShade} />{index === 0 ? <span className={styles.ribbon}>FEATURED</span> : null}
          <span className={styles.causeTileCopy}><strong>{cause.title}</strong><span><i><b style={{ width: `${Math.min(100, Math.round(cause.raised / cause.target * 100))}%` }} /></i><small>{Math.round(cause.raised / cause.target * 100)}%</small></span></span>
        </Link>)}
      </div> : <div className={styles.causeRow} aria-label="Featured causes">
        {causes.map((cause, index) => <CauseCard key={cause.id} cause={cause} featured={index === 0} />)}
      </div>}
    </section>}

    {/* Only the Disaster Vault, across the row (owner, 17 Dec 2026: the two Coming soon tiles beside it are gone). */}
    <section className={styles.tiles} aria-label="More from Salapi" data-testid="home-shortcuts">
      <Link prefetch={false} href="/vault" className={`${styles.tile} ${styles.vaultTile}`}>
        <span className={styles.vaultPig} aria-hidden="true"><img src="/prototype-ui/disaster-vault-funded-288.webp" alt="" /></span>
        <strong>{copy("Disaster Vault")}</strong><span>{liveData ? <HomeVaultValue balance={liveData.vaultBalanceStroops} exact={liveData.vaultExactLabel ?? null} loading={liveData.vaultLoading} fallback={copy("View vault")} /> : "$1,284.20"}</span>
      </Link>
    </section>

    {/* K12: once per account after sign-in (components/HomeTour.tsx checks the session; never a guest). */}
    {liveData?.guest ? null : <HomeTour />}

    {updateReady ? <div className={styles.update} role="status">
      <span aria-hidden="true">↓</span><strong>Update ready</strong>
      <button type="button" onClick={() => window.location.assign("/app")}>Update</button>
      <button type="button" aria-label="Dismiss update notice" onClick={() => window.history.replaceState(null, "", "/app")}>×</button>
    </div> : null}

    {(!liveData || !liveData.guest) && currencyOpen ? <BottomSheet title={entry("Show balance in")} onClose={() => setCurrencyOpen(false)}>
      <div className={styles.currencyOptions} role="radiogroup" aria-label={entry("Balance currency")}>
        {(liveData ? usdcFirst ? BALANCE_CURRENCIES.filter(option => option.id !== "XLM") : BALANCE_CURRENCIES : BALANCE_CURRENCIES.slice(0, 2)).map(option => <button key={option.id} type="button" role="radio" aria-checked={(usdcFirst ? usdcBalanceCurrency(currency) : currency) === option.id} onClick={() => { saveBalanceCurrency(option.id); setCurrencyOpen(false); }}>
          <span><Image src={`/home-money/${option.id.toLowerCase()}.svg`} alt="" width={24} height={24} className={styles.currencyIcon} />{option.id} · {option.name}</span><i className={styles.radio} />
        </button>)}
      </div>
    </BottomSheet> : null}

    {(!liveData || !liveData.guest) && pricesOpen ? <BottomSheet title={entry("Prices")} onClose={() => setPricesOpen(false)}>
      {liveData ? <>
        <p className={styles.priceStatus} role="status" data-price-status={checkedPrices.status}>
          {entry(pricesLoading ? checkedPrices.status === "stale" ? "Refreshing · showing last known prices" : checkedPrices.status === "unavailable" ? "Loading market prices…" : "Refreshing prices…" : checkedPrices.status === "unavailable" ? "Market prices unavailable" : checkedPrices.status === "stale" ? "Last known prices · stale" : "Current market prices")}
        </p>
        <dl className={styles.priceRows}>
          {/* A USDC wallet sees no XLM at all (owner decision, 7 Dec 2026): no XLM price and no network-fee balance. */}
          {usdcFirst ? null : <div><dt><Image src="/home-money/xlm.svg" alt="" width={20} height={20} className={styles.moneyIcon} />XLM</dt><dd>{checkedPrices.status === "unavailable" ? entry("Unavailable") : formatUsdQuote(checkedPrices.assets.xlm.prices.usd)}</dd></div>}
          <div><dt><Image src="/home-money/usdc.svg" alt="" width={20} height={20} className={styles.moneyIcon} />USDC</dt><dd>{checkedPrices.status === "unavailable" ? entry("Unavailable") : formatUsdQuote(checkedPrices.assets.usdc.prices.usd)}</dd></div>
          <div><dt>{entry("Updated")}</dt><dd>{quoteTimeText ?? entry("Unavailable")}</dd></div>
        </dl>
        <p className={styles.priceSource}>{entry("Prices by")} <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">
          <span className={styles.coingeckoLockup} role="img" aria-label="CoinGecko">
            <Image src="/home-money/coingecko-mark.png" alt="" width={16} height={16} className={styles.coingeckoMark} />
            <span className={styles.coingeckoWord} aria-hidden="true" />
          </span>
        </a></p>
        <p className={styles.quoteNote}>{entry(usdcFirst
          ? "Your balance is Circle-issued Testnet USDC, shown exactly. Local currency values are estimates. Testnet assets have no monetary value. Quotes refresh every 60 seconds while this app is visible."
          : heldUsdc !== null
            ? "The USDC this wallet holds is shown exactly. Other USDC and local currency values are estimates of its Testnet XLM. Testnet XLM and Testnet USDC have no monetary value. Quotes refresh every 60 seconds while this app is visible."
            : "USDC and local currency values are estimates. This wallet holds Testnet XLM, not USDC; Testnet XLM has no monetary value. Quotes refresh every 60 seconds while this app is visible.")}</p>
        <button className={styles.refresh} type="button" disabled={pricesLoading} onClick={() => { void refreshPrices(true); }}>
          {!pricesLoading && <RiRefreshLine size={18} aria-hidden="true" />}{entry(pricesLoading ? "Refreshing prices…" : "Refresh prices")}
        </button>
      </> : <>
        <dl className={styles.priceRows}>
          <div><dt><i className={styles.xlmIcon}>✦</i>XLM</dt><dd>$0.1120489</dd></div>
          <div><dt><i className={styles.usdcIcon}>$</i>USDC</dt><dd>$0.999532</dd></div>
          <div><dt>Updated</dt><dd>{refreshedAt}</dd></div>
        </dl>
        <p className={styles.priceSource}>Prices by <span><b>◉</b> CoinGecko</span></p>
        <button className={styles.refresh} type="button" onClick={() => setRefreshedAt(new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium" }))}>
          <RiRefreshLine size={18} aria-hidden="true" />Refresh prices
        </button>
      </>}
    </BottomSheet> : null}
  </div>;
}

/**
 * The card's figure and second line for a wallet whose money is USDC (PR-12), in the same two rows as the XLM card, so
 * the card keeps its height. The figure is exact USDC (no "≈"), or an estimate in the chosen currency. The second line
 * shows the exact USDC in another currency and "Testnet USDC · no real value" in USDC. Below 1 XLM available for network
 * fees it is a warning to contact support instead, with no XLM amount (owner decision, 7 Dec 2026: a USDC user sees no XLM).
 */
function UsdcFirstBalance({ units, xlmAvailable, feeLow, currency, prices, pricesLoading, empty, onCurrency, onPrices }: {
  units: bigint; xlmAvailable: bigint | null; feeLow: boolean; currency: UsdcBalanceCurrency; prices: MarketPriceResult; pricesLoading: boolean;
  empty: boolean; onCurrency: () => void; onPrices: () => void;
}) {
  const { locale } = useT();
  const entry = (phrase: Parameters<typeof entryCopy>[1], vars?: Record<string, string>) => entryCopy(locale, phrase, vars);
  const display = usdcDisplay(units, currency, prices);
  const line = feeLow ? entry("Network fees are running low. Contact Salapi support.")
    : currency !== "USDC" ? `${formatUsdcChipFigure(units)} USDC` : entry("Testnet USDC · no real value");
  return <>
    <div className={styles.balanceAmount} data-usdc-units={units.toString()}>
      <strong data-home-balance data-balance-currency={currency} data-balance-asset="USDC" aria-live="polite">
        {/* The kept balance rolls to the fresh one (MoneyFlow, owner decisions 10 Dec 2026); a new currency starts still. */}
        {display !== null ? <MoneyFlow key={currency} value={display} /> : pricesLoading ? entry("Loading price…") : entry("Market price unavailable")}
      </strong>
      <button type="button" className={styles.currency} aria-label={entry("Balance shown in {name}. Change", { name: currency })} onClick={onCurrency}>
        {currency}<RiArrowDownSLine size={18} aria-hidden="true" />
      </button>
    </div>
    {empty ? <p className={styles.priceLine}>{entry("Add money to send or withdraw.")}</p> :
      <button type="button" className={styles.priceLine} data-home-fee-line={xlmAvailable === null ? "unavailable" : xlmAvailable.toString()}
        data-fee-low={feeLow || undefined} aria-haspopup="dialog" onClick={onPrices}>
        <span>{line}</span>
        {feeLow ? <RiErrorWarningLine size={16} aria-hidden="true" /> : <RiInformationLine size={16} aria-hidden="true" />}
      </button>}
  </>;
}

function Action({ href, label, children, disabled = false }: { href: string; label: string; children: ReactNode; disabled?: boolean }) {
  const content = <><span>{children}</span>{label}</>;
  return disabled
    ? <button type="button" className={styles.action} aria-label={label} disabled>{content}</button>
    : <Link prefetch={false} href={href} className={styles.action} aria-label={label}>{content}</Link>;
}

function HomeVaultValue({ balance, exact, loading, fallback }: { balance: string | null; exact: string | null; loading: boolean; fallback: string }) {
  const { locale } = useT();
  const { prices } = useMarketPrices();
  // The USDC vault is dollars, exactly (no quote, no "≈"); the XLM vault is a market estimate, as before.
  // A re-read that moves the pool rolls the figure (MoneyFlow); the first value, kept or read, is drawn still.
  if (exact !== null && !loading) return <MoneyFlow value={exact} />;
  const value = balance === null ? null : formatMarketValue(balance, prices, locale);
  // While the pool is read, the figure's own place shimmers; a figure that cannot be read becomes the plain link text.
  if (loading) return <span className={styles.tileValueLoading} role="status" aria-busy="true" data-home-vault-loading>
    <span className="sr-only">{entryCopy(locale, "Loading vault balance")}</span><span className={`${styles.tileValueSkeleton} sl-skel`} aria-hidden="true" />
  </span>;
  return value ? <>≈ <MoneyFlow value={value} /></> : <>{fallback}</>;
}

function CauseCard({ cause, featured }: { cause: PrototypeCause; featured: boolean }) {
  const progress = Math.round(cause.raised / cause.target * 10_000) / 100;
  const category = cause.category;
  const raised = USD(cause.raised);
  const target = USD(cause.target);
  return <Link prefetch={false} href={`/cause/${cause.id}`} className={styles.causeCard} aria-label={`${category} ${featured ? "Featured " : ""}${cause.title} ${progress}% of goal, ${raised} USDC raised of ${target}`} data-featured={featured || undefined}>
    <span className={styles.cover}>
      {cause.image ? <Image src={cause.image} alt="" fill sizes="156px" /> : <span className={styles.coverFallback} aria-hidden="true">♡</span>}
      <span className={styles.category}>{category}</span>
      {cause.alsoIn?.length ? <span className={styles.extra}>+{cause.alsoIn.length}</span> : null}
      {featured ? <span className={styles.ribbon}>FEATURED</span> : null}
      {cause.status !== "Funding" ? <span className={styles.status}>{cause.status}</span> : null}
    </span>
    <span className={styles.cardBody}>
      <strong>{cause.title}</strong>
      <span className={styles.progress} role="img" aria-label={`${progress}% of goal`}><i style={{ width: `${Math.min(100, progress)}%` }} /></span>
      <span className={styles.raised}>≈ {raised} USDC</span>
      <span className={styles.goal}>raised of {target}</span>
    </span>
  </Link>;
}

/** A bottom sheet over the whole phone, tab bar included (source `BottomSheet`): it is drawn in the phone layer,
 *  not inside Home's own box, so its foot is the phone's foot and the dimmed page covers everything behind it. */
function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost(document.getElementById("phone-layer")); }, []);
  const sheet = <div className={styles.backdrop} role="presentation" data-testid="home-sheet" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className={styles.sheet} role="dialog" aria-modal="true" aria-label={title}>
      <div className={styles.sheetHandle} aria-hidden="true" />
      <h2>{title}</h2>
      {children}
    </section>
  </div>;
  return host ? createPortal(sheet, host) : null;
}

