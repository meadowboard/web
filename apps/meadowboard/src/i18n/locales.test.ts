import { describe, expect, it } from 'vite-plus/test';
import { negotiateLocale } from './locales.ts';

describe('negotiateLocale', () => {
  it.each([
    { requested: ['cs-CZ', 'en'], expected: 'cs' },
    { requested: ['de-AT'], expected: 'de' },
    { requested: ['fr-FR', 'de'], expected: 'de' },
    { requested: ['fr-FR'], expected: 'en' },
    { requested: [], expected: 'en' },
    { requested: ['EN-gb'], expected: 'en' },
    { requested: ['en-XA'], expected: 'en-XA' },
    { requested: ['not a locale'], expected: 'en' },
  ])('picks $expected for $requested', ({ requested, expected }) => {
    expect(negotiateLocale(requested)).toBe(expected);
  });
});
