"use client";

import { useLayoutEffect } from "react";

/** Keep handset UI light while matching the prototype's dark desktop app frame. */
export default function ResponsiveFrameTheme() {
  useLayoutEffect(() => {
    const frame = document.querySelector<HTMLElement>(".sl-app-frame-preview");
    if (!frame) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const apply = () => frame.setAttribute("data-theme", desktop.matches ? "dark" : "light");
    apply();
    desktop.addEventListener("change", apply);
    return () => desktop.removeEventListener("change", apply);
  }, []);
  return null;
}
