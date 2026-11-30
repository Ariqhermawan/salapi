"use client";

import { useLayoutEffect } from "react";

/** Salapi v4.2 ships in Light mode at every viewport size. */
export default function ResponsiveFrameTheme() {
  useLayoutEffect(() => {
    const frame = document.querySelector<HTMLElement>(".sl-app-frame-preview");
    if (!frame) return;
    const parentFrame = window.frameElement;
    const landingEmbed = parentFrame?.tagName === "IFRAME" && parentFrame.classList.contains("live-app");
    if (landingEmbed) document.documentElement.dataset.landingEmbed = "true";
    frame.setAttribute("data-theme", "light");
    return () => {
      if (landingEmbed) delete document.documentElement.dataset.landingEmbed;
    };
  }, []);
  return null;
}
