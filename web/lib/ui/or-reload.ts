const KEY = "salapi:part-reload";
const ONCE_PER_MS = 30_000;

/** For a part of a screen that loads in its own file (`dynamic(() => orReload(import("…")))`). When the file cannot be
 *  fetched (offline, or a newer version took its place) the page loads again: the new version, or the offline screen.
 *  Without this the whole app gives way to Next's error page. A second failure within 30 seconds is passed on, so a file
 *  that never comes cannot reload the page over and over. */
export function orReload<T>(part: Promise<T>): Promise<T> {
  return part.catch((error: unknown) => {
    try {
      const now = Date.now();
      if (now - Number(window.sessionStorage.getItem(KEY)) < ONCE_PER_MS) throw error;
      window.sessionStorage.setItem(KEY, String(now));
    } catch { throw error; }
    window.location.reload();
    return new Promise<T>(() => {});
  });
}
