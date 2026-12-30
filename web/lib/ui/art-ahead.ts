import { useEffect } from "react";
import { connectionAllowsExtras, whenScreenSettled } from "./screen-settled";

/** Held for the life of the page: a picture let go of may have to be read again, a moment late. */
const held = new Map<string, HTMLImageElement>();

/** Fetches the drawings a tap is about to show while the screen before it is still there, so they stand whole in their first
 *  frame (Ariq's recording, 30 Dec 2026: an i opened on an empty box, and Sending showed half a plane and no Stellar logo).
 *  Once the screen has settled. With Data Saver or on a 2G/3G-class link only what is drawn in any case (`needed`).
 *  `mask`: one that a stylesheet draws as a mask, which the browser keeps apart from the same file in an <img>. */
export function useArtAhead(files: readonly string[] | null, { needed = false, mask }: { needed?: boolean; mask?: string } = {}) {
  useEffect(() => files && (needed || connectionAllowsExtras()) ? whenScreenSettled(() => {
    for (const file of mask ? [...files, mask] : files) if (!held.has(file)) {
      const image = new Image();
      if (file === mask) image.crossOrigin = "anonymous";
      image.src = file;
      held.set(file, image);
    }
  }) : undefined, [files, needed, mask]);
}
