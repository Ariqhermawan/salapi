"use client";

// Share of a plain transfer receipt (Send success, its link and an Activity receipt): the poster sheet the gift
// receipts use (ReceiptPosterSheet), with the transfer poster, the words "You sent $10.00 to @imam on Salapi" and
// the sender's own invite link, or the app's address when they have none. No receipt page is linked, and no wallet
// address or transaction hash is drawn, written or linked (lib/transfer-share.ts).
import { useEffect, useState } from "react";
import { ownInviteCode } from "@/app/referral-actions";
import { useT } from "@/components/I18nProvider";
import ReceiptPosterSheet from "@/components/screens/ReceiptPosterSheet";
import { useToast } from "@/components/screens/AccountKit";
import { drawTransferPoster } from "@/lib/transfer-poster";
import { TRANSFER_POSTER_NETWORK, transferPosterDate, transferShareLink, transferShareWords } from "@/lib/transfer-share";

const INVITE_WAIT_MS = 6000;

export default function TransferShareSheet({ open, onClose, direction, amount, name, photoUrl, at }: {
  open: boolean;
  onClose: () => void;
  direction: "sent" | "received";
  /** The amount as the receipt shows it. */
  amount: string;
  /** The other person's @username; anything else is left out of the poster and the words. */
  name: string | null;
  /** Only the photo the receipt already shows (the owner's consent); otherwise the initials are drawn. */
  photoUrl: string | null;
  at: string | number;
}) {
  const { locale } = useT();
  const [toast, showToast] = useToast();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!open || link !== null) return;
    let live = true;
    // Read only, once: the sender's own invite code. A slow or failed read falls back to the app's address.
    const timeout = new Promise<null>(resolve => window.setTimeout(() => resolve(null), INVITE_WAIT_MS));
    void Promise.race([ownInviteCode().catch(() => null), timeout]).then(code => { if (live) setLink(transferShareLink(code)); });
    return () => { live = false; };
  }, [open, link]);

  const words = transferShareWords(locale, { direction, amount, name });
  const date = transferPosterDate(at, locale);
  return <>
    <ReceiptPosterSheet open={open} onClose={onClose} onToast={showToast} link={link} message={words.message}
      fileName={`salapi-${direction === "sent" ? "sent" : "received"}.png`}
      poster={() => drawTransferPoster({ headline: words.headline, date, network: TRANSFER_POSTER_NETWORK, initials: words.initials,
        photoUrl: words.name ? photoUrl : null, layout: "story" })} />
    {toast}
  </>;
}
