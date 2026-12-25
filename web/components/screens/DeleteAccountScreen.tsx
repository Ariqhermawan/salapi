"use client";

// Delete account: what goes and what stays, then one confirm sheet. The same page serves You's "Delete account" row
// and the web link Google Play asks for, so a guest sees how to sign in or email instead.

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { Btn } from "@/components/ui/kit";
import { Guarded } from "@/components/wallet/WalletKit";
import WebSettings, { webSettingsStyles as web } from "@/components/web/WebSettings";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { DELETE_ACCOUNT_EMAIL, deleteAccountCopy } from "@/lib/i18n/account-delete";
import type { AccountDeletionCode } from "@/lib/server/accountDeletion";
import { deleteMyAccount } from "@/app/account-delete-actions";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { clearPrivateCache } from "@/lib/ui/private-cache";
import { useGoBack } from "@/lib/ui/useGoBack";
import { BottomSheet, ScreenHeader, accountKitStyles as styles } from "./AccountKit";

const YOU_NOTICE = "salapi.you-notice";

export default function DeleteAccountScreen({ signedIn }: { signedIn: boolean }) {
  const { locale } = useT();
  const router = useRouter();
  const back = useGoBack("/you");
  const webView = useWebView();
  const d = deleteAccountCopy(locale);
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AccountDeletionCode | null>(null);
  const inFlight = useRef(false);
  const email = <p><a href={`mailto:${DELETE_ACCOUNT_EMAIL}`} style={{ color: "var(--sl-primary)", fontWeight: 500 }}>{DELETE_ACCOUNT_EMAIL}</a></p>;

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    let result: Awaited<ReturnType<typeof deleteMyAccount>>;
    try { result = await deleteMyAccount(); } catch { result = { ok: false, code: "unavailable" }; }
    if (!result.ok) {
      setError(result.code);
      setPending(false);
      inFlight.current = false;
      return;
    }
    // The server already dropped the session cookies; this drops what the tab kept for the account.
    await createSupabaseBrowser().auth.signOut({ scope: "local" }).catch(() => undefined);
    try { clearPrivateCache(); } catch { /* The reload below drops memory. */ }
    try { window.sessionStorage?.clear(); window.sessionStorage?.setItem(YOU_NOTICE, d.done); } catch { /* Toast only. */ }
    // A full load, not a client navigation: no router state of the deleted account survives.
    window.location.assign(new URL("/you", window.location.origin).href);
  }

  const content = <>
    <article className={`${styles.card} ${styles.prose} ${web.prose}`}>
      <p className={styles.notice} style={{ marginTop: 0 }}>{d.intro}</p>
      <h2>{d.deletedHeading}</h2>
      {d.deleted.map(line => <p key={line.slice(0, 32)}>{line}</p>)}
      <h2>{d.keptHeading}</h2>
      {d.kept.map(line => <p key={line.slice(0, 32)}>{line}</p>)}
      <h2>{d.organizerHeading}</h2>
      <p>{d.organizer}</p>
      {email}
      {signedIn ? null : <><h2>{d.signIn}</h2><p>{d.guest}</p>{email}</>}
    </article>
    <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
      {signedIn
        ? <Btn kind="danger" className={web.action} onClick={() => { setError(null); setAsking(true); }}>{d.action}</Btn>
        : <Btn className={web.action} onClick={() => router.push(`/signin?next=${encodeURIComponent("/delete-account")}`)}>{d.signIn}</Btn>}
      {error && !asking ? <p role="alert" className={styles.notice}>{d.errors[error]}</p> : null}
    </div>
  </>;
  const phone = <div className={styles.screen} data-delete-account>
    <ScreenHeader title={d.title} onBack={back} backLabel={accountCopy(locale).back} />
    {content}
    <BottomSheet open={asking} onClose={() => { if (!inFlight.current) setAsking(false); }} title={d.confirmTitle} closeLabel={d.cancel}>
      <div style={{ display: "grid", gap: 8 }}>
        <p className={styles.notice} style={{ marginTop: 0 }}>{d.confirmBody}</p>
        {/* It can lie where the button that asks was: a double tap deletes nothing. */}
        <Guarded on={asking}><Btn kind="danger" onClick={confirm} disabled={pending} loading={pending}>{pending ? d.deleting : d.confirm}</Btn></Guarded>
        <Btn kind="secondary" disabled={pending} onClick={() => setAsking(false)}>{d.cancel}</Btn>
        {error ? <p role="alert" className={styles.notice}>{d.errors[error]}</p> : null}
      </div>
    </BottomSheet>
  </div>;
  // The web version on a computer: the same words in the settings page, the phone screen kept out of sight.
  if (!webView) return phone;
  return <><WebSettings current="delete" onBack={back}>{content}</WebSettings>{phone}</>;
}
