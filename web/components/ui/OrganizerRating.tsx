import { Star } from "@phosphor-icons/react";

export default function OrganizerRating({ figure }: { figure: string | null | undefined }) {
  if (!figure) return null;
  return <span className="sl-organizer-rating">
    <Star size={14} weight="fill" aria-hidden="true" /><span className="sr-only">Rated </span>{figure}
  </span>;
}
