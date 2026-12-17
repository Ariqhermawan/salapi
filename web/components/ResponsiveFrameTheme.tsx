"use client";

import { useLayoutEffect } from "react";

/** The landing page embeds the app in an iframe (`iframe.live-app`): inside its desktop handset the app draws the
 *  handset's status bar, home indicator and lifted tab bar; full screen on a phone it draws none. The look itself is
 *  the person's choice on <html> (lib/ui/theme.ts), the same inside the handset as anywhere else.
 *  A popup of the web version that runs a flow in a frame names itself on that frame (`data-web-popup`, e.g. the Vault's
 *  Contribute, components/web/WebContribute.tsx): the flow reads it on <html>, before its first paint, to keep the
 *  popup's own Close clear. */
export default function ResponsiveFrameTheme() {
  useLayoutEffect(() => {
    const parentFrame = window.frameElement;
    const popup = parentFrame?.tagName === "IFRAME" ? parentFrame.getAttribute("data-web-popup") : null;
    if (popup) {
      const root = document.documentElement;
      root.dataset.webPopup = popup;
      return () => { delete root.dataset.webPopup; };
    }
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
