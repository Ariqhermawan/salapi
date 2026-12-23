"use client";

import { useRef } from "react";
import { CauseSheet } from "@/components/cause/CauseParts";
import { useT } from "@/components/I18nProvider";
import type { UsernameHomeSheetProps } from "@/components/UsernameOnHome";
import UsernameAtWork from "@/components/UsernameAtWork";
import UsernameOnboarding from "@/components/UsernameOnboarding";
import { entryCopy } from "@/lib/i18n/home-entry";
import { atWorkCopy } from "@/lib/i18n/username-at-work";
import { invalidateCached, PRIVATE_KEYS, writeCached } from "@/lib/ui/private-cache";

/** Home's "Choose your username" (components/UsernameOnHome.tsx decides when): the claim Donate opens in the same sheet,
 *  drawn by components/UsernameAtWork.tsx, from the bottom on a phone and a card in the middle of the web version. A claim
 *  leaves it open to say so; Done, or any other way out, closes it. */
export default function UsernameHomeSheet({ open, owner, onClose }: UsernameHomeSheetProps) {
  const { locale } = useT();
  // While a claim is being written none of the sheet's own ways out closes it (leaving Home still does).
  const busy = useRef(false);
  const close = () => { if (!busy.current) onClose(); };
  const claimed = (handle: string) => {
    // Home greets by the new name at once: kept where its own read keeps it, then read again behind (app/page.tsx).
    writeCached(owner, PRIVATE_KEYS.homeHandle, { ownerId: owner, handle });
    invalidateCached(key => key === PRIVATE_KEYS.homeWallet);
  };
  return <CauseSheet open={open} onClose={close} title={atWorkCopy(locale, "Choose your username")} closeLabel={entryCopy(locale, "Close")} bare>
    <UsernameOnboarding sheet={{ unnamed: owner, onClaimed: claimed, onCancel: close, onBusy: value => { busy.current = value; }, Face: UsernameAtWork }} />
  </CauseSheet>;
}
