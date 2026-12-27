"use client";

// You as a profile (owner decision 14 Dec 2026, boards Y1v2 and Y3; not in source v4.2): what the blue card adds on You
// (social links, follow counts, Edit profile / Public view / Share), the "Your giving" card with its privacy switch,
// and the giving figures an organizer page shows when its owner turned that switch on.
import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RiEyeLine, RiFacebookCircleLine, RiGlobalLine, RiInstagramLine, RiLockLine, RiPencilLine, RiShareForwardLine, RiTiktokLine, RiTwitterXLine } from "@remixicon/react";
import { Btn } from "@/components/ui/kit";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { FollowListSheet } from "@/components/FollowListSheet";
import { BottomSheet } from "@/components/screens/AccountKit";
import { setShowGiving } from "@/app/account-details-actions";
import { SOCIAL_LABELS, SOCIAL_PLATFORMS, socialUrl, type OrganizerSocials, type SocialPlatform } from "@/lib/organizer-socials";
import type { Locale } from "@/lib/i18n/config";
import type { FollowListKind } from "@/lib/organizer-follows";
import { formatUsdcList, formatXlmList } from "@/lib/usdc-money";
import { youCopy, type YouPhrase } from "@/lib/i18n/you-profile";
import type { GivingSummary } from "@/lib/you-profile";
import styles from "./YouProfile.module.css";

type Copy = (phrase: YouPhrase, vars?: Record<string, string | number>) => string;
export const youCopyFor = (locale: string): Copy => (phrase, vars) => youCopy(locale, phrase, vars);

const SOCIAL_ICONS: Record<SocialPlatform, ReactNode> = {
  instagram: <RiInstagramLine size={18} aria-hidden="true" />, tiktok: <RiTiktokLine size={18} aria-hidden="true" />,
  facebook: <RiFacebookCircleLine size={18} aria-hidden="true" />, x: <RiTwitterXLine size={18} aria-hidden="true" />,
};

/** A guest's You (22 Dec 2026): what this page holds once signed in. On a phone it fills the room under the blue card,
 *  which keeps the Sign in button; on a computer it is the whole page, so it carries the button itself (`action`). */
export function GuestGiving({ c, action }: { c: Copy; action: ReactNode }) {
  return <section className={styles.guest} data-guest-giving="">
    <span className={styles.guestArt} aria-hidden="true"><Image src="/illustrations/empty-donations.png" alt="" width={240} height={240} /></span>
    <h2>{c("Your giving shows up here")}</h2>
    <p>{c("Sign in to see the causes you support and the ones you save.")}</p>
    {action}
  </section>;
}

const count = (value: number | null) => value === null ? "—" : value.toLocaleString("en-US");

/** The social links line, under the wallet line beside the photo (compact card, owner request 14 Dec 2026). While the
 *  profile loads (`socials` null) it keeps its line, so nothing moves when it lands. */
export function YouSocials({ socials, c }: { socials: OrganizerSocials | null; c: Copy }) {
  const shown = SOCIAL_PLATFORMS.filter(platform => socials?.[platform]);
  return <span className={styles.socialLine}>
    {shown.length ? <ul className={styles.socials} aria-label={c("Social links")} data-testid="you-socials">
      {shown.map(platform => { const name = socials![platform]!; return <li key={platform}>
        <a href={socialUrl(platform, name)} target="_blank" rel="noopener noreferrer"
          aria-label={`${SOCIAL_LABELS[platform]} ${platform === "facebook" ? name : `@${name}`}`}>{SOCIAL_ICONS[platform]}</a></li>; })}
    </ul> : socials ? <Link className={styles.socialAdd} href="/settings/account#social-links">{c("Add social links")}</Link> : null}
  </span>;
}

type CountKind = FollowListKind | "supported";
type Counts = { followers: number | null; following: number | null; supported: number | null; c: Copy };

/** The blue card's three counts, on You and on a public profile alike (owner request 14 Dec 2026). Every count keeps
 *  its cell while it loads ("—"), so nothing moves when the reads land; a real change rolls (number-flow). `onOpen`: only
 *  on the account's own Profile, where each number opens what it counts (owner, 24 Dec 2026); anywhere else, plain numbers. */
