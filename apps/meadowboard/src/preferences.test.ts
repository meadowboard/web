import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  applyAppearance,
  DEFAULT_PREFERENCES,
  preferredLocale,
  readPreferences,
  THEME_COLORS,
  themeAttribute,
  writePreferences,
  type Preferences,
} from './preferences.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const media =
  (...on: string[]) =>
  (query: string) =>
    on.includes(query);
const DARK = '(prefers-color-scheme: dark)';
const MORE = '(prefers-contrast: more)';

describe('themeAttribute', () => {
  it.each([
    ['system', 'system', [], undefined],
    ['system', 'system', [DARK, MORE], undefined],
    ['light', 'system', [DARK], 'light'],
    ['dark', 'system', [], 'dark'],
    ['dark', 'system', [MORE], 'high-contrast-dark'],
    ['light', 'standard', [MORE], 'light'],
    ['light', 'more', [], 'high-contrast-light'],
    ['system', 'more', [DARK], 'high-contrast-dark'],
    ['system', 'standard', [], 'light'],
    ['system', 'standard', [DARK, MORE], 'dark'],
  ] as const)('theme %s, contrast %s, media %j → %s', (theme, contrast, on, expected) => {
    expect(themeAttribute({ theme, contrast }, media(...on))).toBe(expected);
  });
});

describe('readPreferences and writePreferences', () => {
  it('falls back to system when nothing is saved, storage is missing or values are unknown', () => {
    expect(readPreferences(memoryStorage())).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(
      readPreferences(memoryStorage({ 'meadowboard.preferences': '{"theme":"sepia"}' })),
    ).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(memoryStorage({ 'meadowboard.preferences': 'not json' }))).toEqual(
      DEFAULT_PREFERENCES,
    );
  });

  it('round-trips saved choices', () => {
    const storage = memoryStorage();
    const chosen: Preferences = {
      theme: 'dark',
      contrast: 'more',
      density: 'comfortable',
      motion: 'off',
      sidebar: 'end',
      language: 'cs',
      week_start: 'sunday',
      time_format: '24h',
    };
    writePreferences(storage, chosen);
    expect(readPreferences(storage)).toEqual(chosen);
  });

  it('ignores storage that throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readPreferences(throwing)).toEqual(DEFAULT_PREFERENCES);
    expect(() => writePreferences(throwing, DEFAULT_PREFERENCES)).not.toThrow();
  });
});

describe('preferredLocale', () => {
  it('uses the chosen language, or negotiates the browser languages', () => {
    expect(preferredLocale({ language: 'de' }, ['cs-CZ'])).toBe('de');
    expect(preferredLocale({ language: 'system' }, ['cs-CZ', 'en'])).toBe('cs');
    expect(preferredLocale({ language: 'system' }, ['fr'])).toBe('en');
  });
});

describe('applyAppearance', () => {
  it('sets and clears data-theme, data-density, data-motion and data-sidebar', () => {
    const root = document.createElement('html');
    applyAppearance(
      { ...DEFAULT_PREFERENCES, theme: 'dark', density: 'compact', motion: 'off', sidebar: 'end' },
      root,
    );
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.density).toBe('compact');
    expect(root.dataset.motion).toBe('off');
    expect(root.dataset.sidebar).toBe('end');
    applyAppearance(DEFAULT_PREFERENCES, root);
    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.density).toBeUndefined();
    expect(root.dataset.motion).toBeUndefined();
    expect(root.dataset.sidebar).toBeUndefined();
  });

  it.each([
    ['system', 'system', [], '#fbfbf7'],
    ['system', 'system', ['(prefers-color-scheme: dark)'], '#0c130f'],
    ['dark', 'system', [], '#0c130f'],
    ['light', 'system', ['(prefers-color-scheme: dark)'], '#fbfbf7'],
    ['system', 'more', ['(prefers-color-scheme: dark)'], '#000000'],
    ['light', 'system', ['(prefers-contrast: more)'], '#ffffff'],
    ['dark', 'standard', ['(prefers-contrast: more)'], '#0c130f'],
  ] as const)(
    'paints the browser chrome in the background of theme %s, contrast %s with %j',
    (theme, contrast, queries, color) => {
      const metas = ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'].map(
        (media) => {
          const meta = document.createElement('meta');
          meta.name = 'theme-color';
          meta.media = media;
          meta.content = '#123456';
          document.head.append(meta);
          return meta;
        },
      );
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: (queries as readonly string[]).includes(query),
      }));
      try {
        applyAppearance({ ...DEFAULT_PREFERENCES, theme, contrast });
        expect(metas.map((meta) => meta.content)).toEqual([color, color]);
      } finally {
        vi.unstubAllGlobals();
        for (const meta of metas) meta.remove();
      }
    },
  );

  it('keeps the theme colours equal to the background tokens', () => {
    const tokens = readFileSync(
      join(process.cwd(), '../../packages/ui/src/tokens/tokens.css'),
      'utf8',
    );
    const background = (selector: string) =>
      new RegExp(
        `${selector.replaceAll(/[[\]]/g, '\\$&')} \\{[^}]*--mb-color-bg: (#[0-9a-f]+);`,
      ).exec(tokens)?.[1];
    for (const [theme, color] of Object.entries(THEME_COLORS)) {
      expect(background(`:root[data-theme='${theme}']`), theme).toBe(color);
    }
  });
});
