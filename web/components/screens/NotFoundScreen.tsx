"use client";

import Link from "next/link";
import { useT } from "@/components/I18nProvider";
import { shellCopy } from "@/lib/i18n/app-shell";
import { EmptyState, accountKitStyles as kit } from "./AccountKit";

/** A path the app does not have. The source sends any unknown path Home (`<Route path="*">`); here the page says so
 *  in the person's language and offers Home in one tap, instead of Next's English default page. */
export default function NotFoundScreen() {
  const { locale } = useT();
  return <div className={kit.screen} data-testid="not-found" data-web-wide="" data-web-missing="" data-missing-drawing="">
    <EmptyState art="missing" headingLevel={1} title={shellCopy(locale, "This page doesn't exist")} line={shellCopy(locale, "Check the link, or go back to Home.")}>
      <Link className={`${kit.btn} ${kit.btnPrimary}`} href="/app">{shellCopy(locale, "Go to Home")}</Link>
    </EmptyState>
  </div>;
}
