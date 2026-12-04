"use client";

import { useEffect, type ReactNode } from "react";
import type { ThemeChoice } from "@/lib/ui/theme";
import { ThemeChoiceProvider, watchThemeRoot } from "@/lib/ui/theme-store";

/** Holds <html> on the look chosen in You › Appearance for the life of the app (lib/ui/theme-store.ts): Device follows
 *  the phone live on every screen, another tab's pick carries over, and a server re-render never leaves the other
 *  theme on. The first paint is already right: the boot script in app/layout.tsx set it. It also hands the cookie's
 *  choice to the screens that name it, so their server HTML agrees with the browser. */
export default function ThemeController({ choice, children }: { choice: ThemeChoice; children?: ReactNode }) {
  useEffect(() => watchThemeRoot(), []);
  return <ThemeChoiceProvider choice={choice}>{children}</ThemeChoiceProvider>;
}
