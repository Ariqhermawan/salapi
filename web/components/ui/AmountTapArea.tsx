"use client";

import { useLayoutEffect, useRef, type FocusEvent, type HTMLAttributes, type MouseEvent } from "react";

/**
 * Whether the latest input was the keyboard. A text field matches `:focus-visible` on every focus, a tap included, so
 * CSS alone cannot tell a keyboard focus from a touch one: the row marks it (`data-focus="keyboard"`) for the cue.
 */
let keyboardModality = false;
if (typeof document !== "undefined") {
  document.addEventListener("keydown", event => { if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboardModality = true; }, true);
  document.addEventListener("pointerdown", () => { keyboardModality = false; }, true);
}

/** The caret goes after the last character, wherever the tap landed (a right-aligned "$ 12" tapped on the "$"). */
export function caretToEnd(input: HTMLInputElement) {
  const end = input.value.length;
  try { input.setSelectionRange(end, end); } catch { /* A type without selection keeps the browser's caret. */ }
}

/** Only a bare caret is moved to the end. A selection (Tab's select-all, a double tap, select-all then type) is the
 *  person's own and is kept, so what they type next replaces it rather than being appended ("5" + "20" is never "520"). */
export function collapsedCaretToEnd(input: HTMLInputElement) {
  try { if (input.selectionStart !== input.selectionEnd) return; } catch { return; }
  caretToEnd(input);
}

/** What was typed into the field while it was only the server's drawing. React keeps those digits on the page but does not know
 *  them, and its next render put the empty amount back. They go in again as typing, through the field's own checks. */
function takeTypedBefore(input: HTMLInputElement) {
  const typed = input.value;
  if (typed !== input.defaultValue) {
    input.value = input.defaultValue; // React compares with the last value set this way
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, typed);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (document.activeElement === input) input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
}

/**
 * The big amount row ("$ 0") on Send, Donate and Vault contribute. The field itself is only as wide as its text, one
 * "0" on an empty amount, so a tap anywhere on the row (the "$", the space either side of the digits) focuses it, and
 * the caret always lands at the end. An empty amount is an empty value with a "0" placeholder, so the first digit
 * typed replaces the 0. The field keeps its own `inputMode="decimal"` (numeric keypad on iOS and Android); focusing
 * from the tap itself keeps the keyboard opening on iOS, which only allows it inside a user gesture.
 * `suggested`: the amount is still the screen's own suggestion, so it is selected and the first digit typed replaces it.
 */
export default function AmountTapArea({ suggested, onClick, onFocus, onBlur, ...props }: HTMLAttributes<HTMLDivElement> & { suggested?: boolean }) {
  const justFocused = useRef(false);
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const input = row.current?.querySelector("input"); if (input) takeTypedBefore(input); }, []);
  // A tap on the field's own text can put the caret before the digits; the next frame puts that caret back at the end,
  // and leaves any selection made in between alone.
  const settle = (input: HTMLInputElement) => {
    const shown = input.value;
    requestAnimationFrame(() => {
      if (document.activeElement !== input) return;
      if (suggested && input.value === shown) input.select(); else collapsedCaretToEnd(input);
    });
  };
  const click = (event: MouseEvent<HTMLDivElement>) => {
    onClick?.(event);
    const input = event.currentTarget.querySelector("input"), opened = justFocused.current;
    justFocused.current = false;
    if (!input || input.disabled) return;
    if (event.target === input) {
      // A field left while selected keeps that selection: coming back with a slow press, letting go drops it after the click.
      if (suggested && opened) settle(input);
      return;
    }
    input.focus();
    caretToEnd(input);
    justFocused.current = false;
  };
  const focus = (event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    const input = event.target;
    // No box ever (owner, 5 Dec 2026); a keyboard focus alone gets the underline under the number (CSS).
    if (!(input instanceof HTMLInputElement)) return;
    event.currentTarget.dataset.focus = keyboardModality ? "keyboard" : "pointer";
    justFocused.current = true;
    settle(input);
  };
  const blur = (event: FocusEvent<HTMLDivElement>) => {
    onBlur?.(event);
    delete event.currentTarget.dataset.focus;
  };
  return <div {...props} ref={row} data-amount-tap="" onClick={click} onFocus={focus} onBlur={blur} />;
}
