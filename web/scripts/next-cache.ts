/** The tags of what each shared store holds, so two servers over one store see each other's drops. */
const tagsOf = new WeakMap<Map<string, unknown>, Map<string, string[]>>();

/**
 * A stand-in for Next's data cache (`unstable_cache` is not available outside a server): by default a pass-through, so each
 * test sees its own read; with `kept`, whole answers are held there as JSON, as every server instance shares them, and a
 * read that throws keeps nothing. `revalidateTag` takes what carries the tag out at once (Next may answer with it for one
 * second more, as lib/server/publicCatalogSnapshot.ts asks).
 */
export const nextCache = (kept?: Map<string, unknown>) => {
  const tags = kept && (tagsOf.get(kept) ?? tagsOf.set(kept, new Map()).get(kept));
  return {
    unstable_cache: (read: (...args: unknown[]) => Promise<unknown>, keyParts: string[], options: { tags?: string[] } = {}) => async (...args: unknown[]) => {
      const key = JSON.stringify([keyParts, args]);
      if (kept?.has(key)) return kept.get(key);
      const value = await read(...args);
      kept?.set(key, JSON.parse(JSON.stringify(value)));
      tags?.set(key, options.tags ?? []);
      return value;
    },
    revalidateTag(tag: string, profile: unknown) {
      if (!profile) throw new Error("revalidateTag without a second argument is deprecated in Next 16.");
      for (const [key, carried] of tags ?? []) if (carried.includes(tag)) kept!.delete(key);
    },
  };
};
