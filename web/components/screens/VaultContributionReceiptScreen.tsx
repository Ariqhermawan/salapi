"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { VaultContributionReceipt, VaultReceiptMissing } from "@/components/VaultParts";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { disasterV4State } from "@/app/disaster-v4-actions";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { VAULT_HIDDEN, type VaultKey } from "@/lib/vault-key";

/** `amountStroops` is the contribution in the vault's own units (stroops for XLM, units for USDC), named by `asset`. */
type Receipt = { hash: string; link: string; amountStroops: string; asset?: "XLM" | "USDC";
  /** The vault the contribution went to: its pool is the balance shown, read again while the receipt is open. */
  vaultKey?: VaultKey;
  /** The ledger close, in seconds: an XLM receipt's dollars at its time for a viewer whose money is USDC. */
  time?: number | null };

/** `/vault/success/:id`: the same success receipt the contribute flow ends on. While the Vault is hidden it still opens for
 *  the wallet that gave, and leads to Activity instead of the Vault. */
export default function VaultContributionReceiptScreen({ receipt, unavailable, vaultBalanceStroops, from }: {
  receipt: Receipt | null; unavailable: boolean; vaultBalanceStroops: string | null; from?: string;
}) {
  const router = useRouter();
  const exitFlow = useExitFlow();
  const copy = disasterVaultCopy(useT().locale);
  // Board J1 (owner, 13 Dec 2026): the vault's balance moves while the receipt is read. Every confirmed gift moves the
  // landing's snapshot row; followed over Supabase Realtime as the Vault tab does, the pool is read again and rolls.
  const [balance, setBalance] = useState(vaultBalanceStroops);
  const vaultKey = receipt?.vaultKey;
  useEffect(() => {
    if (VAULT_HIDDEN || !vaultKey || !supabaseConfigured()) return;
    const supabase = createSupabaseBrowser();
    const channel = supabase.channel("vault-receipt-pool")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }, () => {
        // A failed read keeps the figure it has: the receipt never drops a balance it already showed.
        void disasterV4State(vaultKey).then(next => { if (next.ok) setBalance(next.status.balance); }, () => {});
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [vaultKey]);
  if (!receipt) return <VaultReceiptMissing
    title={unavailable ? copy("Receipt unavailable") : copy("Receipt not found")}
    line={unavailable ? copy("The Testnet receipt could not be read right now. Try again in a moment.") : copy("This link may be old, or the contribution was made from another wallet.")}
    action={copy(VAULT_HIDDEN ? "Open Activity" : "Open the vault")} onAction={() => router.replace(VAULT_HIDDEN ? "/activity" : "/vault")} />;
  // Done collapses the receipt into the vault (or the screen that opened Contribute), popping back when it is there.
  return <VaultContributionReceipt hash={receipt.hash} link={receipt.link} amountStroops={receipt.amountStroops} asset={receipt.asset} time={receipt.time ?? null}
    vaultBalanceStroops={balance} vaultHidden={VAULT_HIDDEN} onDone={() => exitFlow(FLOW_EXITS.vault(VAULT_HIDDEN ? "/activity" : from ?? "/vault?tab=activity"), { refresh: true })} />;
}
