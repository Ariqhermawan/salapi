import type { Locale } from "./config";

/** What a person's photo and name say to a screen reader: a tap opens that person's public profile. */
const COPY: Record<Locale, string> = {
  en: "Open {name}'s profile",
  tl: "Buksan ang profile ni {name}",
  id: "Buka profil {name}",
  vi: "Mở hồ sơ của {name}",
};

export const openProfileCopy = (locale: Locale, name: string) => COPY[locale].replace("{name}", () => name);
