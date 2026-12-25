"use client";

import { useState } from "react";
import Image from "next/image";
import { Avatar } from "@/components/ui/kit";
import { accountPhotoSrc } from "@/lib/public-account-photo";

export default function AccountAvatar({ name, photoUrl, size = 46, alt, loading = false }: {
  name: string; photoUrl: string | null; size?: number; alt: string; loading?: boolean;
}) {
  // A load that fails once is asked again before initials take over: on 8 Dec 2026 the Send review's first request for
  // a sender's signed photo failed before reaching storage, and the same URL loaded a few seconds later.
  // ponytail: one immediate retry (a new key remounts the <img>); add a delayed or `online` retry if failures outlast it.
  const [failed, setFailed] = useState<{ url: string; tries: number } | null>(null);
  const tries = photoUrl && failed?.url === photoUrl ? failed.tries : 0;
  return <span data-account-avatar="" style={{ display: "inline-flex", flexShrink: 0, width: size, height: size, overflow: "hidden", borderRadius: "50%" }}>
    {loading ? <span className="sl-skel" style={{ width: size, height: size }} aria-hidden="true" />
      : photoUrl && tries < 2 ? <Image key={tries} src={tries ? photoUrl : accountPhotoSrc(photoUrl, size)} width={size} height={size} unoptimized
        alt={alt} referrerPolicy="no-referrer" style={{ objectFit: "cover", width: size, height: size }} onError={() => setFailed({ url: photoUrl, tries: tries + 1 })} />
        : <Avatar name={name} size={size} />}
  </span>;
}
