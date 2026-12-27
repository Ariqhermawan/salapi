"use client";
import { requireWalletState } from "@/lib/wallet-state";

// You, ported from the prototype's You57 (src/screens/You57.tsx), regrouped by the owner on 10 Dec 2026 (pick A): the
// blue account card, then Salapi app (Install, Send feedback, Check for updates), Account, Preferences,
// Help & legal, and a lone Sign out row that asks first. Every row is one size with a Salapi doodle in its chip.
// Unavailable features stay labelled instead of resembling enabled controls.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RiPencilFill, RiUser3Line } from "@remixicon/react";
import { CopySimple } from "@phosphor-icons/react/dist/csr/CopySimple";
import type { ReactNode } from "react";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { youOverview, type YouCounts } from "@/app/you-read-actions";
import { clearPrivateCache, knownOwner, PRIVATE_KEYS, readCached, writeCached } from "@/lib/ui/private-cache";
import { privateCacheOwner } from "@/lib/ui/private-read";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { useT } from "@/components/I18nProvider";
import { LOCALE_META } from "@/lib/i18n/config";
import { DELETE_ACCOUNT_EMAIL } from "@/lib/i18n/account-delete";
import { accountCopy, type AccountCopyKey } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { accountPhotoCopy } from "@/lib/i18n/account-photo";
import { campaignDiscoveryCopy } from "@/lib/i18n/revamp-campaign-discovery";
import { CURRENCY } from "@/lib/ui/currency";
import { isLocalPreview, PREVIEW_WALLET } from "@/lib/local-preview";
import { themeChoiceName } from "@/lib/ui/theme";
import { useThemeChoice } from "@/lib/ui/theme-store";
import AccountAvatar from "@/components/AccountAvatar";
import AccountPhotoEditor from "@/components/AccountPhotoEditor";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { useCopyAddress } from "@/components/useCopyAddress";
import { useNoSessionCookie } from "@/components/SessionCookieHint";
import {
  Ico,
  Btn,
} from "@/components/ui/kit";
import { BottomSheet, useToast } from "./AccountKit";
import { useAccountCounts } from "./useAccountCounts";
import { appUpdate, useAppUpdate } from "@/lib/app-update";
import { shellCopy } from "@/lib/i18n/app-shell";
import { settingsTileCopy } from "@/lib/i18n/settings-tiles";
import { installHelp, promptInstall, useInstallState, type InstallHelp } from "@/lib/ui/install";
import { WhatsNewHistory } from "@/components/WhatsNewHistory";
import { REFERRAL_HIDDEN } from "@/lib/referral";
import { RELEASE_NOTES } from "@/lib/release-notes";
import { APP_VERSION, localStore, markRead } from "@/lib/whats-new";
import { givingSummary, type YouProfile } from "@/lib/you-profile";
import { GuestGiving, YourGiving, YouProfileExtras, YouSocials, shareProfile, youCopyFor } from "@/components/YouProfile";
import { showSupportedTab, YouTabs } from "@/components/YouTabs";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import { useWelcome } from "@/components/welcome/WelcomeProvider";
import { UNREAD_OWNED_CAUSES, type OwnedCauses } from "@/lib/owned-causes";
import type { YouTabsResult } from "@/lib/you-causes";
import you from "@/components/YouProfile.module.css";
import styles from "./SettingsRevamp.module.css";

/** Set just before the sign-out reload, so You can say "Signed out" once the page is back. */
const SIGNED_OUT_NOTICE = "salapi.signed-out";
/** Local preview only (NEXT_PUBLIC_LOCAL_PREVIEW=1, never Production): a sample profile so the profile view can be seen. */
const PREVIEW_PROFILE: YouProfile = { ownerId: "preview", socials: { instagram: "sampleuser", x: "sampleuser" }, showGiving: false, shownCauses: ["v3-1"], followers: 12, following: 8,
  gifts: [{ route: "v3-1", asset: "USDC", units: "745000000", at: "2026-09-20T03:00:00.000Z" }, { route: "v3-2", asset: "USDC", units: "120000000", at: new Date().toISOString() },
    { route: "v3-3", asset: "USDC", units: "50000000", at: "2026-11-02T03:00:00.000Z" }],
  tips: [{ asset: "USDC", units: "30000000", at: "2026-12-01T03:00:00.000Z" }] };
