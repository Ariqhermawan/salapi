"use client";

import { useLayoutEffect } from "react";

/** The landing page embeds the app in an iframe (`iframe.live-app`): inside its desktop handset the app draws the
 *  handset's status bar, home indicator and lifted tab bar; full screen on a phone it draws none. The look itself is
 *  the person's choice on <html> (lib/ui/theme.ts), the same inside the handset as anywhere else. */
export default function ResponsiveFrameTheme() {
  useLayoutEffect(() => {
    const parentFrame = window.frameElement;
    const landingEmbed = parentFrame?.tagName === "IFRAME" && parentFrame.classList.contains("live-app");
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
