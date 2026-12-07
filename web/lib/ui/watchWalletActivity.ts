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
        // Close the gap between the last read and starting/reconnecting the stream, unless the stream itself starts
        // at the last read's newest movement. A failed stream still has the bounded periodic fallback.
        stream.onopen = () => {
          streaming = source === stream;
          const first = !opened;
          opened = true;
          if (!first || !fresh || from === "now") changed();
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
