"use client";

import { useState, type ImgHTMLAttributes, type Ref } from "react";
import { noWait } from "@/lib/ui/no-wait";
import { mediaSources, type MediaWidth } from "@/lib/ui/optimized-media";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes"> & {
  src: string;
  /** How wide the image is drawn, as an `<img sizes>` value. */
  sizes: string;
  minWidth?: MediaWidth;
  maxWidth?: MediaWidth;
  ref?: Ref<HTMLImageElement>;
};

/** A plain `<img>` for a cause photo: the same element, class and attributes as before, with a resized WebP `srcset`
 *  for a photo in the public media bucket (lib/ui/optimized-media.ts). If the optimized file cannot be loaded, it
 *  draws the original file instead, so a photo never goes missing because of the optimizer. */
export default function MediaImg({ src, sizes, minWidth, maxWidth, onLoad = noWait, onError, alt, ...rest }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const sources = failed === src ? { src } : mediaSources(src, sizes, { min: minWidth, max: maxWidth });
  // sizes and srcset before src: a browser that sees src first may fetch the full original before reading the set.
  // eslint-disable-next-line @next/next/no-img-element -- keeps the photo's own markup and CSS; resizing is done above
  return <img {...rest} alt={alt ?? ""} sizes={sources.sizes} srcSet={sources.srcSet} src={sources.src} onLoad={onLoad}
    onError={event => { if (sources.srcSet) setFailed(src); onError?.(event); }} />;
}
