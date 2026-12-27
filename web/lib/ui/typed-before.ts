const FIELDS = "input:not([type=checkbox], [type=radio], [type=file], [type=password]), textarea";
type Field = HTMLInputElement | HTMLTextAreaElement;
type FieldProps = { onChange?: (event: { target: Field; currentTarget: Field }) => void };

/** The props React drew a field with, there from the moment React has the page. */
const drawnWith = (field: Field) =>
  (field as unknown as Record<string, FieldProps>)[Object.keys(field).find(key => key.startsWith("__reactProps$")) ?? ""];

const standing = ({ value, selectionStart, selectionEnd }: Field) => ({ value, selectionStart, selectionEnd });

/** React writes a textarea's own text over what was typed as it takes over the server's drawing (an input's it leaves alone),
 *  so what stands in one, and its caret, is noted from when this code is in until React has the page. */
const noted = new WeakMap<Field, ReturnType<typeof standing>>();
if (typeof document !== "undefined") {
  const note = (field: Element | null) => { if (field instanceof HTMLTextAreaElement && !drawnWith(field)) noted.set(field, standing(field)); };
  // On Back the browser puts a textarea's old text there itself, and a draft may have a newer one saved: that is not typing.
  const visit = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (visit?.type !== "back_forward") document.querySelectorAll("textarea").forEach(note);
  for (const change of ["input", "selectionchange"]) document.addEventListener(change, () => note(document.activeElement), true);
}

function takeTyped(field: Field) {
  const { value, selectionStart, selectionEnd } = noted.get(field) ?? standing(field);
  noted.delete(field);
  if (value !== field.defaultValue) {
    if (field.value !== value) {
      field.value = value;
      field.setSelectionRange(selectionStart, selectionEnd);
    }
    // Handed to the field's own check, not sent as an `input` event: after one of those React first writes its own text back,
    // and with it go the caret and the word a phone's keyboard is still composing.
    drawnWith(field)?.onChange?.({ target: field, currentTarget: field });
  }
  if (document.activeElement === field) queueMicrotask(() => field.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
}

/** A `ref` for a text field the server draws, or for the form around several: what was typed before the app's code arrived.
 *  React keeps that text on the page but does not know it, and its next render put the empty field back (25 Dec 2026). It goes in
 *  as typing, through the field's own checks. Never a password. */
export function takeTypedBefore(node: HTMLElement | null) {
  if (node?.matches(FIELDS)) takeTyped(node as Field);
  else node?.querySelectorAll<Field>(FIELDS).forEach(takeTyped);
}
