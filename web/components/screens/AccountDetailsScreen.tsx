"use client";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiArrowRightSLine, RiAtLine, RiShieldCheckLine, RiUserAddLine, RiWallet3Line } from "@remixicon/react";
import { accountDetails, setReceiptPhotoConsent, setTransferPreviewPhotoConsent } from "@/app/account-details-actions";
import type { AccountDetails } from "@/lib/account-details";
import { accountDetailsCopy } from "@/lib/i18n/account-details";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { signupSourceCopy } from "@/lib/i18n/signup-source";
import type { SignupSource } from "@/lib/referral";
import { useT } from "@/components/I18nProvider";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import AccountPhotoEditor from "@/components/AccountPhotoEditor";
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

export default function AccountDetailsScreen({ signup }: { signup?: AccountSignup } = {}) {
  const { locale } = useT();
  const c = accountDetailsCopy(locale);
  const p = accountParityCopy(locale);
  const back = useGoBack("/settings");
  const photo = useAccountPhoto();
  const ownerId = photo.profile?.ownerId ?? null;
  const owner = useRef(ownerId);
  const version = useRef(0);
  const writeInFlight = useRef(false);
  const [pending, start] = useTransition();
  const [state, setState] = useState<{ account: AccountDetails | null; error: boolean }>({ account: null, error: false });
  const [feedback, setFeedback] = useState<"saved" | "saveError" | null>(null);
  const load = useCallback(async () => {
    const expectedOwner = owner.current;
    const request = ++version.current;
    setState({ account: null, error: false }); setFeedback(null);
    if (!expectedOwner) return;
    try {
      const result = await accountDetails(expectedOwner);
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

  function toggle(enabled: boolean, preview = false) {
    const expectedOwner = owner.current;
    if (!expectedOwner || !ready || pending || photo.pending || writeInFlight.current) return;
    writeInFlight.current = true;
    const request = ++version.current;
    setFeedback(null);
    start(async () => {
      try {
        const result = await (preview ? setTransferPreviewPhotoConsent : setReceiptPhotoConsent)(expectedOwner, enabled);
        if (version.current !== request || owner.current !== expectedOwner) return;
        if (!result.ok || result.ownerId !== expectedOwner || result.enabled !== enabled) { setFeedback("saveError"); return; }
        setState(previous => previous.account?.ownerId === expectedOwner
          ? { ...previous, account: { ...previous.account, [preview ? "transferPreviewPhotoConsent" : "receiptPhotoConsent"]: result.enabled } } : previous);
        setFeedback("saved");
      } catch { if (version.current === request && owner.current === expectedOwner) setFeedback("saveError"); }
      finally { writeInFlight.current = false; }
    });
  }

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
    {ownerId ? <AccountPhotoEditor photo={photo} disabled={pending} /> : null}
    {ready && account ? <>
      <section className={styles.card} aria-label={c.title}>
        <dl className={styles.details}>
          <div><dt>{c.email}</dt><dd>{account.email || photo.profile?.email}</dd></div>
          <div><dt>{c.username}</dt><dd>{account.identityUnavailable && !account.handle ? c.unavailable : account.handle ? `@${account.handle}` : c.noUsername}</dd></div>
          <div><dt>{c.wallet}</dt><dd className={styles.address}>{account.address ?? (account.identityUnavailable ? c.unavailable : c.noWallet)}</dd></div>
        </dl>
        {account.identityUnavailable ? <p role="status">{c.identityUnavailable}</p> : null}
        <div className={styles.links}><Link href="/settings">{c.manage}</Link>
          {account.address ? <a href={`https://stellar.expert/explorer/testnet/account/${account.address}`} target="_blank" rel="noopener noreferrer">{c.explorer} ↗</a> : null}</div>
      </section>
      <section className={styles.card} aria-labelledby="receipt-privacy">
        <h2 id="receipt-privacy">{c.privacy}</h2>
        <label className={styles.preference}><input type="checkbox" checked={account.receiptPhotoConsent}
          disabled={pending || photo.pending} onChange={event => toggle(event.target.checked)} /> <span>{c.share}</span></label>
        <p>{c.shareHint}</p>
        <label className={styles.preference}><input type="checkbox" checked={account.transferPreviewPhotoConsent === true}
          disabled={pending || photo.pending} onChange={event => toggle(event.target.checked, true)} /> <span>{c.previewShare}</span></label>
        <p>{c.previewShareHint}</p>
        {pending ? <p role="status">{c.saving}</p> : null}
        {feedback ? <p role={feedback === "saved" ? "status" : "alert"}>{c[feedback]}</p> : null}
        {feedback === "saveError" ? <button type="button" onClick={() => start(() => { void load(); })}>{c.retry}</button> : null}
      </section>
    </> : null}
    <section className={styles.card}><h2>{c.verification}</h2><p>{c.verificationHint}</p><Link href="/you/kyc-tier">{c.verification} ›</Link></section>
  </div>;
}
