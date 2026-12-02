"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RiAlertFill } from "@remixicon/react";
import { initializeWallet } from "@/app/wallet-setup-actions";
import { useT } from "@/components/I18nProvider";
import { authRedirectPath } from "@/lib/authRedirect";
import { safeAppFallback } from "@/lib/ui/app-navigation";
import { walletSetupCopy } from "@/lib/i18n/wallet-setup";
import { entryCopy } from "@/lib/i18n/home-entry";
import { showToast } from "@/lib/entry-toast";
import { isLocalPreview } from "@/lib/local-preview";
import styles from "./EntryFlow.module.css";

/** Figma v4.0 · 07 Wallet setup (source `Arrive.tsx`, `WalletSetup07`): where a sign-in lands when its wallet
 *  could not be confirmed. "Retry wallet setup" finishes the sign-in, says "Wallet ready" and goes on to the screen
 *  that was asked for, with no extra step; "Sign in again" starts over. Success only after the server confirms
 *  the account's own wallet. */
export default function WalletSetupScreen({ nextPath }: { nextPath: string }) {
  const { locale } = useT();
  const router = useRouter();
  const copy = (key: Parameters<typeof walletSetupCopy>[1]) => walletSetupCopy(locale, key);
  const e = (phrase: Parameters<typeof entryCopy>[1]) => entryCopy(locale, phrase);
  const destination = safeAppFallback(authRedirectPath(nextPath));
  const next = decodeURIComponent(destination.split(/[?#]/)[0]).replace(/\/+$/, "") === "/wallet/setup" ? "/app" : destination;
  const inFlight = useRef(false);
  const [status, setStatus] = useState<"idle" | "waiting" | "failed" | "ready">("idle");

  async function retry() {
    if (inFlight.current || isLocalPreview) return;
    inFlight.current = true;
    setStatus("waiting");
    try {
      const result = await initializeWallet();
      if (!result.ok) { setStatus("failed"); return; }
      setStatus("ready");
      showToast(e("Wallet ready"));
      router.replace(next);
    } catch {
      setStatus("failed");
    } finally {
      inFlight.current = false;
    }
  }

  const waiting = status === "waiting" || status === "ready";
  return <section className={styles.screen} aria-labelledby="wallet-setup-title" aria-busy={waiting}>
    <h1 id="wallet-setup-title" className={styles.title}>{e("Finish wallet setup")}</h1>
    <p className={styles.lead} style={{ marginTop: 8 }}>{e("Your account needs a confirmed Stellar wallet before you can transact.")}</p>
    <div className={styles.banner} style={{ marginTop: 16 }} role={status === "failed" ? "alert" : "status"} data-testid="wallet-setup-banner">
      <RiAlertFill size={20} aria-hidden="true" />
      <div>
        <p className={styles.bannerTitle}>{e("Wallet setup is not confirmed yet")}</p>
        <p className={styles.bannerLine}>{e("Check your connection and retry, or sign in again. Your saved wallet will not be replaced.")}</p>
      </div>
    </div>
    <div style={{ display: "grid", gap: 16, marginTop: 12 }}>
      <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`} onClick={retry}
        disabled={isLocalPreview || waiting} aria-busy={waiting || undefined}>
        {waiting ? <span className={styles.spinner} aria-hidden="true" /> : null}{copy("retry")}
      </button>
      <Link className={styles.link} style={{ justifySelf: "center", color: "#5c5c5c", fontSize: 16, lineHeight: "24px" }}
        href={`/signin?next=${encodeURIComponent(next)}`} aria-disabled={waiting || undefined} tabIndex={waiting ? -1 : undefined}>{copy("signin")}</Link>
    </div>
    <p className="sr-only" role="status" aria-live="polite">{waiting ? e("Checking your wallet…") : isLocalPreview ? copy("preview") : ""}</p>
    {isLocalPreview ? <p className={styles.status} style={{ marginTop: 12 }}>{copy("preview")}</p> : null}
    <div className={styles.shortDoodle} style={{ minHeight: 200 }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <div><img src="/prototype-causes/doodle-people.png" alt="" /></div>
    </div>
  </section>;
}
