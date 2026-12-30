import { READY_PATH } from "../ready-path.ts";
import { frameSending } from "../web-view.ts";

/**
 * Quick donate's frame, started ahead (Ariq's recording, 30 Dec 2026: 1.9 s of grey after the click, of which the server took
 * 0.7 s and the app starting anew in the popup's frame the rest). One frame waits off screen on an empty page of ours with
 * the app running in it; a popup takes it, sends it to its donation, and gives it back empty for the next cause. Only where
 * a browser can move a frame without loading it again (`moveBefore`), and only a frame that stands on the empty page: in
 * every other case the popup loads a frame of its own, as before, so it never shows another cause's form.
 */
export { READY_PATH };
export type ReadyWindow = Window & { salapiGo?: (path: string) => void; salapiAhead?: (path: string) => boolean };
type Movable = Element & { moveBefore(node: Node, before: Node | null): void };

let waiting: HTMLIFrameElement | null = null;

const canMove = () => "moveBefore" in Element.prototype;
const inside = (frame: HTMLIFrameElement) => frame.contentWindow as (ReadyWindow & { navigation?: { currentEntry?: { index: number } | null } }) | null;
/** Sends a frame of ours to another page without loading it, or null where it cannot (not started yet, or gone elsewhere). */
const goer = (frame: HTMLIFrameElement) => { try { return inside(frame)?.salapiGo ?? null; } catch { return null; } };

function make(path: string) {
  const frame = document.createElement("iframe");
  // The flow reads it before its first paint (components/ResponsiveFrameTheme.tsx, the Donate screens).
  frame.dataset.webPopup = "donate";
  frame.src = path;
  return frame;
}
function park(put: (box: HTMLElement) => void) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;top:0;left:-9999px;width:440px;height:640px;visibility:hidden";
  box.inert = true;
  document.body.append(box);
  put(box);
}

/** Starts the waiting frame, unless one waits already. */
export function startReadyFrame() {
  if (waiting?.isConnected || !canMove() || window.parent !== window) return;
  const frame = waiting = make(READY_PATH);
  park(box => box.append(frame));
}

/** The waiting frame fetches a donation: the pointer rests on its cause, or the cause is on screen. True when it had not yet. */
export function aheadInFrame(path: string): boolean {
  try { return !!waiting && !!inside(waiting)?.salapiAhead?.(path); } catch { return false; /* It has gone elsewhere. */ }
}

/** The popup's frame, in its place and on its way to `path`. */
export function takeFrame(slot: HTMLElement, path: string): HTMLIFrameElement {
  const frame = waiting, box = frame?.parentElement;
  waiting = null;
  const go = frame && goer(frame);
  if (frame && go && frame.contentWindow?.location.pathname === READY_PATH) {
    (slot as unknown as Movable).moveBefore(frame, null);
    box?.remove();
    go(path);
    return frame;
  }
  box?.remove();
  const own = make(path);
  slot.append(own);
  return own;
}

/** A popup is done with its frame: it waits again, emptied. One whose flow went on to pages of its own (each a step of this
 *  window's Back) or still sends goes with its popup. */
export function leaveFrame(frame: HTMLIFrameElement) {
  const go = goer(frame);
  if (waiting || !go || !canMove() || inside(frame)?.navigation?.currentEntry?.index !== 0 || frameSending(frame)) { frame.remove(); return; }
  waiting = frame;
  frame.removeAttribute("class");
  park(box => (box as unknown as Movable).moveBefore(frame, null));
  go(READY_PATH);
}
