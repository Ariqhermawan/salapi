import { notFound, redirect } from "next/navigation";
import { isLocalPreview } from "@/lib/local-preview";
import { parseCauseV1Id, type CauseV1DetailQuery } from "@/lib/cause-v1-route";

export const dynamic = "force-dynamic";

export default async function CauseV2Page({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<CauseV1DetailQuery>;
}) {
  const { id } = await params;
  if (isLocalPreview || parseCauseV1Id(id) === null) notFound();
  const query = await searchParams;
  const tab = query.tab === "proof" ? "?tab=proof" : "";
  redirect(`/cause/v2-${id}${tab}`);
}
