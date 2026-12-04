import { Star } from "@phosphor-icons/react";

/** `srLabel` is the translated screen-reader line; English is the fallback. */
export default function OrganizerRating({ figure, count, srLabel }: { figure: string | null | undefined; count?: number; srLabel?: string }) {
  if (!figure) return null;
  const ratingCount = typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? count : null;
  return <span className="sl-organizer-rating">
    <Star size={14} weight="fill" aria-hidden="true" />
    <span aria-hidden="true">{figure}</span>
    {ratingCount !== null && <span aria-hidden="true">({ratingCount.toLocaleString("en-US")})</span>}
    <span className="sr-only">{srLabel ?? `Rated ${figure}${ratingCount !== null
      ? ` by ${ratingCount.toLocaleString("en-US")} ${ratingCount === 1 ? "donor" : "donors"}` : ""}`}</span>
  </span>;
}
