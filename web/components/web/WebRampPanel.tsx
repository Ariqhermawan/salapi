"use client";

// Add money and Withdraw with local money in the web version (components/ramp): the blue side whose card follows the
// amounts, and the currency chosen from the start.
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { COMPUTER, useWebLayoutShown, useWebView } from "@/components/WebView";
import { useRampNav } from "@/components/ramp/useRampNav";
import type { RampChoice } from "@/components/ramp/RampParts";
import { RAMP_PARTNER, rampCopy } from "@/lib/i18n/ramp";
import { webCopy } from "@/lib/i18n/web-version";
import type { RampCurrency, RampKind } from "@/lib/ramp";
import { rampCurrencyOrder, type RampLook } from "@/lib/ramp-view";
import WebMoneyPanel, { WebMoneyCover } from "./WebMoneyPanel";
import { WebSendSteps } from "./WebSendPreview";
import styles from "./WebMoneyPanel.module.css";

/**
 * `children` is what the card holds: the two amounts while typing, with the stages once an order runs, drawn by the same
 * parts as on a phone, where they stand in their own place. `step` marks the form's steps, `look` an order's; one that
 * ended without the money marks none. Nothing here says money moved: the order's own stages do.
 */
export default function WebRampPanel({ kind, step, look, children }: { kind: RampKind; step?: 1 | 2; look?: RampLook; children?: ReactNode }) {
  const { locale } = useT(), c = rampCopy(locale), web = useWebLayoutShown(), name = c(kind === "deposit" ? "Add money" : "Withdraw");
  if (!web) return <>{children}</>;
  const at = step ?? (look === "idle" ? 2 : look === "wait" || look === "done" ? 3 : null);
  const say = c(kind === "deposit" ? "Testnet simulation. No bank or e-wallet is charged. Only the Testnet USDC really moves." : "Testnet simulation. No bank or e-wallet is paid. Only the Testnet USDC really moves.");
  return <>
    {children ? <WebMoneyPanel title={webCopy(locale, look ? "Your order" : "Your order · updates as you type")} say={say}><div className={styles.order}>{children}</div></WebMoneyPanel>
      : <WebMoneyCover title={webCopy(locale, "Your order")} headline={name} line={c("through {partner}", { partner: RAMP_PARTNER })} say={say} />}
    {at ? <WebSendSteps step={at} names={["Amount", "Review", look === "wait" ? "In progress" : "Done"]} /> : null}
  </>;
}

/**
 * The ways through Add money and Withdraw (useRampNav). On a computer a currency is chosen from the start, the person's own
 * display currency where the partner has it, else dollars: the amount and Continue are there at once and the currencies wait
 * behind "Change" (owner, 25 Dec 2026). A phone lists them first, as before. A window that was a computer's when this opened
 * and is narrower now (made smaller, or zoomed) keeps the currency, so the amount and an open review stay.
 */
export function useWebRampNav(kind: RampKind, next: string | undefined, picked: RampCurrency | null, need?: string) {
  const nav = useRampNav(kind, next, need), web = useWebLayoutShown(), { currency: own } = useT();
  const listed = useSearchParams()?.get("cur") === "list", view = useWebView();
  const [shown, setShown] = useState(picked ?? rampCurrencyOrder(own)[0]), [listing, setListing] = useState(listed);
  const [wide] = useState(() => typeof window !== "undefined" && window.matchMedia(COMPUTER).matches);
  const choose = (choice: RampChoice | null) => { nav.choose(choice); if (choice && choice !== "USDC") { setShown(choice); setListing(false); } };
  if (!web && !(view && wide)) return { ...nav, web, choose, currency: picked, back: picked === null ? nav.leave : nav.toList };
  return { ...nav, web, choose, currency: listing ? null : shown,
    toList: () => { nav.toList(); setListing(true); },
    back: listing ? () => setListing(false) : nav.leave };
}
