"use client";

// Security, after the prototype's Security59 (src/screens/You57.tsx): one card of switches.
// Hide balance is a real display preference for Home. Face ID and Passcode are not an app lock
// here (plan-v42 "Security preferences"), so they say "Not available" instead of offering a switch.
// A guest has no account to protect, so the screen asks them to sign in first.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RiEyeOffLine, RiFingerprintLine, RiKey2Line, RiLockPasswordLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import WebSettings, { webSettingsStyles as web } from "@/components/web/WebSettings";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { isLocalPreview } from "@/lib/local-preview";
import { supabaseConfigured } from "@/lib/supabase/env";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useHideBalance } from "@/lib/ui/hide-balance";
import { passkeyAppCopy } from "@/lib/i18n/passkey-app";
import { passkeyPageHref } from "@/lib/passkey-approval";
import { passkeyWalletsConfigured } from "@/lib/passkey-wallet";
import { EmptyState, NavRow, ScreenHeader, accountKitStyles as kit } from "./AccountKit";
import styles from "./SecurityScreen.module.css";

export default function SecurityScreen() {
  const { locale } = useT();
  const p = accountParityCopy(locale), k = passkeyAppCopy(locale);
  const router = useRouter();
  const back = useGoBack("/you");
  const photo = useAccountPhoto();
  // The same choice as the eye on Home's balance card (lib/ui/hide-balance.ts).
  const [hideBalance, setHideBalance] = useHideBalance();
  // Passkey wallet (allowlist only, lib/server/passkeyWallet.ts): the row shows only for an account allowed to move, and
  // only while its page on wallet.salapi.app answers. A move already begun or done says so instead of leaving nowhere.
  const [passkey, setPasskey] = useState<{ row: "rowMove" | "rowFinish" | "rowDone"; reachable: boolean } | null>(null);
  useEffect(() => {
    if (isLocalPreview || !passkeyWalletsConfigured()) return;
    let live = true;
    fetch("/api/passkey-wallet?step=status&reach=1", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8_000) })
      .then(response => response.ok ? response.json() as Promise<{ ok?: boolean; allowed?: boolean; custody?: string; stage?: string; reachable?: boolean }> : null)
      .then(body => {
        if (!live || !body?.ok) return;
        const row = body.custody === "turnkey" ? "rowDone" : body.stage === "linked" || body.stage === "signer_added" ? "rowFinish" : "rowMove";
        const reachable = body.reachable === true;
        if (row !== "rowMove" || (body.allowed && reachable)) setPasskey({ row, reachable });
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  // Sign-in is checked with the account read every account screen uses; an unconfigured build is a guest.
  const signedIn = isLocalPreview || Boolean(photo.profile?.ownerId);
  const guest = !isLocalPreview && (!supabaseConfigured() || (photo.status === "ready" && !photo.profile));
  const unavailable = <span className={styles.unavailable}>{p.notAvailable}</span>;
  const webView = useWebView();
  const signIn = <button type="button" className={`${kit.btn} ${kit.btnPrimary}`} onClick={() => router.push("/signin?next=%2Fyou%2Fsecurity")}>{p.signIn}</button>;
  const checking = <p className={styles.note} role="status">{photo.status === "error" ? accountCopy(locale).profileUnavailable : p.checking}</p>;
  const rows = <section className={kit.rows} aria-label={p.security}>
    <NavRow icon={<RiFingerprintLine size={20} />} title={p.faceId} sub={p.faceIdSub} value={unavailable} />
    <NavRow icon={<RiLockPasswordLine size={20} />} title={p.passcode} sub={p.passcodeSub} value={unavailable} />
    <NavRow icon={<RiEyeOffLine size={20} />} title={p.hideBalance} sub={p.hideBalanceSub}
      value={<button type="button" role="switch" aria-checked={hideBalance} aria-label={p.hideBalance} className={styles.switch} onClick={() => setHideBalance(!hideBalance)} />} />
    {passkey ? <NavRow icon={<RiKey2Line size={20} />} title={k("rowTitle")} sub={k(passkey.reachable ? passkey.row : "rowAway")}
      onClick={passkey.reachable ? () => { window.location.href = passkeyPageHref("/"); } : undefined} /> : null}
  </section>;

  const phone = <div className={kit.screen} data-one-page="">
    <ScreenHeader title={p.security} onBack={back} backLabel={accountCopy(locale).back} />
    {guest ? <EmptyState art="wallet" title={p.signInSecurity}>
      {signIn}
    </EmptyState> : !signedIn ? checking : <>
      {rows}
      <p className={styles.note}>{p.securityNote}</p>
    </>}
  </div>;
  // The web version on a computer: the same switches in the settings page's card, the phone screen kept out of sight.
  if (!webView) return phone;
  return <><WebSettings current="security" onBack={back}>
    {guest ? <div className={web.card}><EmptyState art="wallet" title={p.signInSecurity} page={false}>{signIn}</EmptyState></div>
      : !signedIn ? checking : <>
        {rows}
        <p className={web.note}>{p.securityNote}</p>
      </>}
  </WebSettings>{phone}</>;
}
