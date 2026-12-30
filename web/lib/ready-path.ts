/** The empty page Quick donate's frame waits on (lib/ui/ready-frame.ts). Nobody opened it: it is no visit, and follows no wallet.
 *  On its own here because every page's first download reads it. */
export const READY_PATH = "/donate/ready";
/** What that page tells the window around it once it can be sent to a donation. */
export const READY_EVENT = "salapi:donate-ready";
