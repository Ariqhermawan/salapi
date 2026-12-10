"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { isOptimizableMedia } from "@/lib/ui/optimized-media";

/** `next/image` for a cause photo that may be in the public media bucket: such a photo goes through Next's optimizer
 *  (resized WebP) instead of the full upload, the same rule as MediaImg (lib/ui/optimized-media.ts). Any other file
 *  (a same-origin asset, a blob preview) is drawn as given, and so is the original if the resized file fails.
 *  `onError` is called only when the photo cannot be drawn at all, not when the resized copy falls back. */
export default function MediaImage({ src, alt, onError, ...rest }: Omit<ImageProps, "src" | "unoptimized"> & { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const optimize = isOptimizableMedia(src) && failed !== src;
  return <Image {...rest} src={src} alt={alt} unoptimized={!optimize}
    onError={event => { if (optimize) setFailed(src); else onError?.(event); }} />;
}
