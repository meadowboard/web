import { parse } from '@formatjs/icu-messageformat-parser';
import { describe, expect, it } from 'vite-plus/test';
import { catalogues, loadMessages } from './catalog.ts';

const sources = import.meta.glob<string>('../../../../locales/*/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
});

describe('message catalogues', () => {
  it('has an English catalogue', () => {
    expect(Object.keys(catalogues.en ?? {}).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(catalogues))('%s parses as ICU MessageFormat', (_locale, messages) => {
    for (const [key, message] of Object.entries(messages)) {
      expect(() => parse(message), key).not.toThrow();
    }
  });

  // JSON.parse keeps the last of two equal keys, so a repeated one is lost without a word.
  it.each(Object.entries(sources))('%s names each key once', (_path, source) => {
    const keys = [...source.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((match) => match[1]);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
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
