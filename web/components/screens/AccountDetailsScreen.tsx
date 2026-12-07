"use client";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine, RiAtLine, RiShieldCheckLine, RiUserAddLine, RiWallet3Line } from "@remixicon/react";
import { accountDetails } from "@/app/account-details-actions";
import type { AccountDetails, AccountDetailsResult } from "@/lib/account-details";
import { accountDetailsCopy } from "@/lib/i18n/account-details";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { signupSourceCopy } from "@/lib/i18n/signup-source";
import type { SignupSource } from "@/lib/referral";
import { useT } from "@/components/I18nProvider";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./AccountDetailsScreen.module.css";

/** What the sign-up recorded, if anything (You57 Account60: "Invited by" / "Joined via"). */
export type AccountSignup = { status: "ready"; source: SignupSource | null } | { status: "guest" | "preview" | "unavailable" };

/** A settings row as Account60 draws it (NavRow): icon, title, a quiet value, a chevron when it opens. */
function DetailRow({ icon, title, value, href }: { icon: ReactNode; title: string; value: ReactNode; href?: string }) {
  const body = <><span className={styles.rowIcon} aria-hidden="true">{icon}</span><span className={styles.rowTitle}>{title}</span>{value}
    {href ? <RiArrowRightSLine size={20} className={styles.rowChev} aria-hidden="true" /> : null}</>;
  return href ? <Link href={href} className={styles.navRow}>{body}</Link> : <div className={styles.navRow}>{body}</div>;
}

export default function AccountDetailsScreen({ signup, initialDetails }: {
  signup?: AccountSignup;
  /** The page's own server read of the same details, started while it rendered; used once, for the owner it names. */
  initialDetails?: Promise<AccountDetailsResult | null>;
} = {}) {
  const { locale } = useT();
  const c = accountDetailsCopy(locale);
  const p = accountParityCopy(locale);
  const back = useGoBack("/settings");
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
  const ready = !!account && photo.status === "ready";
  // Only a recorded answer shows. The inviter's handle is not part of the account's own record, so a
  // referral reads "Joined via Referral link" rather than naming someone it cannot verify here.
  const signupWords = signupSourceCopy[locale] ?? signupSourceCopy.en;
  const source = signup?.status === "ready" ? signup.source : null;
  const joined = source === "direct" ? signupWords.direct : source === "referral" ? signupWords.referral
    : source === "community" ? signupWords.community : source === "invite_link" ? signupWords.inviteLink : null;

  return <div className={styles.screen}>
    <header className={styles.header}>
      <button type="button" onClick={back} aria-label={c.back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1>{c.title}</h1>
    </header>
    {photo.status === "loading" || ownerId && !account && !state.error ? <p role="status" className={styles.notice}>{c.loading}</p> : null}
    {photo.status === "ready" && !ownerId ? <section className={styles.card}><p>{c.guest}</p><Link href="/signin">{c.signIn}</Link></section> : null}
    {photo.status === "error" || state.error ? <section className={styles.card}>
      <p role="alert">{c.unavailable}</p><button type="button" onClick={() => start(() => { if (ownerId) void load(); else void photo.reload(); })}>{c.retry}</button>
    </section> : null}
    {ready && account ? <section className={styles.rows} aria-label={c.title}>
      {account.handle
        ? <DetailRow icon={<RiAtLine size={20} />} title={c.username} value={<span className={styles.quiet}>@{account.handle}</span>} />
        : account.identityUnavailable ? <DetailRow icon={<RiAtLine size={20} />} title={c.username} value={<span className={styles.quiet}>{c.unavailable}</span>} />
          : <DetailRow icon={<RiAtLine size={20} />} title={c.username} href="/username" value={<span className={styles.action}>{p.claim}</span>} />}
      {account.address ? <DetailRow icon={<RiWallet3Line size={20} />} title={p.walletAddress} href="/receive"
        value={<span className={styles.quiet}>{`${account.address.slice(0, 4)}…${account.address.slice(-4)}`}</span>} /> : null}
      <DetailRow icon={<RiShieldCheckLine size={20} />} title={p.limits} href="/you/tiers" value={<span className={styles.quiet}>{p.levelZero}</span>} />
      {joined ? <DetailRow icon={<RiUserAddLine size={20} />} title={p.joinedVia} value={<span className={styles.quiet}>{joined}</span>} /> : null}
    </section> : null}
  </div>;
}
