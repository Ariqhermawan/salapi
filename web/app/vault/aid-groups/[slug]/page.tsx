import { notFound } from "next/navigation";
import AidGroupScreen from "@/components/vault/AidGroupScreen";
import { aidGroup } from "@/lib/disaster-showcase";

export const metadata = { title: "Aid group · Salapi" };

/** An aid group shown with an illustrated disaster (row I, lib/disaster-showcase.ts); any other slug is not found. */
export default async function AidGroupPage({ params }: { params: Promise<{ slug: string }> }) {
  const group = aidGroup((await params).slug);
  if (!group) notFound();
  return <AidGroupScreen slug={group.slug} />;
}
