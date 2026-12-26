"use client";

// The web version's Create cause (owner, 16 Dec 2026: Create was still the phone column on a wide page). Beside the form,
// the cause as its card will read in the Galeri (WebCauseCard, as it is), drawn from what is typed: title, photos, goal,
// place and days left, under its category. A picture only (inert): nothing in it opens or takes focus. Loaded only for the
// web version (next/dynamic in PrototypeCreateCauseScreen), and shown only on a computer (data-web-only).
import type { ReactNode } from "react";
import { WebCauseCard } from "@/components/web/WebCauseParts";
import type { PrototypeCause } from "@/lib/prototype-causes";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import styles from "./WebCreatePreview.module.css";

export type WebCreatePreviewProps = {
  /** "Preview · how donors will see it", in the reader's language. */
  eyebrow: string;
  /** The typed title, or the form's placeholder for it. */
  title: string;
  /** The category's name in the reader's language, and its drawing. */
  category: string;
  categoryArt: ReactNode;
  /** Photo URLs, the main banner first. */
  photos: string[];
  /** The goal in cents, 0 while none is valid. */
  goalCents: number;
  daysLeft?: number;
  organizer: string;
  /** The organizer's wallet, once the session names it: their rating shows as it will on the cause's card. */
  wallet: string | null;
  place: string;
};

export default function WebCreatePreview({ eyebrow, title, category, categoryArt, photos, goalCents, daysLeft, organizer, wallet, place }: WebCreatePreviewProps) {
  const rating = usePublicOrganizerRatings([wallet]).get(wallet ?? "");
  // A cause on its first day: nothing raised, no donors yet, taking gifts.
  const cause: PrototypeCause = { id: "preview", title, category, organizer, organizerRating: rating?.figure, organizerRatingCount: rating?.count, organizerRatingUnread: !rating, place, image: photos[0], photos, raised: 0,
    target: goalCents, donors: 0, daysLeft, organizerFeeBps: 0, status: "Funding",
    pick: { createdAt: "0", now: "0", goal: "0", total: "0", netTotal: "0", recentDonorCount: null } };
  return <aside className={styles.panel} data-web-only="" aria-label={eyebrow}>
    <div className={styles.stage}>
      <p className={styles.eyebrow}>{eyebrow}</p>
      <p className={styles.category}><span aria-hidden="true">{categoryArt}</span>{category}</p>
      {/* A new set of photos starts its story again, at the main banner. */}
      <div className={styles.card} inert><WebCauseCard key={photos.join(" ")} cause={cause} /></div>
    </div>
  </aside>;
}
