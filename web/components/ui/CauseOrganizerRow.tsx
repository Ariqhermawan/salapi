"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { keepOrganizer, readOrganizerAhead, usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import styles from "./CauseOrganizerRow.module.css";

/** Who runs the cause (prototype `CauseOrganizer`): their profile photo or initials, @username, place and rating; with
 *  a @username it opens their Organizer page. */
export function OrganizerRowView({ wallet, handle, place, photoUrl, rating, prefetch }: {
  wallet: string; handle: string | null; place?: string; photoUrl: string | null; rating?: { figure: string | null; count: number } | null;
  /** The whole page ahead of the tap (the popup on a cause that is stayed on), not only its loading frame. */ prefetch?: true;
}) {
  const name = handle ? `@${handle}` : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
  // The page it opens draws what this row knows of them in its first frame, and the rest is on its way before the tap ends.
  useEffect(() => { if (prefetch && handle) readOrganizerAhead(wallet); }, [prefetch, handle, wallet]);
  const open = () => { if (handle) keepOrganizer(handle, { wallet, photoUrl, place, rating }); readOrganizerAhead(wallet); };
  const body = <>
    <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet} photoUrl={photoUrl} size={40} alt="" />
    <span className={styles.copy}>
      <strong>{name}</strong>
      <small><span>{place || "Organizer"}</span>
        {rating?.figure && <OrganizerRating figure={rating.figure} count={rating.count} />}
      </small>
    </span>
  </>;
  return handle ? <Link href={`/organizer/${handle}`} prefetch={prefetch} className={styles.row} aria-label={`Organizer ${name}`} onPointerDown={open} onClick={open}>
    {body}<CaretRight size={18} aria-hidden="true" />
  </Link> : <section className={styles.row} aria-label="Organizer">{body}</section>;
}

/** `handle` and `photoUrl` as the page's server read them; without one (none, or that read failed) the public read below names them. */
export default function CauseOrganizerRow({ wallet, place, handle, photoUrl }: { wallet: string; place?: string; handle?: string | null; photoUrl?: string | null }) {
  const organizer = usePublicCauseOrganizer(wallet);
  return <OrganizerRowView wallet={wallet} handle={handle || organizer?.handle || null} place={place}
    photoUrl={photoUrl || organizer?.photoUrl || null} rating={organizer?.rating} />;
}
