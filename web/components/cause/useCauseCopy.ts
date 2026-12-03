"use client";

import { useMemo } from "react";
import { useT } from "@/components/I18nProvider";
import { causeCopy } from "@/lib/i18n/cause-v42";

/** The cause page and donate flow's words in the app language (EN/TL/ID/VI). */
export function useCauseCopy() {
  const { locale } = useT();
  return useMemo(() => causeCopy(locale), [locale]);
}

export function useCauseLocale() {
  return useT().locale;
}
