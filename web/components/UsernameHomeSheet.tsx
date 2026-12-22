"use client";

import { useRef } from "react";
import { CauseSheet } from "@/components/cause/CauseParts";
import { useT } from "@/components/I18nProvider";
import type { UsernameHomeSheetProps } from "@/components/UsernameOnHome";
import UsernameOnboarding from "@/components/UsernameOnboarding";
import { entryCopy } from "@/lib/i18n/home-entry";
import { invalidateCached, PRIVATE_KEYS, writeCached } from "@/lib/ui/private-cache";

/** Home's "Choose a username" (components/UsernameOnHome.tsx decides when): the claim form Donate opens in the same
 *  sheet, from the bottom on a phone and a card in the middle of the web version. */
export default function UsernameHomeSheet({ open, owner, onClose }: UsernameHomeSheetProps) {
  const { locale } = useT();
  // While a claim is being written none of the sheet's own ways out closes it (leaving Home still does).
  const busy = useRef(false);
  const close = () => { if (!busy.current) onClose(); };
  const claimed = (handle: string) => {
    // Home greets by the new name at once: kept where its own read keeps it, then read again behind (app/page.tsx).
    writeCached(owner, PRIVATE_KEYS.homeHandle, { ownerId: owner, handle });
    invalidateCached(key => key === PRIVATE_KEYS.homeWallet);
    onClose();
  };
  return <CauseSheet open={open} onClose={close} title={entryCopy(locale, "Choose a username")} closeLabel={entryCopy(locale, "Close")}>
    <UsernameOnboarding sheet={{ unnamed: owner, onClaimed: claimed, onCancel: close, onBusy: value => { busy.current = value; } }} />
  </CauseSheet>;
}
