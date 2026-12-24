import { notFound, redirect } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import DisasterRecipientScreen from "@/components/screens/DisasterRecipientScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultAccess, vaultShown } from "@/lib/server/vaultViewer";
import { LEGACY_VAULT_KEY, partnerWalletPath, VAULT_HIDDEN_HOME } from "@/lib/vault-key";

export const metadata = { title: "NGO profile · Salapi" };

export default async function NgoProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const { partner } = await searchParams;
  const reference = typeof partner === "string" ? partner : null;
  const access = await vaultAccess({ partner: reference });
  if (access === "sign-in") redirect(`/signin?${new URLSearchParams({ next: partnerWalletPath(id, reference) })}`);
  if (access !== "open") redirect(VAULT_HIDDEN_HOME);
  if (StrKey.isValidEd25519PublicKey(id)) return <DisasterRecipientScreen address={id} vaultKey={LEGACY_VAULT_KEY} contribute={await vaultShown()} />;
  if (!isLocalPreview) notFound();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(id)) notFound();
  return <DisasterRecipientScreen slug={id} vaultKey={LEGACY_VAULT_KEY} contribute />;
}
