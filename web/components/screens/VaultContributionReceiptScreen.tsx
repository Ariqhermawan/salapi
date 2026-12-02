"use client";

import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { VaultContributionReceipt, VaultReceiptMissing } from "@/components/VaultParts";

type Receipt = { hash: string; link: string; amountStroops: string };

/** `/vault/success/:id`: the same success receipt the contribute flow ends on. */
export default function VaultContributionReceiptScreen({ receipt, unavailable, vaultBalanceStroops, from }: {
  receipt: Receipt | null; unavailable: boolean; vaultBalanceStroops: string | null; from?: string;
}) {
  const router = useRouter();
  const copy = disasterVaultCopy(useT().locale);
  if (!receipt) return <VaultReceiptMissing
    title={unavailable ? copy("Receipt unavailable") : copy("Receipt not found")}
    line={unavailable ? copy("The Testnet receipt could not be read right now. Try again in a moment.") : copy("This link may be old, or the contribution was made from another wallet.")}
    action={copy("Open the vault")} onAction={() => router.replace("/vault")} />;
  return <VaultContributionReceipt hash={receipt.hash} link={receipt.link} amountStroops={receipt.amountStroops}
    vaultBalanceStroops={vaultBalanceStroops} onDone={() => router.replace(from ?? "/vault?tab=activity")} />;
}
