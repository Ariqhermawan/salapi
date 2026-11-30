import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { causeV1DetailPath, parseCauseV1Id, type CauseV1DetailQuery } from "@/lib/cause-v1-route";

export const dynamic = "force-dynamic";

export default async function CauseV1Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<CauseV1DetailQuery> }) {
  const { id } = await params;
  if (isLocalPreview || parseCauseV1Id(id) === null) notFound();
  redirect(causeV1DetailPath(id, await searchParams));
}
