import { parse } from '@formatjs/icu-messageformat-parser';
import { describe, expect, it } from 'vite-plus/test';
import { catalogues, loadMessages } from './catalog.ts';

describe('message catalogues', () => {
  it('has an English catalogue', () => {
    expect(Object.keys(catalogues.en ?? {}).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(catalogues))('%s parses as ICU MessageFormat', (_locale, messages) => {
    for (const [key, message] of Object.entries(messages)) {
      expect(() => parse(message), key).not.toThrow();
    }
  });

  it.each(Object.entries(catalogues).filter(([locale]) => locale !== 'en'))(
    '%s has no keys that English lacks',
    (_locale, messages) => {
      const english = new Set(Object.keys(catalogues.en ?? {}));
      expect(Object.keys(messages).filter((key) => !english.has(key))).toEqual([]);
    },
  );

  it('falls back to English for untranslated keys', async () => {
    const messages = await loadMessages('cs');
    expect(Object.keys(messages)).toEqual(expect.arrayContaining(Object.keys(catalogues.en ?? {})));
  });

  it('pseudo-localises every English message', async () => {
    const messages = await loadMessages('en-XA');
    for (const message of Object.values(messages)) {
      expect(message.startsWith('⟦')).toBe(true);
    }
  });
});
