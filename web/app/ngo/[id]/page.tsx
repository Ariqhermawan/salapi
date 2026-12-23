import { notFound, redirect } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import DisasterRecipientScreen from "@/components/screens/DisasterRecipientScreen";
import { isLocalPreview } from "@/lib/local-preview";
import { vaultAccess } from "@/lib/server/vaultViewer";
import { LEGACY_VAULT_KEY, VAULT_HIDDEN_HOME } from "@/lib/vault-key";

export const metadata = { title: "NGO profile · Salapi" };

export default async function NgoProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (await vaultAccess() !== "open") redirect(VAULT_HIDDEN_HOME);
  if (StrKey.isValidEd25519PublicKey(id)) return <DisasterRecipientScreen address={id} vaultKey={LEGACY_VAULT_KEY} />;
  if (!isLocalPreview) notFound();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(id)) notFound();
  return <DisasterRecipientScreen slug={id} vaultKey={LEGACY_VAULT_KEY} />;
}
