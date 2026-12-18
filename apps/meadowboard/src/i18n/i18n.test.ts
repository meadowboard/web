import { describe, expect, it } from 'vite-plus/test';
import { createI18n } from './i18n.ts';
import { firstDayOfWeek, setRegion } from './region.ts';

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

  it('shows times on the chosen clock, and leaves dates without a time alone', () => {
    const en = createI18n({ locale: 'en', messages });
    const date = new Date(Date.UTC(2026, 11, 2, 14, 30));
    const time = { timeStyle: 'short', timeZone: 'UTC' } as const;
    try {
      expect(en.d(date, time)).toMatch(/^2:30\sPM$/);
      setRegion({ hourCycle: 'h23' });
      expect(en.d(date, time)).toBe('14:30');
      expect(en.d(date, { dateStyle: 'medium', timeZone: 'UTC' })).toBe('Dec 2, 2026');
      setRegion({ hourCycle: 'h12' });
      const de = createI18n({ locale: 'de', messages });
      expect(de.d(date, time)).toMatch(/^0?2:30\sPM$/);
    } finally {
      setRegion({});
    }
  });

  it("starts the week on the chosen day, or else on the locale's", () => {
    try {
      expect(firstDayOfWeek('de')).toBe(1);
      setRegion({ firstDay: 7 });
      expect(firstDayOfWeek('de')).toBe(7);
    } finally {
      setRegion({});
    }
  });
});
