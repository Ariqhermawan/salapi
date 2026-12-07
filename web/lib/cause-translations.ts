import { LOCALES, type Locale } from "./i18n/config.ts";

/**
 * Machine translations of an organizer's own Cause v2 / v3 text (title and story) into the app's four languages,
 * made on the server from the text committed on Stellar (lib/server/causeTranslations.ts). The original stays the
 * record: a translation is shown only for the exact published text it was made from (its metadata hash), and a
 * viewer whose language is the cause's own language reads the original.
 *
 * This module is shared by the server (which writes and attaches translations) and the screens (which pick one), so
 * every value that arrives over the network is checked here again before it is shown.
 */

export type CauseTranslatedText = Readonly<{ title: string; summary: string; story?: string }>;
export type CauseSourceLanguage = Locale | "other";
export type CauseTranslations = Readonly<{ source: CauseSourceLanguage; texts: Readonly<Partial<Record<Locale, CauseTranslatedText>>> }>;

/** A translated title or story may run longer than the original (90 / 1,500 characters), never without bound. */
export const CAUSE_TRANSLATION_LIMITS = { title: 200, story: 4_000, summaryBytes: 280 } as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
// Control characters other than a line break, and the invisible bidi overrides that can disguise text.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/;

/**
 * The card summary of a translated story, cut the way the on-chain summary is cut from the original story: its first
 * 280 bytes of UTF-8, never half a character, trimmed.
 */
export function causeSummaryFromStory(story: string): string {
  const bytes = encoder.encode(story);
  if (bytes.length <= CAUSE_TRANSLATION_LIMITS.summaryBytes) return story.trim();
  return decoder.decode(bytes.subarray(0, CAUSE_TRANSLATION_LIMITS.summaryBytes)).replace(/�+$/u, "").trim();
}

function text(value: unknown, max: number, lines: boolean): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || HIDDEN.test(trimmed) || (!lines && trimmed.includes("\n"))) return null;
  return trimmed;
}

/** One language's translation, checked; `story` is kept only when asked for (the cause page), never on catalog cards. */
function translatedText(value: unknown, withStory: boolean): CauseTranslatedText | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const title = text(row.title, CAUSE_TRANSLATION_LIMITS.title, false);
  const summary = text(row.summary, CAUSE_TRANSLATION_LIMITS.summaryBytes, true);
  if (!title || !summary || encoder.encode(summary).length > CAUSE_TRANSLATION_LIMITS.summaryBytes) return null;
  if (!withStory) return { title, summary };
  const story = text(row.story, CAUSE_TRANSLATION_LIMITS.story, true);
  return story ? { title, summary, story } : { title, summary };
}

/**
 * A cause's translations as read from the server (or the database), checked: only the four app languages, each with a
 * valid title and summary. Null when nothing usable remains.
 */
export function parseCauseTranslations(value: unknown, { withStory = true } = {}): CauseTranslations | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const source = row.source;
  if (source !== "other" && !(LOCALES as readonly unknown[]).includes(source)) return null;
  if (!row.texts || typeof row.texts !== "object" || Array.isArray(row.texts)) return null;
  const given = row.texts as Record<string, unknown>;
  const texts: Partial<Record<Locale, CauseTranslatedText>> = {};
  for (const locale of LOCALES) {
    if (locale === source || !Object.hasOwn(given, locale)) continue;
    const translated = translatedText(given[locale], withStory);
    if (translated) texts[locale] = translated;
  }
  return Object.keys(texts).length ? { source: source as CauseSourceLanguage, texts } : null;
}

/**
 * The translation a viewer reading `locale` is shown, or null: no translations, the viewer reads the cause's own
 * language, or that language was not translated.
 */
export function causeTranslation(value: unknown, locale: string | undefined): CauseTranslatedText | null {
  if (!locale || !(LOCALES as readonly string[]).includes(locale)) return null;
  const translations = parseCauseTranslations(value);
  if (!translations || translations.source === locale) return null;
  return translations.texts[locale as Locale] ?? null;
}
