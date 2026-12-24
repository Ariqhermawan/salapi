"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { checkWalletUsdcWithdrawal } from "@/app/usdc-wallet-actions";
import { keptWithdrawal } from "@/lib/ui/kept-withdrawal";

/** Withdraw opens on the person's own currency, or on the list of them. A USDC withdrawal nobody knows the result of yet,
 *  from this device or another one, comes first: its own screen says so and checks it. */
export default function FindUnresolvedWithdrawal() {
  const router = useRouter();
  useEffect(() => {
    let here = true;
    const lead = () => { if (here) router.replace("/withdraw?cur=usdc"); };
    if (keptWithdrawal()) lead();
    // Without an answer nothing is said here; the server still refuses a second one.
    else void checkWalletUsdcWithdrawal().then(found => { if (found && !found.ok && "pending" in found) lead(); }).catch(() => {});
    return () => { here = false; };
  }, [router]);
  return null;
}
