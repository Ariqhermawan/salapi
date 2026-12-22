import type { ChangeEvent, CSSProperties } from "react";
import { groupLocalText, ungroupLocalText, type LocalCurrency } from "@/lib/local-amount";

/** In the figures' font `ch` is the ordinary 0; a tabular digit and a grouping mark are this much of it. The last bit is
 *  the caret's. */
const DIGIT_CH = 0.89, MARK_CH = 0.43, CARET_CH = 0.06;
/** Chrome on Linux rounds each glyph to a whole pixel, up to 5 px over a long amount, which cut its last digit. On the
 *  row for the rolling figure, and on the input, which does not inherit it. */
const EXACT = { textRendering: "geometricPrecision" } as const;

/**
 * The big amount field in the currency it is typed in: a local amount is shown grouped ("1.500.000") and handed back
 * without the grouping, with the caret kept beside the same digit; dollars are shown as typed, as before. `row` goes on
 * the row around the field: `--n`, the figure's width in `ch`, lets CSS shrink a long local amount to the row.
 */
export function amountInput(text: string, local: LocalCurrency | null, onText: (text: string) => void) {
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
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.target;
        if (!local) { onText(input.value); return; }
        // How many digits stand after the caret. None (typing at the end) needs nothing: the caret is there already.
        const after = ungroupLocalText(input.value.slice(input.selectionStart ?? input.value.length), local).length;
        onText(ungroupLocalText(input.value, local));
        if (after > 0) requestAnimationFrame(() => {
          let at = input.value.length;
          for (let left = after; left > 0 && at > 0; at--) if (ungroupLocalText(input.value[at - 1], local)) left--;
          input.setSelectionRange(at, at);
        });
      },
    },
  };
}
