import { PREFERENCES, type SyncEngine } from '@meadowboard/sync-core';
import { reactive, watch } from 'vue';
import { negotiateLocale, SUPPORTED_LOCALES, type AppLocale } from './i18n/index.ts';
import { setRegion } from './i18n/region.ts';

/**
 * Display preferences: theme, contrast, density, motion, sidebar side, language, the first day
 * of the week and the clock. The server
 * stores them per person and syncs them to every client (`specs/preferences.md`). This device
 * keeps a copy in local storage so they apply before the first paint, before the local
 * workspace has opened. `system` follows the operating system or browser.
 */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export const CONTRAST_CHOICES = ['system', 'standard', 'more'] as const;
export const DENSITY_CHOICES = ['system', 'compact', 'comfortable'] as const;
/** `reduced` keeps short fades only, like the system setting; `off` removes all motion. */
export const MOTION_CHOICES = ['system', 'reduced', 'off'] as const;
/** A logical side, so it follows the writing direction: start is left in English. */
export const SIDEBAR_CHOICES = ['start', 'end'] as const;
export const LANGUAGE_CHOICES = ['system', ...SUPPORTED_LOCALES] as const;
/** `system` follows the conventions of the language. */
export const WEEK_START_CHOICES = ['system', 'monday', 'saturday', 'sunday'] as const;
export const TIME_FORMAT_CHOICES = ['system', '12h', '24h'] as const;

export interface Preferences {
  theme: (typeof THEME_CHOICES)[number];
  contrast: (typeof CONTRAST_CHOICES)[number];
  density: (typeof DENSITY_CHOICES)[number];
  motion: (typeof MOTION_CHOICES)[number];
  sidebar: (typeof SIDEBAR_CHOICES)[number];
  language: (typeof LANGUAGE_CHOICES)[number];
  week_start: (typeof WEEK_START_CHOICES)[number];
  time_format: (typeof TIME_FORMAT_CHOICES)[number];
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = {
  theme: 'system',
  contrast: 'system',
  density: 'system',
  motion: 'system',
  sidebar: 'start',
  language: 'system',
  week_start: 'system',
  time_format: 'system',
};

const STORAGE_KEY = 'meadowboard.preferences';

function pick<T extends readonly string[]>(choices: T, value: unknown, fallback: T[number]) {
  return choices.includes(value as string) ? (value as T[number]) : fallback;
}

/** Reads saved preferences. Unknown or broken values fall back to `system`. */
export function readPreferences(storage: Pick<Storage, 'getItem'> | undefined): Preferences {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>;
  } catch {
    // Storage can be blocked or hold something else; the defaults still work.
  }
  return toPreferences(saved);
}

/**
 * Preferences from stored or synced values. A missing key has its default, and a value this
 * client doesn't know (a language it doesn't ship, a theme from a newer client) falls back to
 * the default too.
 */
export function toPreferences(saved: Record<string, unknown>): Preferences {
  return {
    theme: pick(THEME_CHOICES, saved.theme, 'system'),
    contrast: pick(CONTRAST_CHOICES, saved.contrast, 'system'),
    density: pick(DENSITY_CHOICES, saved.density, 'system'),
    motion: pick(MOTION_CHOICES, saved.motion, 'system'),
    sidebar: pick(SIDEBAR_CHOICES, saved.sidebar, 'start'),
    language: pick(LANGUAGE_CHOICES, saved.language, 'system'),
    week_start: pick(WEEK_START_CHOICES, saved.week_start, 'system'),
    time_format: pick(TIME_FORMAT_CHOICES, saved.time_format, 'system'),
  };
}

export function writePreferences(
  storage: Pick<Storage, 'setItem'> | undefined,
  preferences: Preferences,
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Private windows can refuse storage; the choice still applies until the page closes.
  }
}

/**
 * The `data-theme` value for the preferences, or undefined to let the media queries in the
 * tokens decide. When only one of theme and contrast is chosen, the other comes from `matches`.
 */
export function themeAttribute(
  preferences: Pick<Preferences, 'theme' | 'contrast'>,
  matches: (query: string) => boolean,
): string | undefined {
  const { theme, contrast } = preferences;
  if (theme === 'system' && contrast === 'system') return undefined;
  const scheme =
    theme === 'system' ? (matches('(prefers-color-scheme: dark)') ? 'dark' : 'light') : theme;
  const more = contrast === 'system' ? matches('(prefers-contrast: more)') : contrast === 'more';
  return more ? `high-contrast-${scheme}` : scheme;
}

