import { describe, expect, it } from 'vite-plus/test';
import {
  clockMinutes,
  columnMinutes,
  csvHours,
  periodAround,
  timesheetColumns,
} from './timesheet.ts';

describe('timesheet periods', () => {
  it.each([
    ['week', '2026-12-16', 1, '2026-12-14', '2026-12-20'],
    ['week', '2026-12-16', 7, '2026-12-13', '2026-12-19'],
    ['week', '2027-01-01', 1, '2026-12-28', '2027-01-03'],
    ['month', '2026-12-16', 1, '2026-12-01', '2026-12-31'],
    ['month', '2028-02-29', 1, '2028-02-01', '2028-02-29'],
  ] as const)('%s around %s', (period, day, firstDay, from, to) => {
    expect(periodAround(period, day, firstDay)).toEqual({ from, to });
  });

  it('shows a week by day', () => {
    const columns = timesheetColumns('week', { from: '2026-12-14', to: '2026-12-20' }, 1);
    expect(columns).toHaveLength(7);
    expect(columns[6]).toEqual({ from: '2026-12-20', to: '2026-12-20' });
  });

  it('shows a month by week, cut off at its ends', () => {
    expect(timesheetColumns('month', { from: '2026-12-01', to: '2026-12-31' }, 1)).toEqual([
      { from: '2026-12-01', to: '2026-12-06' },
      { from: '2026-12-07', to: '2026-12-13' },
      { from: '2026-12-14', to: '2026-12-20' },
      { from: '2026-12-21', to: '2026-12-27' },
      { from: '2026-12-28', to: '2026-12-31' },
    ]);
  });

  it('adds up each column over all rows', () => {
    const row = (days: [string, number][]) => ({
      spent_by_actor_id: 'a',
      project_id: 'p',
      total_minutes: 0,
      days: days.map(([date, minutes]) => ({ date, minutes })),
    });
    const columns = timesheetColumns('month', { from: '2026-12-01', to: '2026-12-31' }, 1);
    expect(
      columnMinutes(
        [
          row([
            ['2026-12-01', 30],
            ['2026-12-06', 15],
          ]),
          row([
            ['2026-12-06', 5],
            ['2026-12-31', 60],
          ]),
        ],
        columns,
      ),
    ).toEqual([50, 0, 0, 0, 60]);
  });

  it('writes minutes like a clock, and as decimal hours for spreadsheets', () => {
    expect(clockMinutes(65, 'en')).toBe('1:05');
    expect(clockMinutes(5, 'en')).toBe('0:05');
    expect(csvHours(75)).toBe('1.25');
    expect(csvHours(20)).toBe('0.33');
  });
});
