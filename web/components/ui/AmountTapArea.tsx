"use client";

import type { FocusEvent, HTMLAttributes, MouseEvent } from "react";

/** The caret goes after the last character, wherever the tap landed (a right-aligned "$ 12" tapped on the "$"). */
export function caretToEnd(input: HTMLInputElement) {
  const end = input.value.length;
  try { input.setSelectionRange(end, end); } catch { /* A type without selection keeps the browser's caret. */ }
}

/**
 * The big amount row ("$ 0") on Send, Donate and Vault contribute. The field itself is only as wide as its text, one
 * "0" on an empty amount, so a tap anywhere on the row (the "$", the space either side of the digits) focuses it, and
 * the caret always lands at the end. An empty amount is an empty value with a "0" placeholder, so the first digit
 * typed replaces the 0. The field keeps its own `inputMode="decimal"` (numeric keypad on iOS and Android); focusing
 * from the tap itself keeps the keyboard opening on iOS, which only allows it inside a user gesture.
 */
export default function AmountTapArea({ onClick, onFocus, ...props }: HTMLAttributes<HTMLDivElement>) {
  const click = (event: MouseEvent<HTMLDivElement>) => {
    onClick?.(event);
    const input = event.currentTarget.querySelector("input");
    if (!input || input.disabled || event.target === input) return;
    input.focus();
    caretToEnd(input);
  };
  // A tap on the field's own text can put the caret before the digits; the next frame puts it back at the end.
  const focus = (event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    const input = event.target;
    if (input instanceof HTMLInputElement) requestAnimationFrame(() => { if (document.activeElement === input) caretToEnd(input); });
  };
  return <div {...props} data-amount-tap="" onClick={click} onFocus={focus} />;
}
