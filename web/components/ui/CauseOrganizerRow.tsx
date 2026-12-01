"use client";

import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import styles from "./CauseOrganizerRow.module.css";

export default function CauseOrganizerRow({ wallet, place }: { wallet: string; place?: string }) {
  const organizer = usePublicCauseOrganizer(wallet);
  const name = organizer?.handle ? `@${organizer.handle}` : `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
  const figure = organizer?.rating?.figure;
  const body = <>
    <AccountAvatar name={organizer?.handle?.replaceAll("_", " ") ?? wallet} photoUrl={null} size={40} alt="" />
    <span className={styles.copy}>
      <strong>{name}</strong>
      <small><span>{place || "Organizer"}</span>
        {figure && <><span aria-hidden="true">·</span><OrganizerRating figure={figure} /></>}
      </small>
    </span>
  </>;
  return organizer?.handle ? <Link href={`/organizer/${organizer.handle}`} className={styles.row} aria-label={`Organizer ${name}`}>
    {body}<CaretRight size={18} aria-hidden="true" />
  </Link> : <section className={styles.row} aria-label="Organizer">{body}</section>;
}
