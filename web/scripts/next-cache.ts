/**
 * A stand-in for Next's data cache (`unstable_cache` is not available outside a server): by default a pass-through, so each
 * test sees its own read; with `kept`, whole answers are held there as JSON, as every server instance shares them, and a
 * read that throws keeps nothing.
 */
export const nextCache = (kept?: Map<string, unknown>) => ({
  unstable_cache: (read: (...args: unknown[]) => Promise<unknown>, keyParts: string[]) => async (...args: unknown[]) => {
    const key = JSON.stringify([keyParts, args]);
    if (kept?.has(key)) return kept.get(key);
    const value = await read(...args);
    kept?.set(key, JSON.parse(JSON.stringify(value)));
    return value;
  },
});
