"use client";

import { useState } from "react";
import { RiCloseLine, RiInformationFill } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import type { CauseCopy } from "@/lib/i18n/cause-v42";
import { donateTipDraft } from "@/lib/send-asset";
import styles from "./DonateTipSheet.module.css";

/** The web Donate popup's tip dialog (WebQuickDonate): the frame asks with DONATE_TIP_OPEN ({ handle, initial, photoUrl, whereItGoes? })
 *  and the popup answers with DONATE_TIP_RESULT ({ usd }, "" for no tip). Same origin only, checked on both sides. */
export const DONATE_TIP_OPEN = "salapi:donate-tip";
/** The tip's quick amounts (Ariq, 19 Dec 2026: from $1, Send's own floor), as typed USD text: chips only, the field still goes through donateTipDraft.
 *  Kept here, out of lib/send-asset.ts, whose money-path scan forbids decimal literals. */
const DONATE_TIP_PRESETS = ["1", "2", "5", "10"] as const;
export const DONATE_TIP_RESULT = "salapi:donate-tip-result";

/**
 * The donor's extra tip for the organizer (K1, Ariq 19 Dec 2026, mockup R8/R9 "Tip @organizer"): typed in USD or one of
 * the quick amounts, then "Add $X tip" or "No tip". Only the amount is chosen here; Donate sends the tip as its own
 * payment after the donation confirms. The phone opens it in a bottom sheet (CauseSheet), the web Donate popup in a
 * dialog in the middle of the window (components/web/WebQuickDonate.tsx), so both draw this same body.
 */
export default function DonateTipBody({ t, handle, photoUrl, initial, whereItGoes, onAdd, onNoTip, onClose }: {
  t: CauseCopy; handle: string; photoUrl: string | null;
  /** The tip already added ("1.50"), or "" for none. */
  initial: string;
  /** A Cause v5's own explanation: its tip is in the donation's payment, not one of its own. */
  whereItGoes?: string;
  onAdd: (usd: string) => void; onNoTip: () => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const [why, setWhy] = useState(false);
  const draft = donateTipDraft(text);
  const typed = text.trim() !== "";
  const invalid = typed && !draft;
  return <div className={styles.body} data-testid="cause-v2-tip-sheet">
    <div className={styles.head}>
      <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={photoUrl} size={44} alt="" />
      <div><h2>{t("Tip @{name}", { name: handle })}</h2><p>{t("Optional. Say thanks for organizing.")}</p></div>
      <button type="button" className={styles.close} aria-label={t("Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
    </div>
    <label className={styles.field}>
      <span>{t("Tip amount · USD")}</span>
      <span className={styles.input}><span aria-hidden="true">$</span>
        <input data-autofocus="" data-testid="cause-v2-tip-amount" inputMode="decimal" autoComplete="off" placeholder="0" value={text}
          style={{ width: `${Math.max(1, text.length)}ch` }} aria-invalid={invalid || undefined}
          onChange={event => { if (/^\d{0,6}(?:\.\d{0,2})?$/.test(event.target.value)) setText(event.target.value); }}
          onKeyDown={event => { if (event.key === "Enter" && draft) onAdd(draft.usd); }} /></span>
    </label>
    <div className={styles.chips}>{DONATE_TIP_PRESETS.map(value => <button type="button" key={value}
      aria-pressed={draft?.usd === donateTipDraft(value)?.usd} onClick={() => setText(value)}>${value}</button>)}</div>
    {invalid && <p className={styles.error} role="status">{t("Enter $1 or more.")}</p>}
    <p className={styles.split}>
      <span>{t("98% goes to the organizer, 1% to the Disaster Vault, 1% platform fee.")}</span>
      <button type="button" className={styles.info} aria-label={t("Where does a tip go?")} aria-expanded={why}
        onClick={() => setWhy(open => !open)}><RiInformationFill size={18} aria-hidden="true" /></button>
    </p>
    {why && <p className={styles.why}>{whereItGoes ?? t("The tip is its own payment, sent right after your donation through Salapi's tip router. It thanks the organizer and is not part of the cause.")}</p>}
    <button type="button" className={styles.add} data-testid="cause-v2-tip-add" disabled={!draft}
      onClick={() => { if (draft) onAdd(draft.usd); }}>{draft ? t("Add {amount} tip", { amount: `$${draft.usd.replace(/\.00$/, "")}` }) : t("Add an extra tip")}</button>
    <button type="button" className={styles.none} data-testid="cause-v2-tip-none" onClick={onNoTip}>{t("No tip")}</button>
  </div>;
}
