"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import entry from "@/components/screens/EntryFlow.module.css";
import stage from "@/components/screens/SignInPreview.module.css";

/** Loaded with the card: a phone without the web version's cookie never fetches it. */
const WebSignInStage = dynamic(() => import("@/components/web/WebSignInStage"));

/** The steps right after a sign-in (Choose a username, How did you hear) on a computer: Sign in's own card on Sign in's
 *  own stage, so the window stays one place instead of dropping to a phone column in the middle of it (22 Dec 2026).
 *  Drawn where the web layout is on screen (useWebLayoutShown); the phone screen is what goes inside. */
export default function WebEntryCard({ children }: { children: ReactNode }) {
  return <div className={`${stage.web} ${entry.webEntry}`} data-web-wide="" data-one-page="" data-testid="web-entry">
    <WebSignInStage />
    <div className={`${stage.webCard} ${entry.webEntryCard}`}>{children}</div>
  </div>;
}