const PREVIEW_IMG = (name: string) => `/circles/generated/${name}.png`;
/** Local preview only, like PREVIEW_PROFILE: sample causes and News so the tabs can be seen. */
const PREVIEW_TABS: YouTabsResult = { ok: true, saved: ["v3-2"],
  causes: [
    { route: "v3-1", title: "Reading shelves for a barangay library", coverSrc: PREVIEW_IMG("barangay-library"), organizer: { wallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", handle: "bukuntukdesa" }, done: true },
    { route: "v3-2", title: "Free clinic day for elders in Bohol", coverSrc: PREVIEW_IMG("bohol-clinic-day"), organizer: { wallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", handle: "ruangpeduli" } },
    { route: "v3-3", title: "Water tanks for a Cebu fishing village", coverSrc: PREVIEW_IMG("cebu-water-tanks"), organizer: { wallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", handle: "ruangpeduli" } },
  ],
  news: [
    { id: "update:preview-2", kind: "update", at: "2026-12-14T02:00:00.000Z", cause: { version: "v3", id: "2", title: "Free clinic day for elders in Bohol", asset: "USDC" },
      title: "Clinic day is set for 20 December", body: "Two nurses and a doctor confirmed. We still need blood pressure cuffs." },
    { id: "update:preview-1", kind: "update", at: "2026-12-13T23:00:00.000Z", cause: { version: "v3", id: "1", title: "Reading shelves for a barangay library", asset: "USDC" },
      title: "All four shelves are up", body: "Thank you. 31 donors filled all four shelves. Photos of the opening are below.",
      media: [{ url: PREVIEW_IMG("barangay-library"), type: "image" }, { url: PREVIEW_IMG("bohol-reading-shelves"), type: "image" }, { url: PREVIEW_IMG("bohol-health-screening"), type: "image" }, { url: PREVIEW_IMG("bohol-clinic-day"), type: "image" }] },
    { id: "release:preview", kind: "release", at: "2026-12-12T11:30:00.000Z", cause: { version: "v3", id: "1", title: "Reading shelves for a barangay library", asset: "USDC" },
      stage: 1, amountUnits: "2000000000", transactionHash: "a".repeat(64) },
  ] };
const YOU_NOTICE = "salapi.you-notice";

/** `short`: the title a tile on the phone has room for; the whole one is still what a screen reader says. `hint`: a line that
 *  explains, kept for the ear on a tile, unlike `sub`, which is a value of this account or app. */
function SettingRow({
  icon,
  title,
  short,
  sub,
  hint,
  trailing,
  onClick,
  disabled,
  busy,
  switchOn,
  ariaLabel,
  className,
}: {
  icon: ReactNode;
  title: ReactNode;
  short?: string;
  sub?: ReactNode;
  hint?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  switchOn?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const content = (
    <>
      <span className={styles.rowIcon}>{icon}</span>
      <span className={styles.rowCopy}>
        <span className={styles.rowTitle}>{short ? longShort(title, short) : title}</span>
        {hint ? <span className={styles.rowSub} data-hint="">{hint}</span> : sub ? <span className={styles.rowSub}>{sub}</span> : null}
      </span>
      {trailing ? <span className={styles.rowTrailing}>{trailing}</span> : null}
    </>
  );
  return (
    onClick
      ? <button type="button" className={className ? `${styles.row} ${className}` : styles.row} onClick={onClick} disabled={disabled} aria-busy={busy} role={switchOn === undefined ? undefined : "switch"} aria-checked={switchOn} aria-label={switchOn === undefined ? undefined : ariaLabel}>{content}</button>
      : <div className={styles.row}>{content}</div>
  );
}

/** The whole words in a row; on a phone tile (SettingsRevamp.module.css .tiles) the short ones, with the whole ones for a screen reader. */
function longShort(long: ReactNode, short: ReactNode) {
  return <><span className={styles.long}>{long}</span><span className={styles.short} aria-hidden="true">{short}</span></>;
}

/** An email that may go on a second line, best before its @. */
function emailParts(email: string) {
  const at = email.lastIndexOf("@");
  return at > 0 ? <>{email.slice(0, at)}<wbr />{email.slice(at)}</> : email;
}

/** A row's doodle (owner 10 Dec 2026): Gemini art in the Causes category style, cut from one sheet so every icon is the
 *  same size (public/you-doodles/<name>.png, 96 px, drawn at 32). Decorative: the row's title names it. */
function doodle(name: string) {
  // eslint-disable-next-line @next/next/no-img-element -- a 96 px local PNG; next/image adds nothing at 32 px.
  return <img src={`/you-doodles/${name}.png`} alt="" width={32} height={32} />;
}

/** The signed-in owner's own receipts as a file (app/api/receipts/export). Read first, not a plain link: a link saves an
 *  error answer as if it were the file. The app on an iPhone's home screen has no downloads: a file link opens there
 *  with no way back, so there the file goes to the phone's own sheet ("Save to Files"). Throws when there is no file. */
async function downloadReceipts() {
  const response = await fetch("/api/receipts/export", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv")) throw new Error("No receipts file.");
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "salapi-receipts.csv";
  const file = new File([await response.blob()], name, { type: "text/csv" });
  // `standalone` exists only on an iPhone or iPad.
  if ((navigator as Navigator & { standalone?: boolean }).standalone && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); }
    catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // Late: a phone may ask first, and read the file only then.
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The sign-up month for the profile card, from Supabase Auth's `created_at`; nothing when it does not parse. */
function joinedMonth(createdAt: string | null | undefined, locale: string): string | null {
  const time = createdAt ? Date.parse(createdAt) : NaN;
  if (Number.isNaN(time)) return null;
  return new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale, { month: "short", year: "numeric" }).format(time);
}

function SectionLabel({ children, id }: { children: ReactNode; id: string }) {
  return (
    <h2 className={styles.sectionTitle} id={id}>{children}</h2>
  );
}

/** What You last showed this account (lib/ui/private-cache.ts PRIVATE_KEYS.you), all from verified reads. */
type YouKept = { ownerId: string; handle: string | null; address: string; email: string; counts: YouCounts; joinedAt?: string; profile?: YouProfile | null;
  /** The News, Supported and Saved tabs last read (public cause cards and News; amounts come from `profile`). */
  tabs?: YouTabsResult };
/** What You last showed the account this tab already knows (a soft navigation), read before the first render so the
 *  profile never starts as "Loading your profile". On a page load no account is known yet: the server's HTML and the
 *  first render agree, and the effect below fills it. */
function keptYou(): YouKept | null {
  const owner = knownOwner();
  const kept = owner ? readCached<YouKept>(owner, PRIVATE_KEYS.you)?.value : null;
  return kept && kept.ownerId === owner ? kept : null;
}

/** Your causes as this account last saw them; dropped with every other figure once money moves (isMoneyKey). */
const keptCauses = (owner: string) => readCached<OwnedCauses>(owner, PRIVATE_KEYS.yourCauses)?.value ?? null;

/** `inPanel`: inside Home's settings panel, whose own title names it, so the page heading stays out. `view="profile"`: You as
 *  a profile (owner decision 14 Dec 2026, board Y1v2; compact so it shows down to its tabs on one phone screen): the card,
 *  its counts and actions, Your giving and the tabs; the rows
 *  stay in the settings panel and at /settings. `header` is drawn first there (YouHeader, kept out of this module). */
export default function SettingsScreen({ inPanel = false, view = "settings", header }: {
  inPanel?: boolean; view?: "settings" | "profile"; header?: ReactNode } = {}) {
  const { t, locale, currency } = useT();
  const c = accountCopy(locale);
  const p = accountParityCopy(locale);
  const router = useRouter();
  const web = useWebView();
  // The web drawer on a computer is short (owner pick B, 20 Dec 2026, board B1): the card, "All settings" to the Settings page,
  // the Salapi app rows, Saved causes, Currency, Help & legal and Sign out. The rest lives on that page's rail, and the
  // header already holds the language, the look and the bell. The phone panel and /settings keep every row.
  const webLayout = useWebLayoutShown();
  const slim = inPanel && webLayout;
  const welcome = useWelcome();
  const configured = !isLocalPreview && supabaseConfigured();
  const [kept] = useState(() => configured ? keptYou() : null);
  // No Supabase session cookie: this browser cannot be signed in, and every read You makes answers as a guest's, so the
  // guest card is drawn from the first render, the server's HTML of a page load included (the root layout read the
  // request's cookies): no 40 px jump when the Sign in button and its note arrive. Any session cookie, even one that
  // turns out stale, leaves You waiting for its reads as before.
  const cookieGuest = useNoSessionCookie() && configured;
  const [name, setName] = useState<string | null>(isLocalPreview ? PREVIEW_WALLET.handle : kept?.handle ?? null);
  const [nameStatus, setNameStatus] = useState<"loading" | "ready" | "error">(isLocalPreview || kept ? "ready" : "loading");
  const [addr, setAddr] = useState<string>(isLocalPreview ? PREVIEW_WALLET.address : kept?.address ?? "");
  const [supaEmail, setSupaEmail] = useState<string | null>(kept?.email ?? null);
  const [joinedAt, setJoinedAt] = useState<string | null>(kept?.joinedAt ?? null);
  const [authChecked, setAuthChecked] = useState(!configured || kept !== null);
  const [authFailed, setAuthFailed] = useState(false);
  const [loadError, setLoadError] = useState<AccountCopyKey | "">("");
  const [signOutPending, setSignOutPending] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [savingReceipts, setSavingReceipts] = useState(false);
  const update = useAppUpdate();
  const [leaving, setLeaving] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const install = useInstallState();
  const [installSteps, setInstallSteps] = useState<InstallHelp | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const signOutInFlight = useRef(false);
  const photo = useAccountPhoto(() => signOutInFlight.current);
  // From You's one read (youOverview), shown only for the account the photo read verified too.
  const [ownedCounts, setOwnedCounts] = useState<YouCounts | null>(kept?.counts ?? null);
  // While the photo read runs, kept counts belong to the account the kept copy was verified for; the read then decides.
  const counts = useAccountCounts(photo.profile?.ownerId ?? (photo.status === "loading" ? kept?.ownerId ?? null : null), ownedCounts);
  const [toast, showToast] = useToast();
  const [copiedAddress, copyAddress] = useCopyAddress(addr, () => showToast(p.copyAddressFailed));
  const theme = useThemeChoice();
  const profileView = view === "profile";
  // You as a profile (lib/you-profile.ts): from the same one read, kept with the rest of what You showed.
  const [youProfile, setYouProfile] = useState<YouProfile | null>(isLocalPreview ? PREVIEW_PROFILE : kept?.profile ?? null);
  const [youProfileRead, setYouProfileRead] = useState<"loading" | "ready" | "failed">(isLocalPreview || kept?.profile ? "ready" : "loading");
  // Your causes (lib/owned-causes.ts), the profile's first tab for an organizer: null while it is read.
  const [ownedCauses, setOwnedCauses] = useState<OwnedCauses | null>(kept ? keptCauses(kept.ownerId) : null);
  // You's News, Supported and Saved tabs (board Y1v3): read only for the profile view, null while reading. What You last
  // showed this account fills them at once, as the profile above, while they are read again.
  const [youTabs, setYouTabs] = useState<YouTabsResult | null>(isLocalPreview ? PREVIEW_TABS : kept?.tabs?.ok ? { ...kept.tabs, kept: true } : null);

  useEffect(() => {
    let active = true;
    // Stale-while-revalidate (lib/ui/private-cache.ts): what You last showed this account (its @username, wallet
    // address, email and counts) fills each part that has not arrived yet; every part is still read below.
    const arrived = { handle: false, wallet: false, counts: false, email: false, profile: false, tabs: false, owned: false };
    const since = Date.now();
    const fresh: Partial<YouKept> = {};
    const keep = () => {
      if (!arrived.handle || !arrived.wallet || !arrived.counts || !arrived.email || !fresh.counts?.ownerId) return;
      void privateCacheOwner().then(owner => {
        // Not kept when a money write or a sign-out (any tab) dropped it while these reads ran.
        if (active && !signOutInFlight.current && owner && fresh.counts?.ownerId === owner && fresh.handle !== undefined && fresh.address && fresh.email)
          writeCached(owner, PRIVATE_KEYS.you, { ...fresh, profile: fresh.profile?.ownerId === owner ? fresh.profile : undefined, ownerId: owner }, { since });
      }).catch(() => {});
    };
    if (isLocalPreview && profileView) void import("@/lib/owned-causes-preview").then(({ previewOwnedCauses }) => {
      if (active) setOwnedCauses(previewOwnedCauses(new URLSearchParams(window.location.search).get("causes")));
    });
    if (!isLocalPreview) {
      if (configured) void privateCacheOwner().then(owner => {
        const kept = owner ? readCached<YouKept>(owner, PRIVATE_KEYS.you)?.value : null;
        if (!active || signOutInFlight.current || !kept || kept.ownerId !== owner) return;
        if (!arrived.handle) { setName(kept.handle); setNameStatus("ready"); }
        if (!arrived.wallet) setAddr(kept.address);
        if (!arrived.counts) setOwnedCounts(kept.counts);
        if (!arrived.profile && kept.profile) { setYouProfile(kept.profile); setYouProfileRead("ready"); }
        if (profileView && !arrived.tabs && kept.tabs?.ok) setYouTabs({ ...kept.tabs, kept: true });
        if (profileView && !arrived.owned) setOwnedCauses(keptCauses(kept.ownerId));
        if (!arrived.email) { setSupaEmail(kept.email); setJoinedAt(kept.joinedAt ?? null); setAuthFailed(false); setAuthChecked(true); }
      }).catch(() => {});
      // One Server Action for the @username, the wallet and the counts: separate ones ran one after another. Each part
      // arrives on its own, so the @username does not wait for the wallet or the counts.
      const overview = youOverview({ tabs: profileView });
      if (profileView) overview.then(read => read.tabs).then(value => {
        if (!active || signOutInFlight.current) return;
        arrived.tabs = true; setYouTabs(value ?? { ok: false });
        // Kept only when every part was read: an unread News or Saved would open the next visit on its error line.
        if (value?.ok && value.news !== null && value.saved !== null) { fresh.tabs = value; keep(); }
      }).catch(() => { if (active && !signOutInFlight.current) { arrived.tabs = true; setYouTabs({ ok: false }); } });
      if (profileView) overview.then(read => Promise.all([read.counts, read.owned])).then(async ([{ ownerId }, value]) => {
        if (!active || signOutInFlight.current) return;
        arrived.owned = true; setOwnedCauses(value ?? UNREAD_OWNED_CAUSES);
        // Kept for the account it was read for, and only when all of it was read.
        if (value && !value.problem && ownerId && ownerId === await privateCacheOwner() && active && !signOutInFlight.current)
          writeCached(ownerId, PRIVATE_KEYS.yourCauses, value, { since });
      }).catch(() => { if (active && !signOutInFlight.current) { arrived.owned = true; setOwnedCauses(UNREAD_OWNED_CAUSES); } });
      overview.then(read => read.counts).then(value => {
        if (!active || signOutInFlight.current) return;
        arrived.counts = true; fresh.counts = value; setOwnedCounts(value); keep();
      }).catch(() => {});
      overview.then(read => read.profile).then(value => {
        if (!active || signOutInFlight.current) return;
        arrived.profile = true; fresh.profile = value; setYouProfile(value); setYouProfileRead(value ? "ready" : "failed"); keep();
      }).catch(() => { if (active && !signOutInFlight.current) setYouProfileRead("failed"); });
      overview.then(read => read.handle).then((result) => {
        if (!active || signOutInFlight.current) return;
        arrived.handle = true;
        if (!result.ok) {
          setNameStatus("error");
          setLoadError("usernameLoad");
          return;
        }
        fresh.handle = result.handle;
        setName(result.handle);
        setNameStatus("ready");
        keep();
      }).catch(() => {
        if (!active || signOutInFlight.current) return;
        setNameStatus("error");
        setLoadError("usernameLoad");
      });
      overview.then(read => read.wallet).then(requireWalletState).then((w) => {
        if (!active || signOutInFlight.current) return;
        arrived.wallet = true; fresh.address = w.address; setAddr(w.address); keep();
      }).catch(() => { if (active && !signOutInFlight.current) setLoadError("settingsWalletLoad"); });
    }
    if (configured) {
      // Only use the Auth server's getUser response, not a cached session or
      // user-editable metadata. A failed lookup is not evidence of a guest.
      async function loadAccountEmail() {
        let authRequestStarted = false;
        try {
          const supabase = createSupabaseBrowser();
          authRequestStarted = true;
          const { data, error } = await supabase.auth.getUser();
          if (!active || signOutInFlight.current) return;
          arrived.email = true;
          if (error && !(isAuthSessionMissingError(error) && data.user === null)) {
            setSupaEmail(null); setJoinedAt(null);
            setAuthFailed(true);
            return;
          }
          const email = data.user?.email;
          if (data.user !== null && (!data.user || typeof email !== "string" || !email.trim())) {
            setSupaEmail(null); setJoinedAt(null);
            setAuthFailed(true);
            return;
          }
          arrived.email = true; fresh.email = email?.trim() || undefined;
          // The same verified Auth record says when the account was made (the card's "Joined" line).
          fresh.joinedAt = typeof data.user?.created_at === "string" ? data.user.created_at : undefined;
          setSupaEmail(email?.trim() ?? null);
          setJoinedAt(fresh.joinedAt ?? null);
          setAuthFailed(false);
          keep();
        } catch (error) {
          if (!active || signOutInFlight.current) return;
          arrived.email = true;
          setSupaEmail(null); setJoinedAt(null);
          setAuthFailed(!authRequestStarted || !isAuthSessionMissingError(error));
        } finally {
          if (active && !signOutInFlight.current) setAuthChecked(true);
        }
      }
      void loadAccountEmail();
    }
    return () => { active = false; };
  }, [configured, profileView]);

  // The page reloads after sign-out to drop private client state; the toast says it once it is back.
  // Delete account hands its farewell over the same way after its reload to You.
  useEffect(() => {
    try {
      const storage = window.sessionStorage;
      const notice = storage?.getItem(YOU_NOTICE);
      if (notice) { storage.removeItem(YOU_NOTICE); showToast(notice.slice(0, 160)); return; }
      if (storage?.getItem(SIGNED_OUT_NOTICE) !== "1") return;
      storage.removeItem(SIGNED_OUT_NOTICE);
      showToast(p.signedOut);
    } catch { /* Storage can be unavailable; the guest card already shows the result. */ }
  }, [showToast, p.signedOut]);

  // A guest's Sign in: the web version opens the welcome over Home (Ariq, 20 Dec 2026), the phone the Sign in page.
  function signInGuest() {
    if (!web) { router.push("/signin?next=%2Fyou"); return; }
    welcome.reopen();
    if (window.location.pathname !== "/app" && window.location.pathname !== "/") router.push("/app");
  }

  async function signOut() {
    if (isLocalPreview) { router.push("/signin"); return; }
    if (signOutInFlight.current) return;
    signOutInFlight.current = true;
    setSignOutPending(true);
    setSignOutError(false);
    let redirecting = false;
    try {
      // This device only (owner, 11 Dec 2026): the SDK default "global" also signed out the phone and the PWA.
      const { error } = await createSupabaseBrowser().auth.signOut({ scope: "local" });
      if (error) {
        setSignOutError(true);
        return;
      }
      try { window.sessionStorage?.setItem("salapi.signed-out", "1"); } catch { /* Only the toast depends on it. */ }
      // Every private read this tab kept for the account (lib/ui/private-cache.ts), in memory and in sessionStorage.
      try { clearPrivateCache(); } catch { /* The reload below drops memory; storage is checked by owner. */ }
      // The donation this tab just made belongs to this account (lib/cause-v2-just-donated.ts JUST_DONATED_KEY).
      try { window.sessionStorage?.removeItem("salapi.cause-v2-just-donated.v1"); } catch { /* Nothing kept. */ }
      // So does the tip it just made (lib/organizer-tip.ts JUST_TIPPED_KEY).
      try { window.sessionStorage?.removeItem("salapi.organizer-just-tipped.v1"); } catch { /* Nothing kept. */ }
      // And any tip whose outcome this tab was still checking (lib/organizer-tip.ts UNRESOLVED_TIP_PREFIX).
      try {
        const store = window.sessionStorage;
        const keys = [];
        for (let index = 0; index < (store?.length ?? 0); index += 1) {
          const key = store.key(index);
          if (key?.startsWith("salapi:testnet:unresolved-tip:")) keys.push(key);
        }
        for (const key of keys) store.removeItem(key);
      } catch { /* Nothing kept. */ }
      // Reload the document after auth cookies are cleared, discarding private
      // client-router state. The guest You page is where the prototype lands.
      window.location.href = new URL("/you", window.location.origin).href;
      redirecting = true;
    } catch {
      setSignOutError(true);
    } finally {
      // Allow a retry after failure, but keep the guard until navigation on success.
      if (!redirecting) {
        signOutInFlight.current = false;
        setSignOutPending(false);
      }
    }
  }
  const closeSignOut = () => { if (!signOutInFlight.current) setLeaving(false); };

  // A known registry handle has precedence. Without a handle, wait for the
  // verified account email instead of briefly presenting a generic identity.
  const profileStatus = cookieGuest && !name && !supaEmail && nameStatus !== "error" && !authFailed ? "ready"
    : nameStatus !== "ready" || name ? nameStatus : !authChecked ? "loading" : authFailed ? "error" : "ready";
  const signedIn = isLocalPreview || Boolean(supaEmail) || Boolean(name);
  // A session cookie (on a page load, the root layout's answer): almost surely signed in, so while the reads run You
  // already holds a signed-in account's rows, inert, and what this device kept fills them in place: nothing moves.
  const accountRows = signedIn || (configured && !cookieGuest && profileStatus === "loading");
  const webYou = web && profileView;
  // Known to be a guest (never while the reads run), so someone signed in never sees it flash by.
  const guest = profileStatus === "ready" && !signedIn;
  const guestView = profileView && guest;
  const display = profileStatus === "loading" ? c.profileLoading
    : profileStatus === "error" ? c.profileUnavailable
      : name ? `@${name}` : signedIn ? supaEmail ?? c.profileUnavailable : c.guestAccount;
  const avatarName = name ?? supaEmail ?? c.guestAccount;
  const avatarPhoto = signedIn && supaEmail && photo.status === "ready" && photo.profile?.email === supaEmail
    ? photo.profile.photoUrl : null;
  const photoEditable = !isLocalPreview && signedIn && Boolean(supaEmail) && photo.status === "ready" && photo.profile?.email === supaEmail;
  const shortAddr = addr ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : "-";
  const joined = joinedMonth(joinedAt, locale);
  const yc = youCopyFor(locale);
  // On a phone everything fits one screen (owner, 27 Dec 2026): two tiles a line. The web version on a computer keeps its rows.
  const tiles = !profileView && !webLayout;
  const short = tiles ? settingsTileCopy(locale) : null;
  const email = (address: string) => tiles ? emailParts(address) : address;
  const giving = youProfile?.gifts && youProfile.tips ? givingSummary(youProfile.gifts, youProfile.tips, new Date()) : null;
  // You's compact card (owner request 14 Dec 2026): the wallet and Joined share one line beside the photo.
  // On the profile the line's room is held with words as long as the real ones, unseen, so Joined going under the wallet on
  // a narrow phone moves nothing when the profile arrives.
  const joinedRoom = profileView ? c.joined.replace("{date}", joinedMonth("2026-11-15T12:00:00Z", locale) ?? "") : "\u00a0";
  const metaLine = (line: ReactNode) => profileView ? <span className={you.meta}>{line}</span> : line;
  const versionLine = shellCopy(locale, update === "none" ? "{version} \u00b7 Up to date" : "{version} \u00b7 An update is ready", { version: APP_VERSION });
  const quiet = (text: string) => <span className={styles.preferenceValue}>{text}</span>;
  const chevron = Ico.chev({ size: 20, c: "var(--sl-soft)" });
  const count = (value: number | null) => signedIn && value !== null ? quiet(value > 0 ? String(value) : c.noneYet) : null;

  return (
    // Its blocks follow one another in as You is opened (RouteMotion, owner 10 Dec 2026).
    // The web version (board C, 16 Dec 2026): You's card and giving in a column on the left, its causes beside them.
    <div className={`${styles.screen} sl-stagger${tiles ? ` ${styles.tiles}` : ""}`} data-panel={tiles && inPanel ? "" : undefined} data-web-wide={webYou ? "" : undefined} data-web-you={webYou ? "" : undefined}
      data-guest={guestView ? "" : undefined} data-one-page={guestView && !webLayout ? "" : undefined}>
      {/* No drawn title: the lit Profile tab already names the page (DESIGN.md, "You and the Causes tab show no
          page title"). The heading stays for screen readers. */}
      {profileView ? header : null}
      {inPanel || profileView ? null : <h1 className={styles.srOnly}>{t("nav.profile")}</h1>}
      {/* A guest has no wallet to load: the line said nothing and pushed the card down when it came. */}
      {loadError && !guest ? <p role="alert" className={styles.loadError}>{c[loadError]}</p> : null}

      {/* The account card (owner pick P1, 10 Dec 2026): Home's blue balance card and its waves, with the receipt card's
          Testnet pill and Stellar mark on top, so it reads as this person's own Salapi account. */}
      <WebColumn className={`${styles.webSide} sl-stagger`}>
      <section className={profileView ? `${styles.profile} ${you.compact}` : styles.profile} data-profile-state={profileStatus} data-long-name={tiles && display.length > 21 ? "" : undefined} aria-busy={profileStatus === "loading"} aria-label={c.accountDetails}>
        <span className={styles.profileTop}>
          <span className={styles.testnet}>Testnet</span>
          <span className={styles.stellarMark} aria-hidden="true" />
        </span>
        <span className={profileView ? `${styles.profileMain} ${you.main}` : styles.profileMain}>
        {/* Tapping the photo changes it (the edit badge says so). Only a verified account photo can be edited, and that
            does not wait for the username registry: a registry outage never locks the photo everyone sees. */}
        {photoEditable ? <button type="button" className={styles.avatarButton} aria-haspopup="dialog"
            aria-label={accountPhotoCopy(locale).edit} onClick={() => setPhotoOpen(true)} disabled={signOutPending} data-testid="you-photo-edit">
            <AccountAvatar name={avatarName} photoUrl={avatarPhoto} size={tiles ? 48 : 64} alt={accountPhotoCopy(locale).alt} />
            <span className={styles.avatarBadge} aria-hidden="true"><RiPencilFill size={12} /></span>
          </button>
          : profileStatus === "loading" || profileStatus === "error"
          ? <span className={styles.profileAvatarPlaceholder} aria-hidden="true" />
          : signedIn ? <span className={styles.avatarRing}><AccountAvatar name={avatarName} photoUrl={avatarPhoto} size={tiles ? 48 : 64} alt={accountPhotoCopy(locale).alt} /></span>
            // A guest has no name to take a letter from, so it is a person mark, never an invented initial (You57).
            : <span className={styles.guestMark} data-account-mark="guest" aria-hidden="true"><RiUser3Line size={28} /></span>}
        <span className={profileView ? `${styles.profileCopy} ${you.copy}` : styles.profileCopy}>
          {/* Loading draws a shimmer the width of a name, on the name's own 24 px line; "Loading your profile" is for
              screen readers only, never a placeholder anyone reads (handoff 10 Dec 2026, You item 3). */}
          {/* Two elements (keys), not one restyled: the name replaces the shimmer on the same 28 px line, so its text is not
              counted as moving down the 5 px the shimmer sits from the line's top. */}
          {profileStatus === "loading" ? <span key="loading" className={`${styles.profileName} ${styles.profileNamePlaceholder}`}>
            <span className={styles.srOnly}>{display}</span><span className={`${styles.profileNameSkeleton} sl-skel`} aria-hidden="true" />
          </span> : <span key="name" className={styles.profileName} data-guest-name={signedIn ? undefined : ""}>{display}</span>}
          {/* Loading keeps the wallet and Joined lines' height, so nothing below moves when the profile arrives. */}
          {profileStatus !== "ready" ? metaLine(<>
            {/* The wallet line's own box (an inline-flex on the text's line), so the address takes its place exactly. */}
            <span className={styles.walletCopy} aria-hidden="true">{profileView ? <><span>{"GD5E…LSJG"}</span><CopySimple size={14} /></> : "\u00a0"}</span>
            <span className={profileView ? `${styles.profileSub} ${you.joined}` : styles.profileSub} aria-hidden="true">{joinedRoom}</span>
          </>) : signedIn ? metaLine(<>
            <button type="button" className={styles.walletCopy} onClick={copyAddress} disabled={!addr || signOutPending} aria-label={copiedAddress ? c.walletAddressCopied : c.copyWalletAddress}>
              <span>{copiedAddress ? c.copied : shortAddr}</span>
              {copiedAddress ? Ico.check({ size: 14, c: "#fff" }) : <CopySimple size={14} aria-hidden="true" />}
            </button>
            {/* The sign-up month from the verified Auth record; its line is kept while that record is still on its way. */}
            <span className={profileView ? `${styles.profileSub} ${you.joined}` : styles.profileSub} aria-hidden={joined ? undefined : true}>{joined ? c.joined.replace("{date}", joined) : joinedRoom}</span>
          </>) : <span className={styles.profileSub}>{c.guestAccountDetails}</span>}
          {profileView && accountRows ? <YouSocials socials={youProfile?.socials ?? null} c={yc} /> : null}
        </span>
        {guest ? <Btn kind="primary" full={false} className={styles.profileSignIn} onClick={signInGuest}>{t("signin.signIn")}</Btn> : null}
        </span>
        {profileView && accountRows ? <YouProfileExtras ownerId={youProfile?.ownerId ?? null} handle={name} followers={youProfile?.followers ?? null}
          following={youProfile?.following ?? null} supported={giving?.causes ?? null} locale={locale} c={yc}
          onTotal={(kind, total) => setYouProfile(value => value && { ...value, [kind]: total })} onSupported={() => showSupportedTab(webLayout)}
          onShare={() => { if (name) void shareProfile(name, yc, showToast); }} /> : null}
      </section>

      {profileView && accountRows ? <YourGiving ownerId={youProfile?.ownerId ?? null} summary={giving}
        failed={youProfileRead === "failed" || (youProfileRead === "ready" && !giving)} showGiving={youProfile?.showGiving ?? false}
        onShowGiving={on => setYouProfile(value => value && { ...value, showGiving: on })} locale={locale} c={yc} toast={showToast} /> : null}
      </WebColumn>
      <WebColumn className={styles.webMain}>
      {profileView && signedIn ? <YouTabs gifts={youProfile?.gifts ?? null} tabs={youTabs} owned={ownedCauses} launched={counts.causes} onOwned={setOwnedCauses} ownerId={youProfile?.ownerId ?? null}
        shown={youProfile?.shownCauses ?? null} onShown={next => setYouProfile(value => value && { ...value, shownCauses: next })}
        toast={showToast} locale={locale} c={yc} />
        : guestView ? <GuestGiving c={yc} action={webLayout ? <Btn kind="primary" full={false} onClick={signInGuest}>{t("signin.signIn")}</Btn> : null} /> : null}
      </WebColumn>

      {profileView ? null : <>
      {/* Salapi app first (owner pick A, 10 Dec 2026): installing and reporting bugs are seen without scrolling. */}
      {slim ? <Btn kind="primary" className={styles.allSettings} trailing={Ico.chev({ size: 18, c: "currentColor" })} onClick={() => router.push("/settings/account")}>{c.allSettings}</Btn> : null}
      <SectionLabel id="app-title">{c.salapiApp}</SectionLabel>
      <section className={styles.sheet} aria-labelledby="app-title">
        <div className={styles.rows}>
          {/* "Install Salapi" (Catatu's PWA guide \u00a73, owner request 10 Dec 2026; not in source v4.2): the browser's own dialog
              when it has one, otherwise the steps for this browser. Hidden in the installed app (lib/ui/install.ts). */}
          {install !== "hidden" ? <SettingRow
            className={styles.installRow}
            icon={doodle("install")}
            title={shellCopy(locale, "Install Salapi")}
            hint={shellCopy(locale, "Open from home screen")}
            trailing={chevron}
            onClick={() => {
              const help = installHelp(navigator.userAgent, navigator.maxTouchPoints ?? 0);
              if (install !== "prompt" || help === "inapp") return setInstallSteps(help);
              void promptInstall().then(outcome => {
                if (outcome === "accepted") showToast(shellCopy(locale, "Salapi is installed"));
                if (outcome === "unavailable") setInstallSteps(help);
              });
            }}
          /> : null}
          <SettingRow
            icon={doodle("send-feedback")}
            title={c.sendFeedback}
            hint={c.feedbackDescription}
            onClick={() => router.push("/you/feedback")}
            trailing={chevron}
          />
          {/* "Check update" (source You57, review of 2026-11-16, comment 17): asks this deployment's /version.json. */}
          <SettingRow
            icon={doodle("check-updates")}
            title={c.checkForUpdates}
            short={short?.updates}
            sub={checkingUpdate ? shellCopy(locale, "Checking\u2026")
              : tiles ? longShort(versionLine, <>{APP_VERSION}{Ico.check({ size: 12, c: "var(--sl-success)" })}</>) : versionLine}
            trailing={update !== "none" && !checkingUpdate ? <span className={styles.textAction}>{shellCopy(locale, "Update")}</span> : chevron}
            busy={checkingUpdate}
            onClick={() => {
              if (checkingUpdate) return;
              if (update !== "none") return appUpdate.apply();
              setCheckingUpdate(true);
              void appUpdate.check().then(found => {
                setCheckingUpdate(false);
                if (found === "none") showToast(shellCopy(locale, "Salapi is up to date"));
                if (found === "offline") showToast(shellCopy(locale, "Could not check. Try again when you are online."));
              });
            }}
          />
          {/* "What's new" (owner decision 11 Dec 2026, after Catatu's update popup; not in source v4.2): the notes Home showed
              once, to read again. Reading them here also counts as read on Home. */}
          {RELEASE_NOTES.length ? <SettingRow
            icon={doodle("whats-new")}
            title={shellCopy(locale, "What's new")}
            hint={shellCopy(locale, "See recent changes")}
            trailing={chevron}
            onClick={() => { markRead(localStore()); setWhatsNewOpen(true); }}
          /> : null}
        </div>
      </section>

      <SectionLabel id="account-title">{p.account}</SectionLabel>
      {/* Busy while its held rows (a session cookie, the account still on its way) cannot be opened yet. */}
      <section className={styles.sheet} aria-labelledby="account-title" aria-busy={accountRows && !signedIn ? true : undefined}>
        <div className={styles.rows}>
          {slim ? null : <>
          {/* A claimed name is read-only (You57): it shows, it does not open a rename. */}
          <SettingRow
            icon={doodle("username")}
            title={t("settings.username")}
            onClick={profileStatus !== "ready" || name ? undefined : () => router.push("/username")}
            trailing={name ? quiet(`@${name}`) : profileStatus === "ready" ? <span className={styles.textAction}>{t("settings.claim")}</span> : undefined}
          />
          {accountRows ? <>
            <SettingRow
              icon={doodle("account-details")}
              title={c.accountDetails}
              short={short?.details}
              // The email's line is kept while it is on its way (or its read failed), so the title never moves.
              sub={supaEmail ? email(supaEmail) : "\u00a0"}
              onClick={signedIn ? () => router.push("/you/account") : undefined}
              trailing={chevron}
            />
            {REFERRAL_HIDDEN ? null : <SettingRow
              icon={doodle("invite-friends")}
              title={c.inviteFriends}
              onClick={signedIn ? () => router.push("/you/invite") : undefined}
              trailing={chevron}
            />}
          </> : null}
          </>}
          {/* Your causes are on the profile, their one place (owner, 24 Dec 2026). */}
          <SettingRow
            icon={doodle("saved-causes")}
            title={campaignDiscoveryCopy(locale)("Saved causes")}
            short={short?.saved}
            onClick={() => router.push("/you/saved")}
            trailing={<>{isLocalPreview ? quiet(c.noneYet) : count(counts.saved)}{chevron}</>}
          />
          {accountRows ? <SettingRow
            icon={doodle("terms")}
            title={savingReceipts ? p.receiptsSaving : p.receipts}
            hint={<span className={styles.rowWhole}>{p.receiptsSub}</span>}
            busy={savingReceipts}
            onClick={signedIn ? () => {
              if (savingReceipts) return;
              setSavingReceipts(true);
              void downloadReceipts().catch(() => showToast(p.receiptsFailed)).finally(() => setSavingReceipts(false));
            } : undefined}
            trailing={chevron}
          /> : null}
        </div>
      </section>

      <SectionLabel id="preferences-title">{t("settings.preferences")}</SectionLabel>
      <section className={styles.sheet} aria-labelledby="preferences-title">
        <div className={styles.rows}>
          {slim ? null : <SettingRow
            icon={doodle("language")}
            title={t("settings.language")}
            onClick={() => router.push("/settings/language")}
            trailing={<>{quiet(LOCALE_META[locale].native)}{chevron}</>}
          />}
          <SettingRow
            icon={doodle("currency")}
            title={p.currency}
            onClick={() => router.push("/settings/currency")}
            trailing={<>{quiet(CURRENCY[currency].code)}{chevron}</>}
          />
          {slim ? null : <>
          <SettingRow
            icon={doodle("appearance")}
            title={c.appearance}
            onClick={() => router.push("/settings/appearance")}
            // The look in effect (lib/ui/theme.ts): Device, Light or Dark.
            trailing={<>{quiet(c[themeChoiceName(theme.choice)])}{chevron}</>}
          />
          <SettingRow
            icon={doodle("notifications")}
            title={t("settings.notifications")}
            onClick={() => router.push("/notifications")}
            trailing={chevron}
          />
          <SettingRow
            icon={doodle("security")}
            title={t("settings.security")}
            onClick={() => router.push("/you/security")}
            trailing={chevron}
          />
          </>}
        </div>
      </section>

      <SectionLabel id="help-title">{c.helpLegal}</SectionLabel>
      <section className={styles.sheet} aria-labelledby="help-title">
        <div className={styles.rows}>
          <SettingRow
            icon={doodle("help-center")}
            title={c.helpCenter}
            onClick={() => router.push("/learn")}
            trailing={chevron}
          />
          {/* The address Privacy and Delete account already give; written out for a phone with no mail app. */}
          <SettingRow
            icon={doodle("send-feedback")}
            title={c.contactSupport}
            short={short?.support}
            sub={email(DELETE_ACCOUNT_EMAIL)}
            onClick={() => { window.location.href = `mailto:${DELETE_ACCOUNT_EMAIL}`; }}
            trailing={chevron}
          />
          <SettingRow
            icon={doodle("privacy")}
            title={c.privacy}
            onClick={() => router.push("/privacy")}
            trailing={chevron}
          />
          <SettingRow
            icon={doodle("terms")}
            title={c.terms}
            onClick={() => router.push("/terms")}
            trailing={chevron}
          />
        </div>
      </section>

      {accountRows ? <section className={styles.support} aria-label={t("settings.signOut")}>
        <button type="button" className={styles.signOutRow} disabled={!signedIn} onClick={() => { setSignOutError(false); setLeaving(true); }} aria-haspopup="dialog">{t("settings.signOut")}</button>
        <button type="button" className={styles.deleteAccountRow} disabled={!signedIn || signOutPending} onClick={() => router.push("/delete-account")}>{c.deleteAccount}</button>
      </section> : null}

      {/* A tile already names the version. */}
      {tiles ? null : <footer className={styles.footer}><span className={styles.version}>{`Salapi ${APP_VERSION}`}</span></footer>}
      </>}

      <BottomSheet open={photoOpen && photoEditable} onClose={() => setPhotoOpen(false)} title={accountPhotoCopy(locale).title} closeLabel={accountPhotoCopy(locale).cancel}>
        <AccountPhotoEditor photo={photo} name={avatarName} />
      </BottomSheet>
      <BottomSheet open={installSteps !== null} onClose={() => setInstallSteps(null)}
        title={shellCopy(locale, installSteps === "inapp" ? "Open in your browser first" : installSteps === "menu" ? "Install on this device" : "Install from Safari")}
        closeLabel={shellCopy(locale, "Done")}>
        <div className={styles.installSteps}>
          {installSteps === "inapp" ? <p>{shellCopy(locale, "This page is open inside another app. Tap ⋮ and choose Open in Chrome (or Open in Safari on iPhone), then install from there.")}</p>
            : installSteps === "menu" ? <>
              <p>{shellCopy(locale, "Open the browser menu (⋮ or ⋯) and choose Install app or Add to Home screen.")}</p>
              <p>{shellCopy(locale, "If Salapi is already installed, open it from your home screen.")}</p>
            </> : <>
              {installSteps === "ios-other" ? <p>{shellCopy(locale, "Open this page in Safari first.")}</p> : null}
              <ol>
                <li>{shellCopy(locale, "1. Tap Share in Safari (on newer iPhones it is in the ⋯ menu)")}</li>
                <li>{shellCopy(locale, "2. Choose Add to Home Screen")}</li>
                <li>{shellCopy(locale, "3. Tap Add")}</li>
              </ol>
            </>}
          <Btn kind="secondary" onClick={() => setInstallSteps(null)}>{shellCopy(locale, "Done")}</Btn>
        </div>
      </BottomSheet>
      <WhatsNewHistory open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
      <BottomSheet open={leaving} onClose={closeSignOut} title={p.signOutQuestion} closeLabel={p.cancel}>
        <div className={styles.signOutActions}>
          <button type="button" className={styles.signOutConfirm} onClick={signOut} disabled={signOutPending} aria-busy={signOutPending}>{signOutPending ? c.signingOut : t("settings.signOut")}</button>
          <Btn kind="secondary" disabled={signOutPending} onClick={closeSignOut}>{p.cancel}</Btn>
          {signOutError ? <p role="alert" className={styles.loadError}>{c.signOutError}</p> : null}
        </div>
      </BottomSheet>
      {/* The card's label changes silently; this says "copied" aloud. */}
      <span aria-live="polite" className="sr-only">{copiedAddress ? c.walletAddressCopied : ""}</span>
      {toast}
    </div>
  );
}
