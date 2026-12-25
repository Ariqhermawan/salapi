"use client";
import { useCallback, useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine, RiAtLine, RiCheckLine, RiFacebookCircleLine, RiFileCopyLine, RiInstagramLine, RiShieldCheckLine,
  RiTiktokLine, RiTwitterXLine, RiUserAddLine, RiWallet3Line } from "@remixicon/react";
import { accountDetails, saveSocials } from "@/app/account-details-actions";
import { Btn } from "@/components/ui/kit";
import { SOCIAL_LABELS, SOCIAL_PLATFORMS, socialUsername, type OrganizerSocials, type SocialPlatform } from "@/lib/organizer-socials";
import type { AccountDetails, AccountDetailsResult } from "@/lib/account-details";
import { accountDetailsCopy } from "@/lib/i18n/account-details";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { signupSourceCopy } from "@/lib/i18n/signup-source";
import type { SignupSource } from "@/lib/referral";
import { useT } from "@/components/I18nProvider";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { useWebLayoutShown, useWebView } from "@/components/WebView";
import WebSettings, { webSettingsStyles as web } from "@/components/web/WebSettings";
import { useCopyAddress } from "@/components/useCopyAddress";
import { EmptyState, accountKitStyles as kit, useToast } from "./AccountKit";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./AccountDetailsScreen.module.css";

/** What the sign-up recorded, if anything (You57 Account60: "Invited by" / "Joined via"). */
export type AccountSignup = { status: "ready"; source: SignupSource | null } | { status: "guest" | "preview" | "unavailable" };

/** A settings row as Account60 draws it (NavRow): icon, title, a quiet value, a chevron when it opens; a button when it acts. */
function DetailRow({ icon, title, value, href, onClick, label }: { icon: ReactNode; title: string; value: ReactNode; href?: string;
  onClick?: () => void; label?: string }) {
  const body = <><span className={styles.rowIcon} aria-hidden="true">{icon}</span><span className={styles.rowTitle}>{title}</span>{value}
    {href ? <RiArrowRightSLine size={20} className={styles.rowChev} aria-hidden="true" /> : null}</>;
  if (onClick) return <button type="button" className={styles.navRow} onClick={onClick} aria-label={label}>{body}</button>;
  return href ? <Link href={href} className={styles.navRow}>{body}</Link> : <div className={styles.navRow}>{body}</div>;
}

const SOCIAL_ICONS: Record<SocialPlatform, ReactNode> = {
  instagram: <RiInstagramLine size={20} />, tiktok: <RiTiktokLine size={20} />, facebook: <RiFacebookCircleLine size={20} />, x: <RiTwitterXLine size={20} />,
};
type Words = ReturnType<typeof accountDetailsCopy>;
const fieldsOf = (socials: OrganizerSocials) => Object.fromEntries(SOCIAL_PLATFORMS.map(platform => [platform, socials[platform] ?? ""])) as Record<SocialPlatform, string>;

/** Social links (owner request, 14 Dec 2026): a username, @username or profile link per site, shown as icons on the
 *  organizer page. Checked here as typed, then again by the server, which keeps only the username. */