/** The locale to show: the chosen language, or the best match for the browser's languages. */
export function preferredLocale(
  preferences: Pick<Preferences, 'language'>,
  languages: readonly string[],
): AppLocale {
  return preferences.language === 'system' ? negotiateLocale(languages) : preferences.language;
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The page background of each theme (`--mb-color-bg` in the design tokens). The browser and the
 * installed app paint their chrome in it, so it has to follow the theme the person sees.
 */
export const THEME_COLORS = {
  light: '#fbfbf7',
  dark: '#0c130f',
  'high-contrast-light': '#ffffff',
  'high-contrast-dark': '#000000',
} as const;

/**
 * Sets `data-theme`, `data-density`, `data-motion` and `data-sidebar` on the root element, and
 * points the `theme-color` of the browser chrome at the theme's background.
 */
export function applyAppearance(preferences: Preferences, root = document.documentElement): void {
  const matches = (query: string) => globalThis.matchMedia?.(query).matches ?? false;
  const theme = themeAttribute(preferences, matches);
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  // Without a choice the attribute is absent and the system decides; resolve the scheme the same
  // way, so the theme shown always has a name.
  const scheme = matches('(prefers-color-scheme: dark)') ? 'dark' : 'light';
  const shown = themeAttribute(
    { ...preferences, theme: preferences.theme === 'system' ? scheme : preferences.theme },
    matches,
  ) as keyof typeof THEME_COLORS;
  const color = THEME_COLORS[shown];
  for (const meta of root.ownerDocument.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    meta.content = color;
  }
  if (preferences.density === 'system') delete root.dataset.density;
  else root.dataset.density = preferences.density;
  if (preferences.motion === 'system') delete root.dataset.motion;
  else root.dataset.motion = preferences.motion;
  if (preferences.sidebar === 'start') delete root.dataset.sidebar;
  else root.dataset.sidebar = preferences.sidebar;
}

const WEEKDAY_NUMBER = { monday: 1, saturday: 6, sunday: 7 } as const;

/** Hands the chosen first day of the week and clock to the formatting code. */
export function applyRegion(preferences: Pick<Preferences, 'week_start' | 'time_format'>): void {
  setRegion({
    firstDay:
      preferences.week_start === 'system' ? undefined : WEEKDAY_NUMBER[preferences.week_start],
    hourCycle:
      preferences.time_format === '12h'
        ? 'h12'
        : preferences.time_format === '24h'
          ? 'h23'
          : undefined,
  });
}

let shared: Preferences | undefined;

/**
 * The preferences for this device, shared by the whole app. Changes are saved and applied at
 * once; a theme that follows the system is re-applied when the system setting changes.
 */
export function usePreferences(): Preferences {
  if (shared) return shared;
  const preferences = reactive(readPreferences(storage()));
  watch(
    preferences,
    (value) => {
      writePreferences(storage(), value);
      applyAppearance(value);
      applyRegion(value);
    },
    { deep: true, immediate: true },
  );
  for (const query of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)']) {
    globalThis.matchMedia?.(query).addEventListener?.('change', () => applyAppearance(preferences));
  }
  shared = preferences;
  return preferences;
}

const SYNCED_KEY = 'meadowboard.preferences.synced';

