import CauseMissing from "@/components/CauseMissing";

export const metadata = { title: "Cause not found · Salapi" };

/** Every `notFound()` under /cause/<id> (an unknown v1/v2 id, a link that points at no cause) lands here. */
export default function CauseNotFound() {
  return <CauseMissing />;
}
