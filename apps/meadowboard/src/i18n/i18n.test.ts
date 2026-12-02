import { describe, expect, it } from 'vite-plus/test';
import { createI18n } from './i18n.ts';

const messages = {
  greeting: 'Hello {name}',
  items: '{count, plural, one {# item} other {# items}}',
};

describe('createI18n', () => {
  it('formats ICU messages with values', () => {
    const i18n = createI18n({ locale: 'en', messages });

    expect(i18n.t('greeting', { name: 'Ada' })).toBe('Hello Ada');
    expect(i18n.t('items', { count: 1 })).toBe('1 item');
    expect(i18n.t('items', { count: 1200 })).toBe('1,200 items');
  });

  it('returns the key for a missing message so gaps are visible', () => {
    const i18n = createI18n({ locale: 'en', messages });
    expect(i18n.t('does.not.exist')).toBe('does.not.exist');
  });

  it('formats numbers, dates and lists for the locale', () => {
    const de = createI18n({ locale: 'de', messages });
    const date = new Date(Date.UTC(2026, 11, 2, 12));

    expect(de.n(1234.5)).toBe('1.234,5');
    expect(de.d(date, { dateStyle: 'long', timeZone: 'UTC' })).toBe('2. Dezember 2026');
    expect(de.list(['A', 'B', 'C'])).toBe('A, B und C');
  });

  it('uses English formatting rules for the pseudo-locale', () => {
    const pseudo = createI18n({ locale: 'en-XA', messages });
    expect(pseudo.n(1234.5)).toBe('1,234.5');
  });
});
