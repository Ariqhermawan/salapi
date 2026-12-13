import TipLoading from "@/components/route-loading/TipLoading";

// The organizer page's own loading frame wraps this folder too; the tip page draws its own instead.
export default function Loading() {
  return <TipLoading />;
}
