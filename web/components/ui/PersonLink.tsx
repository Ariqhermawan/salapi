"use client";

import type { CSSProperties, MouseEvent } from "react";
import Link from "next/link";
import { useT } from "@/components/I18nProvider";
import { openProfileCopy } from "@/lib/i18n/person-link";
import { USERNAME_PATTERN } from "@/lib/username-onboarding";
import styles from "./PersonLink.module.css";

/**
 * Another person's photo and name open their public profile (owner, 27 Dec 2026: "di activity dan di comment, saya gabisa
 * klik user"). It lies over the two inside their row, so a row that is itself a link or a button keeps its own target beside
 * it, and nothing moves. Nothing at all is drawn for whoever has no @username to show: an anonymous giver, an outside
 * wallet, Salapi. The row draws the photo and the name as before; this only says how far they reach.
 * @param photo from the row's left edge to the name, in px: the photo and its gap (0: a name alone).
 * @param top the link's top in the row; left out, it stands in the middle of the row's height.
 */
export default function PersonLink({ handle, photo = 0, top, className, onClick }: {
  /** "@name" or "name"; null or anything that is not a username draws nothing. */ handle: string | null | undefined;
  photo?: number; top?: number; className?: string; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { locale } = useT();
  const username = handle?.replace(/^@/, "") ?? "";
  if (!USERNAME_PATTERN.test(username)) return null;
  return <Link href={`/organizer/${username}`} prefetch={false} draggable={false} className={`${styles.person} ${className ?? ""}`} onClick={onClick}
    style={{ "--photo": `${photo}px`, ...(top === undefined ? null : { "--top": `${top}px` }) } as CSSProperties}
    data-name={`@${username}`} aria-label={openProfileCopy(locale, `@${username}`)} />;
}
