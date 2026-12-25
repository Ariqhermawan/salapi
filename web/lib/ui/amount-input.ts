import type { ChangeEvent, CSSProperties, KeyboardEvent } from "react";
import { editedAmount, groupLocalText, ungroupLocalText, type LocalCurrency } from "@/lib/local-amount";

/** In the figures' font `ch` is the ordinary 0; a tabular digit and a grouping mark are this much of it. The last bit is
 *  the caret's. */
const DIGIT_CH = 0.89, MARK_CH = 0.43, CARET_CH = 0.06;
/** Chrome on Linux rounds each glyph to a whole pixel, up to 5 px over a long amount, which cut its last digit. On the
 *  row for the rolling figure, and on the input, which does not inherit it. */
const EXACT = { textRendering: "geometricPrecision" } as const;

/**
 * `onChange` for every field where money is typed: `onText` gets plain digits with a decimal point, whichever mark was
 * typed or pasted, and nothing for an edit that is no amount. `text` is what the field holds now; the caret stays beside the
 * same digit, or goes to the end when the edit dropped the digits after it. `decimals` is the most this field keeps.
 */
export function amountChange(text: string, onText: (text: string) => void, local: LocalCurrency | null = null, decimals = 2) {
  const plain = (shown: string) => local ? ungroupLocalText(shown, local) : shown;
  return (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target, edit = event.nativeEvent as InputEvent | undefined;
    const next = editedAmount(local ? groupLocalText(text, local) : text, input.value, local,
      { caret: input.selectionStart, type: edit?.inputType, data: edit?.data }, decimals);
    // How many digits stand after the caret. None (typing at the end) needs nothing: the caret is there already.
    const after = plain(input.value.slice(input.selectionStart ?? input.value.length)).length;
    const digits = (figure: string) => figure.replace(/\D/g, "").length;
    const dropped = next !== null && digits(next) < digits(input.value);
    if (next !== null) onText(next);
    if (after > 0) requestAnimationFrame(() => {
      let at = input.value.length;
      for (let left = dropped ? 0 : after; left > 0 && at > 0; at--) if (plain(input.value[at - 1])) left--;
      input.setSelectionRange(at, at);
    });
  };
}

/**
 * The keyboard's own key ("go") in an amount field opens the review, as the button under the keyboard does; `review` is null
 * while that button is off. Only ever a review: it never confirms or sends, and a key held down asks once.
 */
export function amountGo(review: (() => void) | null) {
  return {
    enterKeyHint: "go" as const,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) review?.();
    },
  };
}

/** "You pay" over the Donate button: where "go" in the amount leads, as Donate has no review step. It never pays. */
export const DONATE_TOTAL = "donate-total";
export const toDonateTotal = () => document.getElementById(DONATE_TOTAL)?.focus({ preventScroll: true });

/**
 * The big amount field in the currency it is typed in: a local amount is shown grouped ("1.500.000") and handed back
 * without the grouping, with the caret kept beside the same digit; dollars are shown as typed, as before. `row` goes on
 * the row around the field: `--n`, the figure's width in `ch`, lets CSS shrink a long local amount to the row.
 */
export function amountInput(text: string, local: LocalCurrency | null, onText: (text: string) => void, decimals = 2) {
  const shown = local ? groupLocalText(text, local) : text;
  const digits = Math.max(1, text.length);
  const wide = local ? digits * DIGIT_CH + (shown.length - text.length) * MARK_CH + CARET_CH : digits;
  return {
    shown,
    /** The figure's width in `ch`. */
    wide,
    /** For MoneyFlow: a point groups thousands in rupiah and dong. */
    point: local === "id" || local === "vi",
    row: local ? { "data-local": "", style: { "--n": wide, ...EXACT } as CSSProperties } : {},
    field: {
      value: shown,
      style: { width: `${wide}ch`, ...(local ? EXACT : null) } as CSSProperties,
      onChange: amountChange(text, onText, local, decimals),
    },
  };
}