export function ProfileCounts({ followers, following, supported, c, onOpen }: Counts & { onOpen?: (kind: CountKind) => void }) {
  const cells: Array<[CountKind, string, number | null]> = [["followers", c("Followers"), followers], ["following", c("Following"), following], ["supported", c("Causes supported"), supported]];
  if (!onOpen) return <dl className={styles.counts} data-testid="you-counts">
    {cells.map(([kind, label, value]) => <div key={kind}><dt>{label}</dt><dd><MoneyFlow value={count(value)} /></dd></div>)}
  </dl>;
  return <div className={styles.counts} data-testid="you-counts">
    {cells.map(([kind, label, value]) => <button key={kind} type="button" disabled={value === null} aria-label={value === null ? label : `${label}, ${count(value)}`}
      aria-haspopup={kind === "supported" ? undefined : "dialog"} onClick={() => onOpen(kind)}><small>{label}</small><strong><MoneyFlow value={count(value)} /></strong></button>)}
  </div>;
}

/** Inside You's blue card, under the photo row: the three counts and the three actions. Followers and Following open
 *  their list for the account shown here (`ownerId`), and `onTotal` brings back the count it read; `onSupported` opens
 *  the Supported tab below, which already lists those causes. */
export function YouProfileExtras({ ownerId, handle, followers, following, supported, locale, c, onTotal, onSupported, onShare }: Counts & { ownerId: string | null; handle: string | null; locale: Locale;
  onTotal: (kind: FollowListKind, total: number) => void; onSupported: () => void; onShare: () => void }) {
  const router = useRouter();
  const [list, setList] = useState<FollowListKind | null>(null);
  return <>
    <ProfileCounts followers={followers} following={following} supported={supported} c={c} onOpen={kind => kind === "supported" ? onSupported() : setList(kind)} />
    <FollowListSheet kind={list} expected={(list === "following" ? following : followers) ?? 0} ownerId={ownerId} onTotal={onTotal} onClose={() => setList(null)} locale={locale} c={c} />
    <div className={styles.actions}>
      <button type="button" className={styles.edit} onClick={() => router.push("/settings/account")}><RiPencilLine size={18} aria-hidden="true" />{c("Edit profile")}</button>
      <button type="button" className={styles.glass} disabled={!handle} onClick={() => handle && router.push(`/organizer/${handle}?as=public`)}
        title={handle ? undefined : c("Set a username to get a public profile.")}><RiEyeLine size={18} aria-hidden="true" />{c("Public view")}</button>
      <button type="button" className={styles.share} disabled={!handle} aria-label={c("Share profile")} onClick={onShare}><RiShareForwardLine size={20} aria-hidden="true" /></button>
    </div>
  </>;
}

/** Share the public profile: the phone's share sheet, else the link to the clipboard. */
export async function shareProfile(handle: string, c: Copy, toast: (text: string) => void) {
  const url = new URL(`/organizer/${handle}`, window.location.origin).href;
  try {
    if (navigator.share) { await navigator.share({ title: `@${handle} · Salapi`, url }); return; }
    await navigator.clipboard.writeText(url);
    toast(c("Profile link copied"));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    toast(c("Could not share. Try again."));
  }
}

export const monthOf = (at: string, locale: string) =>
  new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale, { month: "short", year: "numeric" }).format(new Date(at));

/** The giving figures: all time (rolling on a real change), its causes line, this month and tips. */
export function GivingStats({ summary, locale, c }: { summary: GivingSummary; locale: string; c: Copy }) {
  const xlm = BigInt(summary.xlmStroops);
  return <div className={styles.stats}>
    <div className={styles.lead}>
      <span>{c("Given all time")}</span>
      <strong data-testid="giving-total"><MoneyFlow value={formatUsdcList(summary.usdcUnits)} /></strong>
      {/* Always one line, so an account with no gifts yet is as tall as one with some. */}
      <small>{summary.since ? c(summary.causes === 1 ? "Across 1 cause · since {month}" : "Across {count} causes · since {month}",
        { count: summary.causes, month: monthOf(summary.since, locale) }) : c("No gifts yet")}</small>
    </div>
    <div className={styles.pair}>
      <div><strong><MoneyFlow value={formatUsdcList(summary.monthUsdcUnits)} /></strong><span>{c("This month")}</span></div>
      <div><strong><MoneyFlow value={formatUsdcList(summary.tipsUsdcUnits)} /></strong><span>{c("Tips given")}</span></div>
    </div>
    {/* The card's full width (it is the longest line in tl, id and vi), on a line kept for it either way. */}
    {xlm > 0n ? <small className={styles.xlm}>{c("Plus {amount} from earlier causes", { amount: formatXlmList(xlm) })}</small> : null}
  </div>;
}

