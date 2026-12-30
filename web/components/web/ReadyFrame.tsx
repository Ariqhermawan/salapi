"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
import { useFeeStoryArt } from "@/components/cause/DonorFeeInfo";
import { useSendingArt } from "@/components/wallet/SendingMark";
import { READY_EVENT } from "@/lib/ready-path";
import type { ReadyWindow } from "@/lib/ui/ready-frame";

/** In the waiting frame (lib/ui/ready-frame.ts): tells the page around it how to send this frame to a donation, once the
 *  Donate screens' code is asked for. Nothing to see. Opened as a page of its own it goes to Donate. */
export default function ReadyFrame() {
  const router = useRouter();
  useSendingArt();
  useFeeStoryArt();
  useEffect(() => {
    if (window.parent === window) { router.replace("/causes"); return; }
    loadDonateScreen("v3-");
    loadDonateScreen("v5-");
    const own = window as ReadyWindow;
    own.salapiGo = path => router.replace(path);
    // The whole page, its reads too, as the phone's popup fetches Donate (components/CausePeek.tsx); lib/ui/useNewReads.ts keeps it honest.
    own.salapiAhead = path => router.prefetch(path, { kind: "full" } as unknown as Parameters<typeof router.prefetch>[1]);
    window.parent.dispatchEvent(new Event(READY_EVENT));
  }, [router]);
  return null;
}
