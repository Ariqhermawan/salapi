"use client";

import { useState } from "react";
import { Star } from "@phosphor-icons/react";
import { RiStarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import type { Locale } from "@/lib/i18n/config";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { webCopy } from "@/lib/i18n/web-version";

/** "Rated 4.7 by 3 donors", in the viewer's language. */
export function ratingLabel(locale: Locale, rating: { figure: string; count: number }) {
  const phrase = rating.count > 0 ? rating.count === 1 ? "Rated {figure} by {count} donor" : "Rated {figure} by {count} donors" : "Rated {figure}";
  return causesCopy(locale, phrase).replace("{figure}", rating.figure).replace("{count}", rating.count.toLocaleString("en-US"));
}

/** The screen-reader line is `ratingLabel`; `srLabel` replaces it where the figure is one person's stars. */
export default function OrganizerRating({ figure, count, srLabel, className }: { figure: string | null | undefined; count?: number; srLabel?: string; className?: string }) {
  const { locale } = useT();
  if (!figure) return null;
  const ratingCount = typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? count : null;
  return <span className={className ? `sl-organizer-rating ${className}` : "sl-organizer-rating"}>
    <Star size={14} weight="fill" aria-hidden="true" />
    <span aria-hidden="true">{figure}</span>
    {ratingCount !== null && <span aria-hidden="true">({ratingCount.toLocaleString("en-US")})</span>}
    <span className="sr-only">{srLabel ?? ratingLabel(locale, { figure, count: ratingCount ?? 0 })}</span>
  </span>;
}

/** A rating as usePublicOrganizerRatings answers it: undefined while it is read, null when it could not be read. */
export type ReadRating = { figure: string | null; count: number } | null | undefined;

/** The rating on a card that reads it once it is open: the figure, or "No ratings yet" when nobody has rated. Until the
 *  answer, and when there is none, its place stays empty and as wide as that line: nothing is guessed, nothing moves. */
export function OrganizerRatingSlot({ rating }: { rating: ReadRating }) {
  const { locale } = useT();
  // What was still being read comes into focus in place (.sl-arrive); a rating already known is simply there.
  const [arrive] = useState(() => rating === undefined ? "sl-arrive" : undefined);
  if (rating?.figure) return <OrganizerRating figure={rating.figure} count={rating.count} className={arrive} />;
  return <em className={rating ? arrive : undefined} data-rating-unread={rating ? undefined : ""}>
    <RiStarLine size={14} aria-hidden="true" /><span>{webCopy(locale, "No ratings yet")}</span></em>;
}
