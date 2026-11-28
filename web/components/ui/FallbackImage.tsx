"use client";

import Image, { type ImageProps } from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";

export default function FallbackImage({ fallback, ...props }: Omit<ImageProps, "onError"> & { fallback: ReactNode }) {
  const [failedSource, setFailedSource] = useState<ImageProps["src"] | null>(null);
  const failed = failedSource === props.src;
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!imageRef.current?.complete || imageRef.current.naturalWidth) return;
    const frame = requestAnimationFrame(() => setFailedSource(props.src));
    return () => cancelAnimationFrame(frame);
  }, [props.src]);

  return failed ? fallback : <Image {...props} alt={props.alt} ref={imageRef} onError={() => setFailedSource(props.src)} />;
}