function SocialLinks({ ownerId, saved, c }: { ownerId: string; saved: OrganizerSocials; c: Words }) {
  const [stored, setStored] = useState(() => fieldsOf(saved));
  const [fields, setFields] = useState(stored);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [invalid, setInvalid] = useState<SocialPlatform | null>(null);
  const dirty = SOCIAL_PLATFORMS.some(platform => fields[platform].trim() !== stored[platform]);
  async function save(event: FormEvent) {
    event.preventDefault();
    const wrong = SOCIAL_PLATFORMS.find(platform => socialUsername(platform, fields[platform]) === undefined) ?? null;
    setInvalid(wrong);
    if (wrong) return;
    setStatus("saving");
    try {
      const result = await saveSocials(ownerId, fields);
      if (result.ok) { const next = fieldsOf(result.socials); setStored(next); setFields(next); setStatus("saved"); return; }
      if (result.platform) setInvalid(result.platform);
      setStatus(result.platform ? "idle" : "failed");
    } catch { setStatus("failed"); }
  }
  // One page (owner, 14 Dec 2026): the four fields sit two by two, and a notice takes the hint's own two lines, so
  // checking or saving never moves Save under the tab bar.
  const notice = invalid ? c.socialInvalid.replace("{site}", SOCIAL_LABELS[invalid]) : status === "failed" ? c.socialFailed
    : status === "saved" && !dirty ? c.socialSaved : null;
  return <section className={styles.socials} aria-labelledby="social-links-title" id="social-links">
    <h2 id="social-links-title">{c.socials}</h2>
    <p className={styles.socialNote} data-tone={invalid || status === "failed" ? "error" : notice ? "saved" : undefined} aria-live="polite">
      {notice ?? c.socialsHint}</p>
    <form onSubmit={event => void save(event)} noValidate>
      <div className={styles.socialGrid}>
        {SOCIAL_PLATFORMS.map(platform => <label key={platform} className={styles.socialField}>
          <span className={styles.socialIcon} aria-hidden="true">{SOCIAL_ICONS[platform]}</span>
          <span className="sr-only">{SOCIAL_LABELS[platform]}</span>
          <input className={styles.socialInput} value={fields[platform]} placeholder={SOCIAL_LABELS[platform]}
            aria-invalid={invalid === platform || undefined} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
            maxLength={200} onChange={event => { const value = event.target.value; setFields(current => ({ ...current, [platform]: value }));
              if (invalid === platform) setInvalid(null); if (status !== "saving") setStatus("idle"); }} />
        </label>)}
      </div>
      <Btn type="submit" size="md" disabled={!dirty} loading={status === "saving"}>{c.save}</Btn>
    </form>
  </section>;
}

