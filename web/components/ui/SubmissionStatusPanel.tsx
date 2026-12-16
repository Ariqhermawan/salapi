"use client";

import Link from "next/link";
import type { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import styles from "./SubmissionStatusPanel.module.css";

type Guard = ReturnType<typeof useUnresolvedSubmission>;

/** `findTransaction`: where a submission that returned no hash may be found (the wallet's own Activity); with it, a
 *  labelled one gets "Check Activity", which clears the safeguard only once Testnet confirms what it found. */
export default function SubmissionStatusPanel({ guard, onRefresh, confirmedHash, findTransaction }: { guard: Guard; onRefresh?: () => void | Promise<void>; confirmedHash?: string;
  findTransaction?: Parameters<Guard["reconcile"]>[0] }) {
  if (guard.state.kind === "clear" && !guard.notice) return null;
  const hash = guard.state.kind === "locked" ? guard.state.record.hash : guard.found;
  const reconcilable = !!findTransaction && guard.state.kind === "locked" && !hash && !!guard.state.record.startedAt && !!guard.state.record.action;
  // A retained retry safeguard can outlive a confirmed transaction while the
  // feature saves its receipt record. Confirmation must belong to this hash.
  const confirmed = !!hash && (confirmedHash === hash || (guard.state.kind === "clear" && guard.found === hash));
  return <aside className={styles.panel} role="status" aria-live="polite">
    <strong>{confirmed ? "Testnet submission confirmed" : guard.state.kind === "unavailable" ? "Retry safeguard unavailable" : guard.state.kind === "clear" ? "Submission status checked" : "Submission not yet resolved"}</strong>
    <p>{confirmed ? "The Testnet transaction succeeded. Its receipt record is still pending. This safeguard prevents another submission while the existing receipt is verified and saved." : guard.state.kind === "unavailable" ? "Browser session storage is unavailable or unreadable. Live submissions are disabled to prevent an unsafe retry." : guard.state.kind === "locked" ? hash ? "A Testnet hash was returned, but success has not been established. Check its status without sending another transaction." : reconcilable ? "No transaction hash was returned. Do not retry. Check Activity looks for this wallet's own confirmed transaction since it started; nothing is sent again." : "No transaction hash was returned. Do not retry. Inspect your Testnet wallet and contract state; refreshing this page does not unlock another submission." : "This panel reports status only. It is not a payment receipt."}</p>
    {hash && <a className={styles.hash} href={`https://stellar.expert/explorer/testnet/tx/${hash}`} target="_blank" rel="noopener noreferrer">{confirmed ? "Confirmed" : "Reported"} Testnet hash: {hash}</a>}
    {!confirmed && guard.notice && <p>{guard.notice}</p>}
    <div className={styles.actions}>{reconcilable && <button type="button" disabled={guard.checking} onClick={async () => { if (await guard.reconcile(findTransaction)) await onRefresh?.(); }}>{guard.checking ? "Checking Activity..." : "Check Activity"}</button>}{hash && guard.state.kind === "locked" && <button type="button" disabled={guard.checking} onClick={async () => { if (await guard.check()) await onRefresh?.(); }}>{guard.checking ? "Checking status..." : "Check submitted status"}</button>}{guard.state.kind === "clear" && <button type="button" onClick={guard.dismiss}>Done</button>}<Link href="/activity">Open Activity</Link>{onRefresh && guard.state.kind !== "clear" && <button type="button" disabled={guard.checking} onClick={() => void onRefresh()}>Refresh feature state</button>}</div>
    {guard.state.kind === "locked" && <small>{confirmed ? "Receipt-record recovery never resends funds." : "This safeguard lasts only in this browser session. It does not prove whether funds moved."}</small>}
  </aside>;
}
