import { describe, expect, it } from 'vite-plus/test';
import { addMonths, isMonth, monthOf, monthWeeks } from './calendar.ts';

describe('calendar months', () => {
  it('recognises months and finds the month of a day', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-1')).toBe(false);
    expect(isMonth(undefined)).toBe(false);
    expect(monthOf('2026-12-22')).toBe('2026-12');
  });

  it('steps across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
  });

  it.each([
    // December 2026 starts on a Tuesday and ends on a Thursday.
    [1, 5, '2026-11-30', '2027-01-03'],
    [7, 5, '2026-11-29', '2027-01-02'],
  ])('lays out whole weeks starting on day %i', (firstDay, count, first, last) => {
    const weeks = monthWeeks('2026-12', firstDay);
    expect(weeks).toHaveLength(count);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]![0]).toBe(first);
    expect(weeks.at(-1)![6]).toBe(last);
  });

  it('gives February 2021, which fills four weeks exactly, four weeks', () => {
    expect(monthWeeks('2021-02', 1)).toHaveLength(4);
  });
});
