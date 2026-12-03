import CauseMissing from "@/components/CauseMissing";

export const metadata = { title: "Cause not found · Salapi" };

/** A donate link to a cause that does not exist says so, as the prototype's Donate step does. */
export default function DonateNotFound() {
  return <CauseMissing />;
}
