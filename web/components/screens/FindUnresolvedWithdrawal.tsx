"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { checkWalletUsdcWithdrawal } from "@/app/usdc-wallet-actions";
import { useT } from "@/components/I18nProvider";
import { OpenCard } from "@/components/ramp/RampParts";
import { rampCopy } from "@/lib/i18n/ramp";
import { keepWithdrawal, keptWithdrawal } from "@/lib/ui/kept-withdrawal";

/** A USDC withdrawal that was confirmed here or on another device and whose answer was never seen, as a card over the
 *  currencies. USDC's own screen says what became of it. It holds up nothing else: the server refuses only another one. */
export default function FindUnresolvedWithdrawal() {
  const router = useRouter(), c = rampCopy(useT().locale);
  const [found, setFound] = useState(false);
  useEffect(() => {
    const kept = keptWithdrawal();
    checkWalletUsdcWithdrawal(kept ?? undefined).then(answer => {
      // None, or the one kept here is another account's.
      if (!answer) { if (kept) keepWithdrawal(null); return; }
      // One that landed is told once without its number, so the screen it opens on asks by it.
      if ("intentId" in answer) keepWithdrawal(answer.intentId);
      setFound(true);
    }, () => setFound(!!kept));
  }, []);
  return found ? <OpenCard of="usdc" label="USDC" title={c("Your last USDC withdrawal")} onView={() => router.replace("/withdraw?cur=usdc")} /> : null;
}
