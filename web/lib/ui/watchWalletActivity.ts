/** How soon after Horizon's routine close a reopen counts as the same stream. */
const ROUTINE_RECONNECT_MS = 5_000;

/** The public ledger stream is only an invalidation signal. Amounts, identity
 * and photos always come from a fresh, server-authenticated private read.
 *
 * The caller starts watching right after its own first read, so the watch does not read again at once. `cursor` gives
 * the newest movement that read returned (its Horizon paging token): the stream starts there, so a movement that
 * landed between that read and the stream opening still arrives as an event, and the first open needs no read either.
 * Without a cursor (no movement yet) the stream starts at `now` and its first open reads once to close that gap. A
 * reconnect, a page coming back to the foreground or online, and the periodic check while the stream is down all read. */
export function watchWalletActivity(address: string, onChange: () => Promise<void>, options: { cursor?: () => string | null } = {}) {
  if (!/^G[A-Z2-7]{55}$/.test(address)) return () => {};
  let disposed = false, source: EventSource | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let reading = false, pending = false;
  // True until the first stream of this watch has started: the caller's own read is still fresh.
  let initial = true;
  // Whether the current stream is open; the periodic check reads only while it is not.
  let streaming = false;
  const visible = () => !disposed && document.visibilityState === "visible" && navigator.onLine !== false;
  const changed = () => {
    if (!visible()) return;
    pending = true;
    if (reading || debounce !== undefined) return;
    // Coalesce multiple SAC movements from the same transaction.
    debounce = setTimeout(() => {
      debounce = undefined;
      if (!visible()) return;
      reading = true; pending = false;
      void Promise.resolve().then(onChange).catch(() => {}).finally(() => {
        reading = false;
        if (pending) changed();
      });
    }, 200);
  };
  const stop = () => {
    source?.close(); source = null; streaming = false;
    clearInterval(timer); timer = undefined;
    clearTimeout(debounce); debounce = undefined; pending = false;
  };
  const resume = () => {
    if (!visible()) { stop(); return; }
    if (timer !== undefined) { changed(); return; }
    const fresh = initial;
    initial = false;
    if (typeof EventSource !== "undefined") {
      const cursor = fresh ? options.cursor?.() ?? null : null;
      const from = cursor && /^\d{1,20}$/.test(cursor) ? cursor : "now";
      let opened = false;
      try {
        const stream = new EventSource(`https://horizon-testnet.stellar.org/accounts/${address}/payments?cursor=${from}&order=asc&include_failed=false`);
        source = stream;
        stream.onmessage = changed;
        // Horizon ends every stream after about a minute (its "close" event, "byebye") and the browser reconnects at
        // once from the last movement it received, so that reopen reads nothing: it was a read of every balance on
        // screen each minute. A reconnect after a real drop, or one that took a while, still reads.
        // ponytail: a stream from `now` that has carried no movement reopens from a new now, so a payment in that
        // fraction of a second shows at the next movement, focus or return to the tab; open from a ledger cursor if
        // that ever matters.
        let closedAt = Number.NEGATIVE_INFINITY;
        stream.addEventListener("close", () => { closedAt = Date.now(); });
        // Close the gap between the last read and starting/reconnecting the stream, unless the stream itself starts
        // at the last read's newest movement. A failed stream still has the bounded periodic fallback.
        stream.onopen = event => {
          // Horizon names its first message "open" ("hello"), which the browser also hands to onopen: not a reconnect.
          if ((event as MessageEvent | undefined)?.data !== undefined) return;
          streaming = source === stream;
          const first = !opened;
          opened = true;
          const routine = Date.now() - closedAt < ROUTINE_RECONNECT_MS;
          closedAt = Number.NEGATIVE_INFINITY;
          if (!routine && (!first || !fresh || from === "now")) changed();
        };
        stream.onerror = () => { if (source === stream) streaming = false; };
      } catch { source = null; }
    }
    timer = setInterval(() => { if (!streaming) changed(); }, 15_000);
    if (!fresh) changed();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("focus", resume);
  window.addEventListener("online", resume);
  window.addEventListener("offline", stop);
  resume();
  return () => {
    disposed = true; stop();
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("focus", resume);
    window.removeEventListener("online", resume);
    window.removeEventListener("offline", stop);
  };
}
