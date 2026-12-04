import { describe, expect, it } from 'vite-plus/test';
import { addDays, daysBetween, place, startOfWeek, weekday } from './timeline.ts';

describe('timeline days', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2026-12-30', '2026-12-29')).toBe(-1);
  });

  it('finds the start of the week for Monday and Sunday weeks', () => {
    expect(weekday('2026-12-06')).toBe(7);
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
    expect(startOfWeek('2026-12-06', 7)).toBe('2026-12-06');
    expect(startOfWeek('2026-12-09', 7)).toBe('2026-12-06');
  });

  it.each([
    [
      'a range inside',
      '2026-12-02',
      '2026-12-04',
      { column: 1, span: 3, startsBefore: false, endsAfter: false, kind: 'range' },
    ],
    [
      'a range cut at both ends',
      '2026-11-20',
      '2026-12-30',
      { column: 0, span: 14, startsBefore: true, endsAfter: true, kind: 'range' },
    ],
    [
      'only a due day',
      null,
      '2026-12-05',
      { column: 4, span: 1, startsBefore: false, endsAfter: false, kind: 'due' },
    ],
    [
      'only a start day',
      '2026-12-14',
      undefined,
      { column: 13, span: 1, startsBefore: false, endsAfter: false, kind: 'start' },
    ],
    ['wholly before', '2026-11-01', '2026-11-30', undefined],
    ['wholly after', '2026-12-15', '2026-12-20', undefined],
    ['no days', null, null, undefined],
  ])('places %s', (_name, start, due, expected) => {
    expect(place(start, due, '2026-12-01', 14)).toEqual(expected);
  });
});
