"use client";

import { useParams } from "next/navigation";
import OrganizerProfileScreen from "@/components/screens/OrganizerProfileScreen";

/** An organizer page while the username is resolved on Stellar: the page itself in its loading state (`pending`), the
 *  @handle from the link drawn at once and every figure, the photo and the causes shimmering in their own places, so
 *  the page that replaces it only fills them in (owner, 13 Dec 2026). */
export default function OrganizerLoading() {
  const params = useParams<{ username?: string }>();
  const handle = typeof params?.username === "string" && /^[a-z0-9_]{3,32}$/i.test(params.username) ? params.username.toLowerCase() : "";
  return <OrganizerProfileScreen key={handle} handle={handle} address={null} pending />;
}
