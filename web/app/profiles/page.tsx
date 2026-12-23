import { redirect } from "next/navigation";
import { VAULT_HIDDEN } from "@/lib/vault-key";

export default async function ProfilesAliasPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  redirect(type === "ngo" && !VAULT_HIDDEN ? "/vault?cat=all" : "/causes");
}
