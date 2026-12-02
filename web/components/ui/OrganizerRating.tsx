import { Star } from "@phosphor-icons/react";

export default function OrganizerRating({ figure, count }: { figure: string | null | undefined; count?: number }) {
  if (!figure) return null;
  const ratingCount = typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? count : null;
  return <span className="sl-organizer-rating">
    <Star size={14} weight="fill" aria-hidden="true" />
    <span aria-hidden="true">{figure}</span>
    {ratingCount !== null && <span aria-hidden="true">({ratingCount.toLocaleString("en-US")})</span>}
    <span className="sr-only">Rated {figure}{ratingCount !== null
      ? ` by ${ratingCount.toLocaleString("en-US")} ${ratingCount === 1 ? "donor" : "donors"}` : ""}</span>
  </span>;
}
