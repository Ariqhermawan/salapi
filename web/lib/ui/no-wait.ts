/**
 * `onLoad={noWait}` on a picture that has no handler of its own: the page it is on opens without it. On a computer the pages
 * change inside React's <ViewTransition> (components/RouteMotion.tsx), and there React holds a whole page back for every
 * picture that is not in yet, unless it has an `onLoad` or loads lazily: the page before it stayed longer, or its grey loading
 * frame showed for 300 ms (measured 30 Dec 2026). next/image always has one.
 */
export const noWait = () => {};
