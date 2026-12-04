import { reactive, watch } from 'vue';
import { negotiateLocale, SUPPORTED_LOCALES, type AppLocale } from './i18n/index.ts';

/**
 * Display preferences for this device: theme, contrast, density and language. They live in
 * local storage, not on the server, because they describe the screen and the person in front
 * of it rather than the workspace. `system` follows the operating system or browser.
 */
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export const CONTRAST_CHOICES = ['system', 'standard', 'more'] as const;
export const DENSITY_CHOICES = ['system', 'compact', 'comfortable'] as const;
export const LANGUAGE_CHOICES = ['system', ...SUPPORTED_LOCALES] as const;

export interface Preferences {
  theme: (typeof THEME_CHOICES)[number];
  contrast: (typeof CONTRAST_CHOICES)[number];
  density: (typeof DENSITY_CHOICES)[number];
  language: (typeof LANGUAGE_CHOICES)[number];
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = {
  theme: 'system',
  contrast: 'system',
  density: 'system',
  language: 'system',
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
  return {
    theme: pick(THEME_CHOICES, saved.theme, 'system'),
    contrast: pick(CONTRAST_CHOICES, saved.contrast, 'system'),
    density: pick(DENSITY_CHOICES, saved.density, 'system'),
    language: pick(LANGUAGE_CHOICES, saved.language, 'system'),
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

/** Sets `data-theme` and `data-density` on the root element. */
export function applyAppearance(preferences: Preferences, root = document.documentElement): void {
  const matches = (query: string) => globalThis.matchMedia?.(query).matches ?? false;
  const theme = themeAttribute(preferences, matches);
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  if (preferences.density === 'system') delete root.dataset.density;
  else root.dataset.density = preferences.density;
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
    },
    { deep: true, immediate: true },
  );
  for (const query of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)']) {
    globalThis.matchMedia?.(query).addEventListener?.('change', () => applyAppearance(preferences));
  }
  shared = preferences;
  return preferences;
}

/** Forgets the shared preferences, for tests. */
export function resetPreferencesForTests(): void {
  shared = undefined;
}
