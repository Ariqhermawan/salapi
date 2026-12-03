import OrganizerLoading from "@/components/route-loading/OrganizerLoading";

// The organizer page waits for the username to resolve on Stellar (or to prove unregistered); meanwhile its header
// and @handle are drawn and the figures and causes shimmer.
export default function Loading() {
  return <OrganizerLoading />;
}
