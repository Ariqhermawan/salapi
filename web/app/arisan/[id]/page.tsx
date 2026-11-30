import ArisanRoomScreen from "@/components/screens/ArisanRoomScreen";

export const metadata = { title: "Arisan Room · Salapi" };

// Next 16: route segment params arrive as a Promise; await before use.
export default async function ArisanRoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ location?: string | string[]; contract?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const roomId = Number(id);
  return <ArisanRoomScreen roomId={Number.isFinite(roomId) ? roomId : 0} contractId={typeof query.contract === "string" ? query.contract : undefined} locationSetupPending={query.location === "needs-setup"} />;
}