/** "Your giving" on You. `summary` null with `failed` false is still loading: the card keeps its height. The switch sits
 *  in the header beside who sees the totals (compact card, owner request 14 Dec 2026); it asks first (board Y3) before
 *  the totals go public, and turning it off needs no question. */
export function YourGiving({ ownerId, summary, failed, showGiving, onShowGiving, locale, c, toast }: {
  ownerId: string | null; summary: GivingSummary | null; failed: boolean; showGiving: boolean;
  onShowGiving: (on: boolean) => void; locale: string; c: Copy; toast: (text: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const switchRef = useRef<HTMLButtonElement>(null);
  const save = async (on: boolean) => {
    if (!ownerId || saving) return;
    setSaving(true);
    const result = await setShowGiving(ownerId, on).catch(() => ({ ok: false as const }));
    setSaving(false);
    setAsking(false);
    if (!result.ok) return toast(c("Could not save. Try again."));
    onShowGiving(result.showGiving);
    if (result.showGiving) sparkAt(switchRef.current);
    toast(c(result.showGiving ? "Your giving is on your profile" : "Your giving is hidden from your profile"));
  };
  return <section className={styles.giving} aria-labelledby="you-giving-title" data-testid="you-giving">
    <header>
      <h2 id="you-giving-title">{c("Your giving")}</h2>
      <span className={styles.privacy}>{showGiving ? <RiGlobalLine size={14} aria-hidden="true" /> : <RiLockLine size={14} aria-hidden="true" />}
        <span>{c(showGiving ? "On your profile" : "Only you")}</span>
        <button ref={switchRef} type="button" className={styles.switch} role="switch" aria-checked={showGiving} aria-label={c("Show on my profile")}
          aria-busy={saving || undefined} disabled={!ownerId || saving} onClick={() => showGiving ? void save(false) : setAsking(true)} data-testid="you-giving-switch" />
      </span>
    </header>
    {failed ? <p className={styles.note} role="status">{c("Your giving can't be loaded right now.")}</p>
      : summary ? <GivingStats summary={summary} locale={locale} c={c} />
        // Line for line what GivingStats draws, so nothing moves when the figures land.
        : <div className={styles.stats} aria-busy="true"><div className={styles.lead}><span className="sl-skel" /><strong className="sl-skel" /><small className="sl-skel" /></div>
          <div className={styles.pair}><div><strong className="sl-skel" /><span className="sl-skel" /></div><div><strong className="sl-skel" /><span className="sl-skel" /></div></div></div>}
    <BottomSheet open={asking} onClose={() => !saving && setAsking(false)} title={c("Show your giving on your profile?")} closeLabel={c("Not now")}>
      <div className={styles.consent}>
        <p>{c("Anyone who opens your profile will see these totals. You can turn this off any time.")}</p>
        <ul>
          <li><span className={styles.shown}><RiEyeLine size={20} aria-hidden="true" /></span><span><strong>{c("Shown")}</strong>{c("Total given, this month, tips and how many causes")}</span></li>
          <li><span><RiLockLine size={20} aria-hidden="true" /></span><span><strong>{c("Never shown")}</strong>{c("Each donation, sends, balance and wallet")}</span></li>
          <li><span className={styles.ledger}><RiGlobalLine size={20} aria-hidden="true" /></span><span><strong>{c("Stellar Testnet")}</strong>{c("Every transaction is public on the ledger, even when this is off")}</span></li>
        </ul>
        <Btn kind="primary" loading={saving} onClick={() => void save(true)}>{c("Show on my profile")}</Btn>
        <Btn kind="secondary" disabled={saving} onClick={() => setAsking(false)}>{c("Not now")}</Btn>
      </div>
    </BottomSheet>
  </section>;
}

/** On an organizer page: the giving its owner made public. */
export function PublicGiving({ summary, handle, locale }: { summary: GivingSummary; handle: string; locale: string }) {
  const c = youCopyFor(locale);
  return <section className={`${styles.giving} ${styles.publicGiving}`} aria-labelledby="public-giving-title" data-testid="public-giving">
    <h2 id="public-giving-title" className="sr-only">{c("Giving")}</h2>
    <GivingStats summary={summary} locale={locale} c={c} />
    <p className={styles.note}>{c("@{handle} chose to show these totals.", { handle })}</p>
  </section>;
}
