"use client";

import { useLayoutEffect } from "react";

/** Salapi v4.2 ships in Light mode at every viewport size. */
export default function ResponsiveFrameTheme() {
  useLayoutEffect(() => {
    const frame = document.querySelector<HTMLElement>(".sl-app-frame-preview");
    if (!frame) return;
    const parentFrame = window.frameElement;
    const landingEmbed = parentFrame?.tagName === "IFRAME" && parentFrame.classList.contains("live-app");
    frame.setAttribute("data-theme", "light");
    if (!landingEmbed) return;

    // The desktop handset is also 390px wide inside the iframe.
    const desktop = window.parent.matchMedia("(min-width: 640px)");
    const root = document.documentElement;
    const updateEmbed = () => {
      root.dataset.landingEmbed = desktop.matches ? "framed" : "fullscreen";
    };
    updateEmbed();
    desktop.addEventListener("change", updateEmbed);
    return () => {
      desktop.removeEventListener("change", updateEmbed);
      delete root.dataset.landingEmbed;
    };
  }, []);
  return null;
}
