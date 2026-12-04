"use client";

import { useEffect } from "react";
import { watchThemeRoot } from "@/lib/ui/theme";

/** Holds <html> on the look chosen in You › Appearance for the life of the app (lib/ui/theme.ts): Device follows the
 *  phone live on every screen, another tab's pick carries over, and a server re-render never leaves the other theme
 *  on. The first paint is already right: the boot script in app/layout.tsx set it. */
export default function ThemeController() {
  useEffect(() => watchThemeRoot(), []);
  return null;
}
