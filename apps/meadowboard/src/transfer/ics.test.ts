import { describe, expect, it } from 'vite-plus/test';
import { toIcs } from './ics.ts';

const now = new Date('2026-12-24T01:02:03.456Z');

describe('toIcs', () => {
  it('writes all-day events with the day after the last one as DTEND', () => {
    expect(
      toIcs(
        [
          {
            uid: 'i1@example.com',
            start: '2026-12-31',
            end: '2026-12-31',
            summary: 'WEB-1 Ship',
            url: 'https://x.test/a',
          },
          { uid: 'i2@example.com', start: '2026-12-01', end: '2026-12-04', summary: 'WEB-2 Plan' },
        ],
        now,
      ),
    ).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Meadowboard//Calendar//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:i1@example.com',
        'DTSTAMP:20261224T010203Z',
        'DTSTART;VALUE=DATE:20261231',
        'DTEND;VALUE=DATE:20270101',
        'SUMMARY:WEB-1 Ship',
        'URL:https://x.test/a',
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:i2@example.com',
        'DTSTAMP:20261224T010203Z',
        'DTSTART;VALUE=DATE:20261201',
        'DTEND;VALUE=DATE:20261205',
        'SUMMARY:WEB-2 Plan',
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('escapes text', () => {
    const ics = toIcs(
      [{ uid: 'u', start: '2026-01-01', end: '2026-01-01', summary: 'a, b; c\\d\ne' }],
      now,
    );
    expect(ics).toContain('SUMMARY:a\\, b\\; c\\\\d\\ne\r\n');
  });

  it('folds long lines at 75 octets without splitting a character', () => {
    const summary = 'é'.repeat(60);
    const ics = toIcs([{ uid: 'u', start: '2026-01-01', end: '2026-01-01', summary }], now);
    const lines = ics.split('\r\n');
    const start = lines.findIndex((l) => l.startsWith('SUMMARY:'));
    const end = lines.findIndex((l, i) => i > start && !l.startsWith(' '));
    const folded = lines.slice(start, end);
    const encoder = new TextEncoder();
    for (const line of folded) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.length).toBeGreaterThan(1);
    expect(folded.map((l, i) => (i === 0 ? l : l.slice(1))).join('')).toBe(`SUMMARY:${summary}`);
  });
});
