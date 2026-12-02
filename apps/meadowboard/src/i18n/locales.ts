/** Locales with a message catalogue. English is the source language and the fallback. */
export const SOURCE_LOCALE = 'en';
export const SUPPORTED_LOCALES = ['en', 'cs', 'de'] as const;

/**
 * Pseudo-locale for testing: English messages with accented, expanded text in brackets.
 * Untranslated or truncated text stands out on screen and in automated checks.
 */
export const PSEUDO_LOCALE = 'en-XA';

export type AppLocale = (typeof SUPPORTED_LOCALES)[number] | typeof PSEUDO_LOCALE;

function canonical(tag: string): Intl.Locale | undefined {
  try {
    return new Intl.Locale(tag);
  } catch {
    return undefined;
  }
}

/** Picks the first requested locale we support, matching on the language subtag. */
export function negotiateLocale(requested: readonly string[]): AppLocale {
  for (const tag of requested) {
    const locale = canonical(tag);
    if (!locale) continue;
    if (locale.baseName === PSEUDO_LOCALE) return PSEUDO_LOCALE;
    const match = SUPPORTED_LOCALES.find((supported) => supported === locale.language);
    if (match) return match;
  }
  return SOURCE_LOCALE;
}

/** The locale whose CLDR data formats numbers, dates and lists. */
export function formattingLocale(locale: AppLocale): string {
  return locale === PSEUDO_LOCALE ? SOURCE_LOCALE : locale;
}
