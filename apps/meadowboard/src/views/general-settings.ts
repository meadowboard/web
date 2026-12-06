import type { WorkspaceSettings } from '../connection/config.ts';
import { SUPPORTED_LOCALES } from '../i18n/locales.ts';

export type EditableSettings = Pick<
  WorkspaceSettings,
  'name' | 'default_locale' | 'timezone' | 'week_starts_on'
>;
export const SETTING_KEYS = ['name', 'default_locale', 'timezone', 'week_starts_on'] as const;
/** The longest workspace name the server takes. */
export const NAME_MAX_LENGTH = 100;

/** A typed workspace name as the server stores it: trimmed, and `null` when empty. */
export const normalizeName = (name: string | null): string | null => name?.trim() || null;
export const WEEK_STARTS = ['monday', 'sunday', 'saturday'] as const;

/** The settings that differ between `draft` and `saved`, as `updateWorkspaceSettings` takes them. */
export function changedSettings(
  draft: EditableSettings,
  saved: EditableSettings,
): Partial<EditableSettings> {
  const next = { ...draft, name: normalizeName(draft.name) };
  return Object.fromEntries(
    SETTING_KEYS.filter((key) => next[key] !== saved[key]).map((key) => [key, next[key]]),
  );
}

/**
 * The draft after the saved settings changed elsewhere: settings not edited here follow the new
 * ones, and edits in progress stay.
 */
export function rebaseDraft(
  draft: EditableSettings,
  before: EditableSettings,
  after: EditableSettings,
): EditableSettings {
  return Object.fromEntries(
    SETTING_KEYS.map((key) => [key, draft[key] === before[key] ? after[key] : draft[key]]),
  ) as unknown as EditableSettings;
}

/** The languages a workspace can choose: those with a catalogue, plus the current one. */
export function languageChoices(current: string): string[] {
  return SUPPORTED_LOCALES.includes(current as (typeof SUPPORTED_LOCALES)[number])
    ? [...SUPPORTED_LOCALES]
    : [...SUPPORTED_LOCALES, current];
}

/** The IANA time zones this browser knows, UTC first, with the current one always present. */
export function timeZoneChoices(current: string, known: readonly string[]): string[] {
  const zones = new Set(known.filter((zone) => zone !== 'UTC'));
  if (current !== 'UTC') zones.add(current);
  return ['UTC', ...[...zones].sort()];
}

/** A day of the week by name, in `locale`: 2024-01-01 was a Monday. */
export function weekdayName(day: (typeof WEEK_STARTS)[number], locale: string): string {
  const date = { monday: 1, sunday: 7, saturday: 6 }[day];
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, date)),
  );
}
