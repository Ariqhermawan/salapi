import { redirect } from "next/navigation";

/** The source's address of wallet setup. It opens `/wallet/setup` and keeps `next`. */
export default async function WalletSetupAliasPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  redirect(typeof next === "string" ? `/wallet/setup?next=${encodeURIComponent(next)}` : "/wallet/setup");
}
