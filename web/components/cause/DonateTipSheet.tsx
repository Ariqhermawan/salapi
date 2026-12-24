"use client";

import { useState } from "react";
import { RiCloseLine, RiInformationFill } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import type { CauseCopy } from "@/lib/i18n/cause-v42";
import TypeInRow from "@/components/wallet/TypeInRow";
import { donateTipDraft } from "@/lib/send-asset";
import { amountInput } from "@/lib/ui/amount-input";
import { useLocalAmount, type AmountCarried } from "@/lib/ui/useLocalAmount";
import { formatLocalText } from "@/lib/usdc-money";
import styles from "./DonateTipSheet.module.css";

/** The web Donate popup's tip dialog (WebQuickDonate): the frame asks with DONATE_TIP_OPEN ({ handle, initial, typed?, photoUrl, words? })
 *  and the popup answers with DONATE_TIP_RESULT ({ usd, typed? }, usd "" for no tip). Same origin only, checked on both sides. */
export const DONATE_TIP_OPEN = "salapi:donate-tip";
/** The tip's quick amounts (Ariq, 19 Dec 2026: from $1, Send's own floor), as typed USD text: chips only, the field still goes through donateTipDraft.
 *  Kept here, out of lib/send-asset.ts, whose money-path scan forbids decimal literals. */
const DONATE_TIP_PRESETS = ["1", "2", "5", "10"] as const;
export const DONATE_TIP_RESULT = "salapi:donate-tip-result";
export const NO_TIP_AMOUNT: AmountCarried = { amount: "", typed: "" };
/** A Cause v5's own words, both or neither: its tip is in the donation's payment, not one of its own, and all of the
 *  tip's 2% is Salapi's (half of every other cause's goes to its disaster aid fund, which the i says). */
export type TipWords = { split: string; whereItGoes: string };

/**
 * The donor's extra tip for the organizer (K1, Ariq 19 Dec 2026, mockup R8/R9 "Tip @organizer"): typed in USD, or in the
 * Currency setting (K10, lib/ui/useLocalAmount), or one of the quick amounts, then "Add $X tip" or "No tip". Only the amount is chosen here; Donate sends the tip as its own
 * payment after the donation confirms. The phone opens it in a bottom sheet (CauseSheet), the web Donate popup in a
 * dialog in the middle of the window (components/web/WebQuickDonate.tsx), so both draw this same body.
 */
export default function DonateTipBody({ t, handle, photoUrl, initial, typed: initialTyped, words, onAdd, onNoTip, onClose }: {
  t: CauseCopy; handle: string; photoUrl: string | null;
  /** The tip already added ("1.50"), or "" for none. */
  initial: string;
  /** What was typed for it in a local currency (lib/local-amount.ts typedTag). */
  typed?: string;
  words?: TipWords;
  /** The exact dollars, and what was typed. */
  onAdd: (tip: AmountCarried) => void; onNoTip: () => void; onClose: () => void;
}) {
  const field = useLocalAmount(true, { amount: initial, typed: initialTyped });
  const [why, setWhy] = useState(false);
  const draft = donateTipDraft(field.usd);
  const invalid = field.usd !== "" && !draft;
  const edit = (next: string) => { if (field.accepts(next, text => /^\d{0,6}(?:\.\d{0,2})?$/.test(text))) field.edit(next); };
  const figure = amountInput(field.text, field.local, edit);
  const presets = field.presets(null);
  // The tip on screen, once its rate is fresh: from here on it is these dollars.
  const add = () => { if (draft && field.settle() !== null) onAdd({ amount: draft.usd, typed: field.carried.typed }); };
  return <div className={styles.body} data-testid="cause-v2-tip-sheet">
    <div className={styles.head}>
      <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={photoUrl} size={44} alt="" />
      <div><h2>{t("Tip @{name}", { name: handle })}</h2><p>{t("Optional. Say thanks for organizing.")}</p></div>
      <button type="button" className={styles.close} aria-label={t("Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
    </div>
    <label className={styles.field}>
      <span>{t("Tip amount · USD").replace("USD", field.code)}</span>
      <span className={styles.input} {...figure.row}><span aria-hidden="true">{field.symbol}</span>
        <input data-autofocus="" data-testid="cause-v2-tip-amount" inputMode="decimal" autoComplete="off" placeholder="0" {...figure.field} aria-invalid={invalid || undefined}
          onKeyDown={event => { if (event.key === "Enter") add(); }} /></span>
    </label>
    <TypeInRow typed={field} units={draft?.units ?? null} typing onFlip={() => field.flip()} />
    <div className={styles.chips} data-local={presets ? "" : undefined}>{presets ? presets.map(({ label, text }) => <button type="button" key={text}
      aria-pressed={field.text === text} onClick={() => edit(text)}>{label}</button>) : DONATE_TIP_PRESETS.map(value => <button type="button" key={value}
      aria-pressed={draft?.usd === donateTipDraft(value)?.usd} onClick={() => edit(value)}>${value}</button>)}</div>
    {invalid && <p className={styles.error} role="status">{field.minimum(t("Enter $1 or more."))}</p>}
    <p className={styles.split}>
      <span>{words?.split ?? t("98% goes to the organizer, 2% to Salapi.")}</span>
      <button type="button" className={styles.info} aria-label={t("Where does a tip go?")} aria-expanded={why}
        onClick={() => setWhy(open => !open)}><RiInformationFill size={18} aria-hidden="true" /></button>
    </p>
    {why && <p className={styles.why}>{words?.whereItGoes ?? t("The tip is its own payment, sent right after your donation through Salapi's tip router. It thanks the organizer and is not part of the cause. Half of Salapi's 2% goes to its disaster aid fund, fixed in the router's contract.")}</p>}
    <button type="button" className={styles.add} data-testid="cause-v2-tip-add" disabled={!draft}
      onClick={add}>{draft ? t("Add {amount} tip", { amount: field.local ? formatLocalText(field.text, field.local) : `$${draft.usd.replace(/\.00$/, "")}` }) : t("Add an extra tip")}</button>
    <button type="button" className={styles.none} data-testid="cause-v2-tip-none" onClick={onNoTip}>{t("No tip")}</button>
  </div>;
}
