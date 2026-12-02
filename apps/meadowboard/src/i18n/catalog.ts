import { PSEUDO_LOCALE, SOURCE_LOCALE, type AppLocale } from './locales.ts';

export type Messages = Record<string, string>;

const files = import.meta.glob<Messages>('../../../../locales/*/*.json', {
  eager: true,
  import: 'default',
});

/** Every catalogue in `locales/`, keyed by locale, with all namespaces merged. */
export const catalogues: Record<string, Messages> = {};
for (const [path, messages] of Object.entries(files)) {
  const locale = path.split('/').at(-2);
  if (!locale) continue;
  catalogues[locale] = { ...catalogues[locale], ...messages };
}

/** Messages for a locale, falling back to English for keys that are not translated yet. */
export async function loadMessages(locale: AppLocale): Promise<Messages> {
  const source = catalogues[SOURCE_LOCALE] ?? {};
  if (locale === PSEUDO_LOCALE) {
    const { pseudoLocalize } = await import('./pseudo.ts');
    return Object.fromEntries(
      Object.entries(source).map(([key, message]) => [key, pseudoLocalize(message)]),
    );
  }
  return { ...source, ...catalogues[locale] };
}