/** True only the first time it is asked on this device; remembers the answer. */
function firstSync(device: Pick<Storage, 'getItem' | 'setItem'> | undefined): boolean {
  try {
    if (!device || device.getItem(SYNCED_KEY)) return false;
    device.setItem(SYNCED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

const KEYS = Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[];

/**
 * Changes made on this device that the local synced data has not stored yet. A change is kept
 * here from the moment it is made until its `setPreferences` is safely queued, so a reload in
 * between (the queue is written asynchronously) does not let older synced values replace it.
 */
const UNSENT_KEY = 'meadowboard.preferences.unsent';

function readUnsent(device: Pick<Storage, 'getItem'> | undefined): Partial<Preferences> {
  try {
    const value: unknown = JSON.parse(device?.getItem(UNSENT_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Partial<Preferences>) : {};
  } catch {
    return {};
  }
}

function writeUnsent(
  device: Pick<Storage, 'setItem'> | undefined,
  unsent: Partial<Preferences>,
): void {
  try {
    device?.setItem(UNSENT_KEY, JSON.stringify(unsent));
  } catch {
    // Without storage a reload can lose a change made in its last moment; nothing else breaks.
  }
}

/**
 * Keeps `preferences` and the person's synced preferences in step. Changes that arrive from the
 * server (another device, another client) update `preferences`; changes made here are sent as
 * one `setPreferences` mutation with only the keys that changed. Until the first sync brings a
 * preferences record, the values already on this device stay.
 *
 * The first time a device syncs, choices it made before preferences were synced are kept and
 * sent to the server if the server still holds only defaults, so nobody loses them. Returns a
 * function that stops syncing.
 */
export function syncPreferences(
  preferences: Preferences,
  engine: SyncEngine,
  device: Pick<Storage, 'getItem' | 'setItem'> | undefined = storage(),
): () => void {
  let synced: Preferences | undefined;
  let applying = false;
  /** How many queued mutations not yet stored change each key. */
  const storing = new Map<keyof Preferences, number>();

  const pull = () => {
    const record = engine.get(PREFERENCES.kind, PREFERENCES.id);
    if (!record) return;
    const values = record.values;
    synced = toPreferences(
      values && typeof values === 'object' ? (values as Record<string, unknown>) : {},
    );
    const next = synced;
    // A change made here just before a reload, which the synced data does not have yet, stays
    // and is sent again. One the synced data already has is forgotten.
    // The view already shows queued changes before they are stored, so a key whose mutation is
    // still being stored is never forgotten here: push() forgets it once it is stored.
    const unsent = readUnsent(device);
    const stillUnsent = KEYS.filter(
      (key) => key in unsent && unsent[key] === preferences[key] && next[key] !== unsent[key],
    );
    const settled = KEYS.filter((key) => key in unsent && !storing.has(key));
    if (stillUnsent.length === 0 && settled.length > 0) {
      for (const key of settled) delete unsent[key];
      writeUnsent(device, unsent);
    }
    if (stillUnsent.length > 0) {
      const kept = { ...next };
      for (const key of stillUnsent) Object.assign(kept, { [key]: preferences[key] });
      push(kept);
      return;
    }
    if (firstSync(device)) {
      const onlyDefaults = KEYS.every((key) => next[key] === DEFAULT_PREFERENCES[key]);
      if (onlyDefaults && KEYS.some((key) => preferences[key] !== next[key])) {
        push({ ...preferences });
        return;
      }
    }
    const changed = KEYS.filter((key) => preferences[key] !== next[key]);
    if (changed.length === 0) return;
    applying = true;
    try {
      for (const key of changed) Object.assign(preferences, { [key]: next[key] });
    } finally {
      applying = false;
    }
  };

  function push(now: Preferences) {
    const base = synced ?? DEFAULT_PREFERENCES;
    const changes: Partial<Preferences> = {};
    for (const key of KEYS) if (now[key] !== base[key]) Object.assign(changes, { [key]: now[key] });
    if (Object.keys(changes).length === 0) return;
    synced = { ...base, ...changes };
    writeUnsent(device, { ...readUnsent(device), ...changes });
    const keys = Object.keys(changes) as (keyof Preferences)[];
    for (const key of keys) storing.set(key, (storing.get(key) ?? 0) + 1);
    const stored = () => {
      for (const key of keys) {
        const left = (storing.get(key) ?? 1) - 1;
        if (left > 0) storing.set(key, left);
        else storing.delete(key);
      }
    };
    void engine.mutate('setPreferences', { preferences: changes }).then(
      () => {
        stored();
        // Queued and stored: forget each key unless it has changed again since.
        const unsent = readUnsent(device);
        for (const key of keys) {
          if (unsent[key] === changes[key] && !storing.has(key)) delete unsent[key];
        }
        writeUnsent(device, unsent);
      },
      // Not stored: the key stays unsent, and is sent again after the next reload.
      stored,
    );
  }

  pull();
  const unsubscribe = engine.subscribe(pull);
  const stopWatch = watch(
    () => ({ ...preferences }),
    (now) => {
      if (!applying) push(now);
    },
    { flush: 'sync' },
  );
  return () => {
    unsubscribe();
    stopWatch();
  };
}

/** Forgets the shared preferences, for tests. */
export function resetPreferencesForTests(): void {
  shared = undefined;
  setRegion({});
}
