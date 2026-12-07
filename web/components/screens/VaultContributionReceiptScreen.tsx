"use client";

import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { VaultContributionReceipt, VaultReceiptMissing } from "@/components/VaultParts";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";

/** `amountStroops` is the contribution in the vault's own units (stroops for XLM, units for USDC), named by `asset`. */
type Receipt = { hash: string; link: string; amountStroops: string; asset?: "XLM" | "USDC";
  /** The ledger close, in seconds: an XLM receipt's dollars at its time for a viewer whose money is USDC. */
  time?: number | null };

/** `/vault/success/:id`: the same success receipt the contribute flow ends on. */
export default function VaultContributionReceiptScreen({ receipt, unavailable, vaultBalanceStroops, from }: {
  receipt: Receipt | null; unavailable: boolean; vaultBalanceStroops: string | null; from?: string;
}) {
  const router = useRouter();
  const exitFlow = useExitFlow();
  const copy = disasterVaultCopy(useT().locale);
  if (!receipt) return <VaultReceiptMissing
    title={unavailable ? copy("Receipt unavailable") : copy("Receipt not found")}
    line={unavailable ? copy("The Testnet receipt could not be read right now. Try again in a moment.") : copy("This link may be old, or the contribution was made from another wallet.")}
    action={copy("Open the vault")} onAction={() => router.replace("/vault")} />;
  // Done collapses the receipt into the vault (or the screen that opened Contribute), popping back when it is there.
  return <VaultContributionReceipt hash={receipt.hash} link={receipt.link} amountStroops={receipt.amountStroops} asset={receipt.asset} time={receipt.time ?? null}
    vaultBalanceStroops={vaultBalanceStroops} onDone={() => exitFlow(FLOW_EXITS.vault(from ?? "/vault?tab=activity"), { refresh: true })} />;
}
