"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import stage from "@/components/screens/SignInPreview.module.css";

/** Loaded with the card, so the phone never fetches the silk or reads the causes for it. */
const WebSignInStage = dynamic(() => import("@/components/web/WebSignInStage"));

/** The steps right after a sign-in (Choose a username, How did you hear) on a computer: Sign in's own card on Sign in's
 *  own stage, so the window stays one place instead of dropping to a phone column in the middle of it (22 Dec 2026).
 *  Drawn only where the web layout is on screen (useWebLayoutShown); the phone screen is what goes inside. */
export default function WebEntryCard({ children }: { children: ReactNode }) {
  return <div className={stage.web} data-web-wide="" data-one-page="" data-testid="web-entry">
    <WebSignInStage />
    <div className={stage.webCard}>{children}</div>
  </div>;
}
