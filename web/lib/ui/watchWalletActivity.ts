/** How soon after Horizon's routine close a reopen counts as the same stream. */
const ROUTINE_RECONNECT_MS = 5_000;
/** Horizon closes and reopens a healthy stream about every 55 s: one silent for longer may have died unnoticed (a
 *  computer that slept), so a return to the window reads; one heard from since gives a focus nothing to catch up on. */
const STREAM_ALIVE_MS = 70_000;
/** While the stream is down the check runs every 15 s: it reads on the first two, then every 2 minutes, so a stream a
 *  network blocks for good never becomes a read every 15 s for as long as the tab is open. */
const CHECK_MS = 15_000, CHECKS_BETWEEN_SLOW_READS = 8;

/** The public ledger stream is only an invalidation signal. Amounts, identity
 * and photos always come from a fresh, server-authenticated private read.
 *
 * The caller starts watching right after its own first read, so the watch does not read again at once. `cursor` gives
 * the newest movement that read returned (its Horizon paging token): the stream starts there, so a movement that
 * landed between that read and the stream opening still arrives as an event, and the first open needs no read either.
 * Without a cursor (no movement yet) the stream starts at `now` and its first open reads once to close that gap. A
 * reconnect after a real drop, a page coming back to the foreground or online, a focus once the stream has gone quiet,
 * and the periodic check while the stream is down all read. A hidden page follows nothing (no stream, no reads): coming
 * back, it reads once, when the new stream opens, so what arrived meanwhile shows (and rolls) as the page shows again. */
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
  // When the stream last showed it was alive (opened, carried a movement, or said it would close).
  let aliveAt = Number.NEGATIVE_INFINITY;
  // Until when a stream being opened (or reopened after Horizon's routine close) is left to read when it opens: a focus
  // or a check meanwhile reads nothing, so a return to the tab is one read of every balance on screen, not three.
  let openingUntil = Number.NEGATIVE_INFINITY;
  const opening = () => !streaming && Date.now() < openingUntil;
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
    source?.close(); source = null; streaming = false; openingUntil = Number.NEGATIVE_INFINITY;
    clearInterval(timer); timer = undefined;
    clearTimeout(debounce); debounce = undefined; pending = false;
  };
  const resume = () => {
    if (!visible()) { stop(); return; }
    if (timer !== undefined) { if (!opening() && (!streaming || Date.now() - aliveAt > STREAM_ALIVE_MS)) changed(); return; }
    const fresh = initial;
    initial = false;
    if (typeof EventSource !== "undefined") {
      const cursor = fresh ? options.cursor?.() ?? null : null;
      const from = cursor && /^\d{1,20}$/.test(cursor) ? cursor : "now";
      let opened = false, failed = false;
      // A first open reads unless the stream starts at the caller's own read.
      const openReads = !fresh || from === "now";
      try {
        const stream = new EventSource(`https://horizon-testnet.stellar.org/accounts/${address}/payments?cursor=${from}&order=asc&include_failed=false`);
        source = stream;
        openingUntil = Date.now() + ROUTINE_RECONNECT_MS;
        stream.onmessage = () => { aliveAt = Date.now(); changed(); };
        // Horizon ends every stream after about a minute (its "close" event, "byebye") and the browser reconnects at
        // once from the last movement it received, so that reopen reads nothing: it was a read of every balance on
        // screen each minute. A reconnect after a real drop, or one that took a while, still reads.
        // ponytail: a stream from `now` that has carried no movement reopens from a new now, so a payment in that
        // fraction of a second shows at the next movement, focus or return to the tab; open from a ledger cursor if
        // that ever matters.
        let closedAt = Number.NEGATIVE_INFINITY;
        stream.addEventListener("close", () => { closedAt = aliveAt = Date.now(); openingUntil = closedAt + ROUTINE_RECONNECT_MS; });
        // Close the gap between the last read and starting/reconnecting the stream, unless the stream itself starts
        // at the last read's newest movement. A failed stream still has the bounded periodic fallback.
        stream.onopen = event => {
          // Horizon names its first message "open" ("hello"), which the browser also hands to onopen: not a reconnect.
          if ((event as MessageEvent | undefined)?.data !== undefined) return;
          streaming = source === stream;
          aliveAt = Date.now();
          openingUntil = Number.NEGATIVE_INFINITY;
          const first = !opened;
          opened = true;
          const routine = Date.now() - closedAt < ROUTINE_RECONNECT_MS;
          closedAt = Number.NEGATIVE_INFINITY;
          if (!routine && (!first || openReads)) changed();
        };
        // A stream that fails before it ever opens still reads once, as its open would have.
        stream.onerror = () => {
          if (source === stream) streaming = false;
          if (!opened && openReads && !failed) { failed = true; openingUntil = Number.NEGATIVE_INFINITY; changed(); }
        };
      } catch { source = null; }
    }
    let down = 0;
    timer = setInterval(() => {
      if (streaming) { down = 0; return; }
      if (opening()) return;
      down += 1;
      if (down <= 2 || down % CHECKS_BETWEEN_SLOW_READS === 0) changed();
    }, CHECK_MS);
    // Back after a pause: the stream's open reads; without one (no EventSource, or it would not start), read now.
    if (!fresh && source === null) changed();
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
