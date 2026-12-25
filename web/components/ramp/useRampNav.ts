"use client";

import { useRouter } from "next/navigation";
import type { RampKind } from "@/lib/ramp";
import { comeBack, comeBackPath } from "@/lib/ui/come-back";
import { useGoBack } from "@/lib/ui/useGoBack";
import type { RampChoice } from "./RampParts";

/** A choice takes the button away that was tapped: what stands there next takes the focus, also on USDC's own screens. */
let chosen = false;
export function wasChosen() { const now = chosen; chosen = false; return now; }

/** Ways through Add money and Withdraw. As before, a choice is no step of its own: every screen of a flow replaces the one
 *  before it, so the browser's Back leaves for the screen the flow was opened from. */
export function useRampNav(kind: RampKind, next?: string, need?: string) {
  const router = useRouter(), goBack = useGoBack("/");
  const back = comeBackPath(next) ?? undefined, root = kind === "deposit" ? "/topup" : "/withdraw";
  const at = (choice: RampChoice | null) => {
    const query = new URLSearchParams({ ...(choice ? { cur: choice.toLowerCase() } : {}), ...(back ? { next: back } : {}), ...(need ? { need } : {}) }).toString();
    return query ? `${root}?${query}` : root;
  };
  const choose = (choice: RampChoice | null) => { chosen = true; router.replace(at(choice)); };
  const leave = () => kind === "deposit" ? comeBack(router, "topup", back, "/") : goBack();
  return { next: back, at, choose, toList: () => choose(null), leave,
    /** The list from USDC's own screens. On a computer "no choice" is the person's own currency (useWebRampNav), so it is named. */
    list: () => { const to = at(null); chosen = true; router.replace(`${to}${to.includes("?") ? "&" : "?"}cur=list`); },
    /** Where an order ends: the screen that asked for the money, else Home. Never one step back. */
    home: () => back && kind === "deposit" ? leave() : router.replace(back ?? "/app") };
}
