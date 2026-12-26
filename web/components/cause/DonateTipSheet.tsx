"use client";

import { useState } from "react";
import { RiCloseLine, RiInformationFill } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import MoneyFlow from "@/components/ui/MoneyFlow";
import type { CauseCopy } from "@/lib/i18n/cause-v42";
import TypeInRow from "@/components/wallet/TypeInRow";
import { donateTipDraft, tipRouterSplit } from "@/lib/send-asset";
import { amountInput } from "@/lib/ui/amount-input";
import { useLocalAmount, type AmountCarried } from "@/lib/ui/useLocalAmount";
import { formatLocalText, formatUsdcFees, formatUsdcList } from "@/lib/usdc-money";
import styles from "./DonateTipSheet.module.css";

/** The web Donate popup's tip dialog (WebQuickDonate): the frame asks with DONATE_TIP_OPEN ({ handle, initial, typed?, photoUrl, words? })
 *  and the popup answers with DONATE_TIP_RESULT ({ usd, typed? }, usd "" for no tip). Same origin only, checked on both sides. */
export const DONATE_TIP_OPEN = "salapi:donate-tip";
/** The tip's quick amounts (Ariq, 19 Dec 2026: from $1, Send's own floor), as typed USD text: chips only, the field still goes through donateTipDraft.
 *  Kept here, out of lib/send-asset.ts, whose money-path scan forbids decimal literals. */
const DONATE_TIP_PRESETS = ["1", "2", "5", "10"] as const;
export const DONATE_TIP_RESULT = "salapi:donate-tip-result";
export const NO_TIP_AMOUNT: AmountCarried = { amount: "", typed: "" };
/** A Cause v5's own words, both or neither: its tip is in the donation's payment, not one of its own. */
export type TipWords = { split: string; whereItGoes: string };

/** A tip's two parts as cents that add up to it: the organizer's as their own list and receipts read it, never more than
 *  they get, and the rest of that cent with Salapi's. */
export const tipSplitFigures = (organizer: bigint, salapi: bigint) =>
  ({ organizer: formatUsdcList(organizer), salapi: formatUsdcFees(organizer, [salapi])[0] });
/**
 * What a tip comes to (owner, 26 Dec 2026: the 2% was nowhere to be seen): the organizer's part and Salapi's one fee, split
 * in units by the tip router's own rule. A Cause v5 holds the tip in its own contract, which splits every whole-cent tip to
 * the same units (scripts/organizer-tip.test.mts).
 */
export function tipFigures(units: bigint) {
  const { organizer, vault, salapi } = tipRouterSplit(units);
  return tipSplitFigures(organizer, vault + salapi);
}

/** A line that names the organizer, where only a long @username gives way. `line` has NAME in the place of the name. */
const NAME = "\u0000";
function Named({ line, handle }: { line: string; handle: string }) {
  const [before, after] = line.split(`@${NAME}`);
  return <>{before && <span>{before}</span>}<span className={styles.name}>@{handle}</span><span>{after}</span></>;
}

/** Where every cent of a tip goes: Donate's line under a tip that was added (true for one sent on its own and for a Cause
 *  v5's, which the organizer gets later; the fee under it is the donation's alone), and Thank you's under a tip sent. */
export function TipSplitLine({ t, handle, units, className = "" }: { t: CauseCopy; handle: string; units: bigint; className?: string }) {
  const { organizer, salapi } = tipFigures(units);
  return <small className={`${styles.line} ${className}`} data-testid="donate-tip-split">
    <Named line={t("{amount} to @{name}, {fee} to Salapi (2%)", { amount: organizer, name: NAME, fee: salapi })} handle={handle} /></small>;
}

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
  // As on Donate: while the field has focus the figures answer at once, and a quick amount rolls them.
  const [typing, setTyping] = useState(false);
  const draft = donateTipDraft(field.usd);
  const invalid = field.usd !== "" && !draft;
  const edit = (next: string) => { if (field.accepts(next, text => /^\d{0,6}(?:\.\d{0,2})?$/.test(text))) field.edit(next); };
  const figure = amountInput(field.text, field.local, edit);
  const presets = field.presets(null);
  const parts = tipFigures(draft?.units ?? 0n);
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
          onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
          onKeyDown={event => { if (event.key === "Enter") add(); }} /></span>
    </label>
    <TypeInRow typed={field} units={draft?.units ?? null} typing onFlip={() => field.flip()} />
    <div className={styles.chips} data-local={presets ? "" : undefined}>{presets ? presets.map(({ label, text }) => <button type="button" key={text}
      aria-pressed={field.text === text} onClick={() => edit(text)}>{label}</button>) : DONATE_TIP_PRESETS.map(value => <button type="button" key={value}
      aria-pressed={draft?.usd === donateTipDraft(value)?.usd} onClick={() => edit(value)}>${value}</button>)}</div>
    {invalid && <p className={styles.error} role="status">{field.minimum(t("Enter $1 or more."))}</p>}
    {/* Before an amount the rows hold their place with the shares and $0.00, so the first digit moves nothing. */}
    <div className={styles.split}>
      <div role="group" aria-label={words?.split ?? t("98% goes to the organizer, 2% to Salapi.")} data-testid="tip-sheet-split">
        <p><span className={styles.line}><Named line={t("@{name} gets", { name: NAME })} handle={handle} /></span>
          <b><MoneyFlow value={parts.organizer} animated={!typing} /></b><small>98%</small></p>
        <p><span>{t("Salapi fee")}</span><b><MoneyFlow value={parts.salapi} animated={!typing} /></b><small>2%</small></p>
      </div>
      <button type="button" className={styles.info} aria-label={t("Where does a tip go?")} aria-expanded={why}
        onClick={() => setWhy(open => !open)}><RiInformationFill size={18} aria-hidden="true" /></button>
    </div>
    {why && <p className={styles.why}>{words?.whereItGoes ?? t("The tip is its own payment, sent right after your donation through Salapi's tip router. It thanks the organizer and is not part of the cause. Salapi's 2% pays for the team and the servers.")}</p>}
    <button type="button" className={styles.add} data-testid="cause-v2-tip-add" disabled={!draft}
      onClick={add}>{draft ? t("Add {amount} tip", { amount: field.local ? formatLocalText(field.text, field.local) : formatUsdcList(draft.units).replace(/\.00$/, "") }) : t("Add an extra tip")}</button>
    <button type="button" className={styles.none} data-testid="cause-v2-tip-none" onClick={onNoTip}>{t("No tip")}</button>
  </div>;
}
