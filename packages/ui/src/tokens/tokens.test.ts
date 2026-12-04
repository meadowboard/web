import { describe, expect, it } from 'vite-plus/test';
import css from './tokens.css?raw';

/** Colour tokens per `data-theme` block; the media-query blocks must repeat these values. */
function themeTokens(theme: string): Record<string, string> {
  const block = css.match(new RegExp(`\\[data-theme='${theme}'\\][^{]*\\{([^}]*)\\}`))?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--mb-color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const THEMES = [
  { theme: 'light', text: 4.5 },
  { theme: 'dark', text: 4.5 },
  { theme: 'high-contrast-light', text: 7 },
  { theme: 'high-contrast-dark', text: 7 },
];

describe.each(THEMES)('$theme theme', ({ theme, text }) => {
  const t = themeTokens(theme);

  it('defines every colour token', () => {
    expect(Object.keys(t).sort()).toEqual(Object.keys(themeTokens('light')).sort());
  });

  it.each([
    ['text', 'bg'],
    ['text', 'surface'],
    ['text-muted', 'bg'],
    ['text-muted', 'surface'],
    ['text', 'raised'],
    ['text-muted', 'raised'],
    ['link', 'bg'],
    ['link', 'raised'],
    ['danger', 'bg'],
    ['danger', 'surface'],
    ['on-accent', 'accent'],
    ['on-accent', 'accent-hover'],
    ['danger', 'danger-surface'],
    ['on-highlight', 'highlight'],
    ['on-person', 'person'],
    ['on-agent', 'agent'],
    ['on-app', 'app'],
  ])(`%s on %s reaches ${text}:1`, (fg, bg) => {
    expect(contrast(t[fg] ?? '', t[bg] ?? '')).toBeGreaterThanOrEqual(text);
  });

  it.each([
    ['border', 'bg'],
    ['focus', 'bg'],
    ['accent', 'bg'],
    ['border', 'raised'],
    ['focus', 'raised'],
    ['focus', 'surface'],
    // The focus ring is drawn with an offset, so it sits on the background, not on the control.
  ])('%s against %s reaches 3:1 for non-text contrast', (fg, bg) => {
    expect(contrast(t[fg] ?? '', t[bg] ?? '')).toBeGreaterThanOrEqual(3);
  });

  it('matches its prefers-color-scheme / prefers-contrast block', () => {
    const media: Record<string, string> = {
      light: ':root,',
      dark: '@media (prefers-color-scheme: dark) {',
      'high-contrast-light': '@media (prefers-contrast: more) {',
      'high-contrast-dark': '@media (prefers-contrast: more) and (prefers-color-scheme: dark) {',
    };
    const start = css.indexOf(media[theme] ?? '');
    const block = css.slice(start, css.indexOf('}', start));
    for (const [name, value] of Object.entries(t)) {
      expect(block, name).toContain(`--mb-color-${name}: ${value};`);
    }
  });
});

/** Custom properties declared in the first block that matches `selector`. */
function blockTokens(selector: RegExp): Record<string, string> {
  const block = css.match(selector)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/(--mb-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]?.trim()]),
  );
}

const rem = (value = '') => parseFloat(value) * 16;

describe('density', () => {
  const compact = blockTokens(/Type: Geist[\s\S]*?:root \{([^}]*)\}/);
  const comfortable = blockTokens(/:root\[data-density='comfortable'\] \{([^}]*)\}/);
  const coarse = blockTokens(/:root:not\(\[data-density\]\) \{([^}]*)\}/);

  it('uses the same comfortable values on touch screens and when chosen', () => {
    expect(coarse).toEqual(comfortable);
  });

  it('overrides only tokens that compact defines', () => {
    for (const name of Object.keys(comfortable)) expect(compact).toHaveProperty(name);
  });

  it('keeps every target at least 24px, and 44px when comfortable', () => {
    for (const tokens of [compact, comfortable]) {
      expect(rem(tokens['--mb-target-size-compact'])).toBeGreaterThanOrEqual(24);
    }
    expect(rem(comfortable['--mb-target-size'])).toBeGreaterThanOrEqual(44);
  });

  it('keeps body text at least 14px', () => {
    expect(rem(compact['--mb-font-size-md'])).toBeGreaterThanOrEqual(14);
  });
});
