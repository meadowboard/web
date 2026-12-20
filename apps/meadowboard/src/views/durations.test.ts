import { describe, expect, it } from 'vite-plus/test';
import { formatMinutes } from './durations.ts';

describe('formatMinutes', () => {
  it.each([
    [0, '0 min'],
    [45, '45 min'],
    [60, '1 hr'],
    [200, '3 hr 20 min'],
    [1440, '24 hr'],
  ])('%i minutes → %s', (minutes, text) => {
    expect(formatMinutes(minutes, 'en')).toBe(text);
  });

  it("follows the locale's words", () => {
    expect(formatMinutes(200, 'de')).toBe('3 Std., 20 Min.');
  });
});
