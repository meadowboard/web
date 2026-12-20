import { describe, expect, it } from 'vite-plus/test';
import { createI18n, loadMessages } from '../i18n/index.ts';
import { estimateChoices, estimateText, fitsScale } from './estimates.ts';

const i18n = createI18n({ locale: 'en', messages: await loadMessages('en') });

describe('estimate scales', () => {
  it.each([
    ['points', 7, true],
    ['points', 1001, false],
    ['points', 1.5, false],
    [undefined, 40, true],
    ['hours', 0, true],
    ['fibonacci', 13, true],
    ['fibonacci', 4, false],
    ['tshirt', 6, true],
    ['tshirt', 0, false],
    ['tshirt', 7, false],
  ] as const)('on %s, %d fits: %s', (scale, value, fits) => {
    expect(fitsScale(scale, value)).toBe(fits);
  });

  it('lists choices only for scales with fixed values', () => {
    expect(estimateChoices('points')).toBeUndefined();
    expect(estimateChoices('hours')).toBeUndefined();
    expect(estimateChoices(undefined)).toBeUndefined();
    expect(estimateChoices('fibonacci')).toEqual([0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]);
    expect(estimateChoices('tshirt')).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('shows sizes, hours and numbers as people read them', () => {
    expect(estimateText(i18n, 'tshirt', 3)).toBe('M');
    expect(estimateText(i18n, 'tshirt', 6)).toBe('XXL');
    expect(estimateText(i18n, 'hours', 1200)).toBe('1,200 h');
    expect(estimateText(i18n, 'fibonacci', 21)).toBe('21');
    expect(estimateText(i18n, undefined, 1000)).toBe('1,000');
  });
});
