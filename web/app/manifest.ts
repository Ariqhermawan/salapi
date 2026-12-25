import type { MetadataRoute } from "next";
import { THEME_COLOR } from "@/lib/ui/theme";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Salapi, crypto-invisible fintech",
    short_name: "Salapi",
    description:
      "Community money on Stellar Testnet. Give with proof and send by username. No real money.",
    start_url: "/app",
    display: "standalone",
    orientation: "portrait",
    // The start screen's colour until the app's first paint: the page's own Light ground. A dark navy flashed to white.
    background_color: THEME_COLOR.light,
    // Android paints the installed app's navigation bar with this; pages set the status bar per theme (app/layout.tsx).
    // One colour only, so Light's canvas (owner, 11 Dec 2026): in Dark the bar stays light under the app.
    theme_color: THEME_COLOR.light,
    categories: ["finance"],
    icons: [
      // PNG raster icons first — most Android launchers prefer these over
      // SVG when installing a PWA to the home screen. Without these the
      // installed icon falls back to a generic "S" placeholder generated
      // from the manifest's short_name. Sourced from Salapi-Logo-Kit/
      // (the canonical Sampan mark on the indigo gradient tile).
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-1024.png", sizes: "1024x1024", type: "image/png", purpose: "any" },
      // Maskable variants — the same bitmap, declared maskable so
      // Android can crop the safe zone instead of stamping its own
      // background behind a transparent SVG.
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      // SVG fallback for browsers that prefer it (e.g. desktop install).
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
