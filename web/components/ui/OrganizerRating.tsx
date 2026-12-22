"use client";

import { Star } from "@phosphor-icons/react";
import { useT } from "@/components/I18nProvider";
import type { Locale } from "@/lib/i18n/config";
import { causesCopy } from "@/lib/i18n/causes-catalog";

/** "Rated 4.7 by 3 donors", in the viewer's language. */
export function ratingLabel(locale: Locale, rating: { figure: string; count: number }) {
  const phrase = rating.count > 0 ? rating.count === 1 ? "Rated {figure} by {count} donor" : "Rated {figure} by {count} donors" : "Rated {figure}";
  return causesCopy(locale, phrase).replace("{figure}", rating.figure).replace("{count}", rating.count.toLocaleString("en-US"));
}

/** The screen-reader line is `ratingLabel`; `srLabel` replaces it where the figure is one person's stars. */
export default function OrganizerRating({ figure, count, srLabel }: { figure: string | null | undefined; count?: number; srLabel?: string }) {
  const { locale } = useT();
  if (!figure) return null;
  const ratingCount = typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? count : null;
  return <span className="sl-organizer-rating">
    <Star size={14} weight="fill" aria-hidden="true" />
    <span aria-hidden="true">{figure}</span>
    {ratingCount !== null && <span aria-hidden="true">({ratingCount.toLocaleString("en-US")})</span>}
    <span className="sr-only">{srLabel ?? ratingLabel(locale, { figure, count: ratingCount ?? 0 })}</span>
  </span>;
}