export default function AccountDetailsScreen({ signup, initialDetails, list }: {
  signup?: AccountSignup;
  /** The page's own server read of the same details, started while it rendered; used once, for the owner it names. */
  initialDetails?: Promise<AccountDetailsResult | null>;
  /** /settings in the web version: the phone's settings list, which a narrow window still shows there. */
  list?: ReactNode;
} = {}) {
  const { locale } = useT();
  const c = accountDetailsCopy(locale);
  const p = accountParityCopy(locale);
  const webView = useWebView();
  const webShown = useWebLayoutShown();
  // On a computer /settings is this very page, so a direct link goes back to Profile.
  const back = useGoBack(webShown ? "/you" : "/settings");
  const photo = useAccountPhoto();
  const ownerId = photo.profile?.ownerId ?? null;
  const owner = useRef(ownerId);
  const version = useRef(0);
  const [, start] = useTransition();
  const [state, setState] = useState<{ account: AccountDetails | null; error: boolean }>({ account: null, error: false });
  const initial = useRef(initialDetails ?? null);
  const load = useCallback(async () => {
    const expectedOwner = owner.current;
    const request = ++version.current;
    setState({ account: null, error: false });
    if (!expectedOwner) return;
    try {
      // The server's answer is taken only when it is for this owner and succeeded; otherwise the Server Action reads.
      const early = initial.current; initial.current = null;
      // A promise a Server Component passes as a prop arrives as React's own thenable, whose then() returns nothing: Promise.resolve adopts it into a real Promise before it is chained.
      const ready = early ? await Promise.resolve(early).catch(() => null) : null;
      const result = ready?.ok && ready.account.ownerId === expectedOwner ? ready : await accountDetails(expectedOwner);
      if (version.current !== request || owner.current !== expectedOwner) return;
      setState(result.ok && result.account.ownerId === expectedOwner
        ? { account: result.account, error: false } : { account: null, error: true });
    } catch { if (version.current === request && owner.current === expectedOwner) setState({ account: null, error: true }); }
  }, []);
  useEffect(() => {
    owner.current = ownerId;
    start(() => { void load(); });
    const requestVersion = version;
    return () => { owner.current = null; requestVersion.current++; };
  }, [ownerId, load]);
  const account = state.account?.ownerId === ownerId ? state.account : null;
  // Wallet address copies the full address, as the profile card does (tester #4 tapped it to copy and got Receive, 19 Dec 2026).
  const words = accountCopy(locale);
  const [toast, showToast] = useToast();
  const [copied, copyAddress] = useCopyAddress(account?.address, () => showToast(p.copyAddressFailed));
  const ready = !!account && photo.status === "ready";
  // Only a recorded answer shows. The inviter's handle is not part of the account's own record, so a
  // referral reads "Joined via Referral link" rather than naming someone it cannot verify here.
  const signupWords = signupSourceCopy[locale] ?? signupSourceCopy.en;
  const source = signup?.status === "ready" ? signup.source : null;
  const joined = source === "direct" ? signupWords.direct : source === "referral" ? signupWords.referral
    : source === "community" ? signupWords.community : source === "invite_link" ? signupWords.inviteLink : null;

  const guest = photo.status === "ready" && !ownerId;
  const status = <>
    {photo.status === "loading" || ownerId && !account && !state.error ? <p role="status" className={styles.notice}>{c.loading}</p> : null}
    {guest ? <section className={styles.card}><p>{c.guest}</p><Link href="/signin">{c.signIn}</Link></section> : null}
    {photo.status === "error" || state.error ? <section className={styles.card}>
      <p role="alert">{c.unavailable}</p><button type="button" onClick={() => start(() => { if (ownerId) void load(); else void photo.reload(); })}>{c.retry}</button>
    </section> : null}
  </>;
  const rows = ready && account ? <section className={styles.rows} aria-label={c.title}>
      {account.handle
        ? <DetailRow icon={<RiAtLine size={20} />} title={c.username} value={<span className={styles.quiet}>@{account.handle}</span>} />
        : account.identityUnavailable ? <DetailRow icon={<RiAtLine size={20} />} title={c.username} value={<span className={styles.quiet}>{c.unavailable}</span>} />
          : <DetailRow icon={<RiAtLine size={20} />} title={c.username} href="/username" value={<span className={styles.action}>{p.claim}</span>} />}
      {account.address ? <DetailRow icon={<RiWallet3Line size={20} />} title={p.walletAddress} onClick={() => void copyAddress()}
        label={copied ? words.walletAddressCopied : words.copyWalletAddress}
        value={<><span className={styles.quiet}>{copied ? words.copied : `${account.address.slice(0, 4)}…${account.address.slice(-4)}`}</span>
          {copied ? <RiCheckLine size={20} className={styles.rowChev} aria-hidden="true" />
            : <RiFileCopyLine size={20} className={styles.rowChev} aria-hidden="true" />}</>} /> : null}
      <DetailRow icon={<RiShieldCheckLine size={20} />} title={p.limits} href="/you/tiers" value={<span className={styles.quiet}>{p.levelZero}</span>} />
      {joined ? <DetailRow icon={<RiUserAddLine size={20} />} title={p.joinedVia} value={<span className={styles.quiet}>{joined}</span>} /> : null}
    </section> : null;
  // The form keeps what is typed, so it is drawn once: in the web layout while that is on screen, else in the phone screen.
  const socials = ready && account ? <SocialLinks key={account.ownerId} ownerId={account.ownerId} saved={account.socials ?? {}} c={c} /> : null;

  // One page (owner, 14 Dec 2026; data-one-page, app/globals.css): the rows and the social links fit above the tab bar.
  const phone = list ?? <div className={styles.screen} data-one-page="">
    <header className={styles.header}>
      <button type="button" onClick={back} aria-label={c.back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1>{c.title}</h1>
    </header>
    {status}
    {rows}
    {webShown ? null : socials}
    {/* The row's label changes silently; this says "copied" aloud. */}
    <span aria-live="polite" className="sr-only">{copied ? words.walletAddressCopied : ""}</span>
    {toast}
  </div>;
  // The web version on a computer: the same rows and social links in the settings page, the phone screen kept out of sight.
  if (!webView) return phone;
  return <><WebSettings current="account" onBack={back}>
    {guest && webShown ? <div className={web.card}><EmptyState art="wallet" title={c.guest} page={false}><Link href="/signin?next=%2Fsettings%2Faccount" className={`${kit.btn} ${kit.btnPrimary}`}>{c.signIn}</Link></EmptyState></div>
      : <div className={styles.web}>{status}{rows}{webShown ? socials : null}</div>}
    {list ? toast : null}
  </WebSettings>{phone}</>;
}
