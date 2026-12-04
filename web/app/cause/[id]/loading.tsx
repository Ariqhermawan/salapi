import CauseDetailLoading from "@/components/route-loading/CauseDetailLoading";

// The whole cause page is its verified Stellar record (title, cover, figures), so the route has one fallback: the
// page's frame with shimmering blocks, shown at once while the server reads the record.
export default function Loading() {
  return <CauseDetailLoading />;
}
