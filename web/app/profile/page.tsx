import { redirect } from "next/navigation";

/** The tab at /you is named Profile (Ariq, 17 Dec 2026), so /profile opens it too. /you stays the address. */
export default function ProfileAliasPage() {
  redirect("/you");
}
