import { redirect } from "next/navigation";
import { ARISAN_CLOSED_HOME, arisanClosed } from "@/lib/arisan-availability";

export default async function ArisanRoomAliasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === "joined") redirect(arisanClosed ? ARISAN_CLOSED_HOME : "/arisan");
  redirect(`/arisan/${encodeURIComponent(id)}`);
}
