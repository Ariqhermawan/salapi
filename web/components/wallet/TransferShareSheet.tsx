"use client";

// Share of a plain transfer receipt (Send success, its link and an Activity receipt): the poster sheet the gift
// receipts use (ReceiptPosterSheet), with the transfer poster, the words "You sent $10.00 to @imam on Salapi" and
// the sender's own invite link, or the app's address when they have none or inviting is hidden (REFERRAL_HIDDEN). No receipt page is linked, and no wallet
// address or transaction hash is drawn, written or linked (lib/transfer-share.ts).
// A tip the viewer gave (`tip`) shares the tip poster instead (owner pick A4, 14 Dec 2026): "I tipped @x $1.00", a
// thank-you that names no cause and "Tip @x too", linked to the organizer's profile.
import { useEffect, useState } from "react";
import { ownInviteCode } from "@/app/referral-actions";
import { useT } from "@/components/I18nProvider";
import ReceiptPosterSheet from "@/components/screens/ReceiptPosterSheet";
import { useToast } from "@/components/screens/AccountKit";
import { REFERRAL_HIDDEN } from "@/lib/referral";
import { drawTipPoster } from "@/lib/tip-poster";
import { drawTransferPoster } from "@/lib/transfer-poster";
import { SHARE_SITE, TRANSFER_POSTER_NETWORK, tipShareWords, transferPosterDate, transferShareLink, transferShareWords } from "@/lib/transfer-share";

const INVITE_WAIT_MS = 6000;

export default function TransferShareSheet({ open, onClose, direction, amount, name, photoUrl, at, tip = false }: {
  open: boolean;
  onClose: () => void;
  direction: "sent" | "received";
  /** The amount as the receipt shows it. */
  amount: string;
  /** The other person's @username; anything else is left out of the poster and the words. */
  name: string | null;
  /** Only the profile photo the receipt already shows; otherwise the initials are drawn. */
  photoUrl: string | null;
  at: string | number;
  /** A tip the viewer gave: the tip poster and the organizer's profile link. */
  tip?: boolean;
}) {
  const { locale } = useT();
  const [toast, showToast] = useToast();
  const tipWords = tip && direction === "sent" ? tipShareWords(locale, { amount, name }) : null;
  const tipped = tipWords !== null;
  const [invite, setInvite] = useState<string | null>(REFERRAL_HIDDEN ? SHARE_SITE : null);
  useEffect(() => {
    if (!open || invite !== null || tipped) return;
    let live = true;
    // Read only, once: the sender's own invite code. A slow or failed read falls back to the app's address.
    const timeout = new Promise<null>(resolve => window.setTimeout(() => resolve(null), INVITE_WAIT_MS));
    void Promise.race([ownInviteCode().catch(() => null), timeout]).then(code => { if (live) setInvite(transferShareLink(code)); });
    return () => { live = false; };
  }, [open, invite, tipped]);

  const words = transferShareWords(locale, { direction, amount, name });
  const date = transferPosterDate(at, locale);
  const poster = () => tipWords
    ? drawTipPoster({ headline: tipWords.headline, body: tipWords.body, action: tipWords.action, link: tipWords.link, network: TRANSFER_POSTER_NETWORK,
      initials: tipWords.initials, photoUrl })
    : drawTransferPoster({ headline: words.headline, date, network: TRANSFER_POSTER_NETWORK, initials: words.initials,
      photoUrl: words.name ? photoUrl : null, layout: "story" });
  return <>
    <ReceiptPosterSheet open={open} onClose={onClose} onToast={showToast} link={tipWords?.link ?? invite} message={tipWords?.message ?? words.message}
      fileName={tipWords ? "salapi-tip.png" : `salapi-${direction === "sent" ? "sent" : "received"}.png`} poster={poster} />
    {toast}
  </>;
}
