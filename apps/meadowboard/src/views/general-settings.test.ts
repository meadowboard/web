import { describe, expect, it } from 'vite-plus/test';
import {
  changedSettings,
  languageChoices,
  rebaseDraft,
  timeZoneChoices,
  weekdayName,
} from './general-settings.ts';

const settings = {
  name: null as string | null,
  default_locale: 'en',
  timezone: 'UTC',
  week_starts_on: 'monday' as const,
};

describe('general settings', () => {
  it('sends only the settings that changed', () => {
    expect(changedSettings(settings, settings)).toEqual({});
    expect(changedSettings({ ...settings, timezone: 'Europe/Prague' }, settings)).toEqual({
      timezone: 'Europe/Prague',
    });
  });

  it('sends a trimmed name, and null for an empty one', () => {
    expect(changedSettings({ ...settings, name: '  Acme support ' }, settings)).toEqual({
      name: 'Acme support',
    });
    const named = { ...settings, name: 'Acme' };
    expect(changedSettings({ ...named, name: '   ' }, named)).toEqual({ name: null });
    expect(changedSettings({ ...named, name: ' Acme ' }, named)).toEqual({});
    expect(changedSettings({ ...settings, name: '' }, settings)).toEqual({});
  });

  it('keeps edits in progress when the settings change elsewhere', () => {
    const draft = { ...settings, timezone: 'Europe/Prague' };
    const after = { ...settings, default_locale: 'de', timezone: 'Asia/Tokyo' };
    expect(rebaseDraft(draft, settings, after)).toEqual({
      name: null,
      default_locale: 'de',
      timezone: 'Europe/Prague',
      week_starts_on: 'monday',
    });
  });

  it('offers the catalogue languages and the current one', () => {
    expect(languageChoices('cs')).toEqual(['en', 'cs', 'de']);
    expect(languageChoices('pt-BR')).toEqual(['en', 'cs', 'de', 'pt-BR']);
  });

  it('offers UTC first, then known zones by name, with the current one', () => {
    expect(timeZoneChoices('Etc/GMT+1', ['Europe/Prague', 'UTC', 'America/New_York'])).toEqual([
      'UTC',
      'America/New_York',
      'Etc/GMT+1',
      'Europe/Prague',
    ]);
  });

  it('names weekdays in the viewer’s language', () => {
    expect(weekdayName('monday', 'en')).toBe('Monday');
    expect(weekdayName('sunday', 'de')).toBe('Sonntag');
    expect(weekdayName('saturday', 'cs')).toBe('sobota');
  });
});
