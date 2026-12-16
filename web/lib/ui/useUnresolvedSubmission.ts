"use client";

import { useEffect, useRef, useState } from "react";
import { checkSubmittedTransaction } from "@/app/actions";
import { isLocalPreview } from "@/lib/local-preview";
import { beginSubmission, readSubmissionState, resolveSubmission, SUBMISSION_EVENT, type SubmissionRecord, type SubmissionResult, type SubmissionState } from "./unresolved-submission";
import { invalidateMoneyReads } from "./private-cache";
import { keepActivityAfterWrite } from "./private-read";

export function useUnresolvedSubmission(context: string, options?: { keepSuccessLocked?: boolean }) {
  const [state, setState] = useState<SubmissionState>({ kind: "clear" });
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  // The hash a reconcile proved for a submission that had returned none (shown with its confirmation).
  const [found, setFound] = useState<string | null>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    if (isLocalPreview) return;
    const sync = () => setState(readSubmissionState(context));
    const timer = setTimeout(sync, 0);
    window.addEventListener(SUBMISSION_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { clearTimeout(timer); window.removeEventListener(SUBMISSION_EVENT, sync); window.removeEventListener("storage", sync); };
  }, [context]);

  /** `label` names what is sent ("contribute"), so a lost answer can be reconciled from the wallet's own history. */
  async function run<T extends SubmissionResult>(action: () => Promise<T>, label?: string): Promise<T | null> {
    if (isLocalPreview || inFlight.current) return null;
    setFound(null);
    const record = beginSubmission(context, label);
    const current = readSubmissionState(context);
    setState(!record && current.kind === "clear" ? { kind: "unavailable" } : current);
    if (!record) return null;
    inFlight.current = true;
    setNotice("");
    let confirmed: string | undefined;
    try {
      const result = await action();
      if (result.ok && !result.pending) confirmed = result.hash;
      // Some features have a second, independently verified recovery step.
      // Preserve the hash until that step finishes, not merely until RPC SUCCESS.
      setState(resolveSubmission(context, record, options?.keepSuccessLocked && result.ok
        ? { ...result, ok: false, pending: true } : result));
      return result;
    } catch {
      // The pre-submission unknown marker survives transport loss and remount.
      setState(readSubmissionState(context));
      setNotice("The connection ended without a definitive result. Do not submit this operation again.");
      return null;
    } finally {
      inFlight.current = false;
      // Whatever the outcome, a submitted write may have moved money: kept balances and movements read again.
      invalidateMoneyReads();
      // A confirmed write: Activity is read again in the background and kept once it lists it.
      if (confirmed) void keepActivityAfterWrite(confirmed);
    }
  }

  async function check(): Promise<boolean> {
    if (isLocalPreview || inFlight.current) return false;
    const current = readSubmissionState(context);
    if (current.kind !== "locked" || !current.record.hash) return false;
    inFlight.current = true;
    setChecking(true);
    try {
      const result = await checkSubmittedTransaction(current.record.hash);
      const retained = !!options?.keepSuccessLocked && result.ok;
      const next = resolveSubmission(context, current.record, retained ? { ...result, ok: false, pending: true } : result);
      setState(next);
      if (result.pending) { setNotice("Testnet has not returned a definitive result. Retry remains locked."); return false; }
      setNotice(result.ok ? retained
        ? "Testnet confirms success. The recovery safeguard remains locked until the feature verifies and saves its receipt. Do not send again."
        : "Testnet confirms this submission succeeded. Refresh the feature state to view its current result."
        : "Testnet reports a definitive failure. Refresh the feature state before another attempt.");
      if (!retained && next.kind !== "clear") setNotice("The status was checked, but the browser retry safeguard could not be cleared. Do not resubmit.");
      return true;
    } catch { setNotice("Status is still unknown. No transaction was resubmitted."); return false; }
    finally { inFlight.current = false; setChecking(false); }
  }

  /**
   * A submission that returned no hash (the connection or the page ended mid-send) is cleared only with proof: `find`
   * names this wallet's own confirmed transaction for it since it started (its Activity), and Testnet confirms that
   * hash. Nothing found, or no definitive success, keeps the retry locked; nothing is ever resent.
   */
  async function reconcile(find: (record: SubmissionRecord & { startedAt: number; action: string }) => Promise<string | null>): Promise<boolean> {
    if (isLocalPreview || inFlight.current || options?.keepSuccessLocked) return false;
    const current = readSubmissionState(context);
    if (current.kind !== "locked" || current.record.hash || !current.record.startedAt || !current.record.action) return false;
    const record = { ...current.record, startedAt: current.record.startedAt, action: current.record.action };
    inFlight.current = true;
    setChecking(true);
    try {
      const hash = await find(record);
      if (!hash || !/^[a-f0-9]{64}$/.test(hash)) {
        setNotice("Your Activity shows no matching transaction since this submission started. Retry remains locked.");
        return false;
      }
      const result = await checkSubmittedTransaction(hash);
      if (!result.ok) {
        // Pending: keep that hash, so "Check submitted status" can ask again. A failure says nothing about this
        // submission, so the record stays as it was. Either way the retry stays locked.
        if (result.pending) setState(resolveSubmission(context, current.record, { ok: false, pending: true, hash }));
        setNotice("Testnet has not confirmed that transaction. Retry remains locked.");
        return false;
      }
      const next = resolveSubmission(context, current.record, result);
      setState(next);
      if (next.kind !== "clear") { setNotice("The status was checked, but the browser retry safeguard could not be cleared. Do not resubmit."); return false; }
      setFound(result.hash);
      setNotice("Testnet confirms this submission succeeded. Refresh the feature state to view its current result.");
      return true;
    } catch { setNotice("Status is still unknown. No transaction was resubmitted."); return false; }
    finally { inFlight.current = false; setChecking(false); }
  }

  /** Closes the status line once nothing is locked (Done on a confirmed or settled submission); a lock stays shown. */
  function dismiss() {
    if (readSubmissionState(context).kind !== "clear") return;
    setNotice("");
    setFound(null);
  }

  function clearVerified(hash: string) {
    if (!options?.keepSuccessLocked || !/^[a-f0-9]{64}$/.test(hash)) return false;
    const current = readSubmissionState(context);
    if (current.kind !== "locked" || current.record.hash !== hash) return false;
    const next = resolveSubmission(context, current.record, { ok: true, hash });
    setState(next);
    if (next.kind === "clear") setNotice("");
    return next.kind === "clear";
  }

  return { state, locked: !isLocalPreview && state.kind !== "clear", checking, notice, found, run, check, reconcile, dismiss, clearVerified };
}
