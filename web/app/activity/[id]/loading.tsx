"use client";

import { useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import ActivityReceiptLoading from "@/components/route-loading/ActivityReceiptLoading";
import TransferActivityDetail from "@/components/screens/TransferActivityDetail";
import { knownOwner, PRIVATE_KEYS, readCached } from "@/lib/ui/private-cache";
import { giftTip, walletActivityDetailHref, type WalletActivityResult } from "@/lib/wallet-activity";

/** The row Activity already holds for this receipt (the same server read, lib/server/walletActivity.ts), for the
 *  account this tab knows. A page load knows no account yet, so the server's HTML and the first render agree. */
function keptReceipt(id: string, tipId: string | null) {
  const owner = knownOwner();
  const kept = owner ? readCached<WalletActivityResult>(owner, PRIVATE_KEYS.activity)?.value : null;
  if (!kept?.ok || kept.ownerId !== owner) return null;
  const find = (one: string | null) => kept.items.find(item => walletActivityDetailHref(item) === `/activity/${one}`);
  const receipt = find(id);
  return receipt ? { receipt, tip: giftTip(tipId, receipt, find(tipId)), address: kept.address, identities: kept.identities ?? [] } : null;
}

// A receipt is its Stellar transaction, read on the server (currentWalletActivity). Opened from an Activity row, it is
// drawn at once from that row and the server's identical read takes its place; otherwise its frame shimmers meanwhile.
export default function Loading() {
  const { id } = useParams<{ id: string }>();
  const tip = useSearchParams().get("tip");
  const [kept] = useState(() => keptReceipt(id, tip));
  return kept ? <TransferActivityDetail receipt={kept.receipt} address={kept.address} identities={kept.identities} unavailable={false} tip={kept.tip} fromRow />
    // The web version waits in the card the receipt takes (globals.css); a phone sees a plain box round the same frame.
    : <div data-web-wide="" data-web-receipt=""><ActivityReceiptLoading /></div>;
}
