import { describe, expect, it } from 'vite-plus/test';
import css from './tokens.css?raw';
import resolver from '../../tokens/meadowboard.resolver.json';
import { buildCss, cssValue, declarations, type Resolver, type TokenNode } from './build.ts';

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

  const surfaces = ['ground', 'bg', 'raised', 'overlay', 'sunken', 'hover', 'pressed', 'selected'];
  const textPairs: [string, string][] = [
    ...['text', 'text-muted', 'text-subtle'].flatMap((fg) =>
      surfaces.map((bg): [string, string] => [fg, bg]),
    ),
    ['link', 'bg'],
    ['link', 'raised'],
    ['danger', 'bg'],
    ['danger', 'raised'],
    ['danger', 'danger-soft'],
    ['on-accent', 'accent'],
    ['on-accent', 'accent-hover'],
    ['on-highlight', 'highlight'],
    ['on-highlight', 'highlight-hover'],
    ['on-danger-solid', 'danger-solid'],
    ['on-person', 'person'],
    ['on-agent', 'agent'],
    ['on-app', 'app'],
    ...['person', 'agent', 'app'].flatMap((kind): [string, string][] => [
      [`${kind}-text`, 'bg'],
      [`${kind}-text`, 'raised'],
      [`${kind}-text`, `${kind}-soft`],
    ]),
  ];

  it.each(textPairs)(`%s on %s reaches ${text}:1`, (fg, bg) => {
    expect(contrast(t[fg] ?? '', t[bg] ?? '')).toBeGreaterThanOrEqual(text);
  });

  // Marks a person has to find: field edges, the focus ring (drawn with an offset, so it sits on
  // the surface rather than the control), lime control edges, proposal outlines, status glyphs.
  const markPairs: [string, string][] = [
    ...['border', 'focus', 'accent', 'status-fill', 'status-idle', 'status-track'].flatMap((fg) =>
      ['ground', 'bg', 'raised', 'sunken'].map((bg): [string, string] => [fg, bg]),
    ),
    ['highlight-edge', 'bg'],
    ['highlight-edge', 'raised'],
    ['agent-line', 'bg'],
    ['agent-line', 'raised'],
    ['person', 'bg'],
    ['app', 'bg'],
    // Chart marks: every step of the ramp is read as data (WCAG 1.4.11).
    ...['chart-ramp-1', 'chart-ramp-2', 'chart-ramp-3', 'chart-ramp-4', 'chart-ramp-5'].flatMap(
      (fg) => ['ground', 'bg', 'raised'].map((bg): [string, string] => [fg, bg]),
    ),
  ];

  it.each(markPairs)('%s against %s reaches 3:1 for non-text contrast', (fg, bg) => {
    expect(contrast(t[fg] ?? '', t[bg] ?? '')).toBeGreaterThanOrEqual(3);
  });

  it('tunes every label swatch to 3:1 on the surfaces it sits on', () => {
    const block = css.match(new RegExp(`\\[data-theme='${theme}'\\][^{]*\\{([^}]*)\\}`))?.[1] ?? '';
    const swatches = [...block.matchAll(/--mb-label-([\w-]+):\s*(#[0-9a-f]{6})/gi)];
    expect(swatches.map((m) => m[1])).toEqual([
      'gray',
      'red',
      'orange',
      'yellow',
      'green',
      'teal',
      'blue',
      'purple',
      'pink',
    ]);
    for (const [, , hex] of swatches) {
      for (const bg of ['bg', 'raised', 'ground']) {
        expect(contrast(hex ?? '', t[bg] ?? '')).toBeGreaterThanOrEqual(3);
      }
    }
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

  it('keeps every control at least 24px, and 44px for default controls when comfortable', () => {
    for (const tokens of [compact, comfortable]) {
      for (const size of ['sm', 'md', 'lg']) {
        expect(rem(tokens[`--mb-control-${size}`])).toBeGreaterThanOrEqual(24);
      }
    }
    expect(rem(comfortable['--mb-control-md'])).toBeGreaterThanOrEqual(44);
  });

  it('keeps interface text at least 13px, prose at least 14px and nothing below 11px', () => {
    for (const tokens of [compact, comfortable]) {
      expect(rem(tokens['--mb-font-size-sm'])).toBeGreaterThanOrEqual(13);
      expect(rem(tokens['--mb-font-size-md'])).toBeGreaterThanOrEqual(14);
      expect(rem(tokens['--mb-font-size-2xs'])).toBeGreaterThanOrEqual(11);
    }
  });

  it('keeps spacing and radii the same in every density', () => {
    expect(Object.keys(comfortable).filter((name) => /--mb-(space|radius)-/.test(name))).toEqual(
      [],
    );
  });
});

describe('generated from the token files', () => {
  const files = import.meta.glob<TokenNode>('../../tokens/**/*.tokens.json', {
    eager: true,
    import: 'default',
  });
  const byRef = Object.fromEntries(
    Object.entries(files).map(([path, doc]) => [path.replace('../../tokens/', ''), doc]),
  );
  const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

  it('is up to date (run `pnpm -C packages/ui tokens`)', () => {
    expect(collapse(buildCss(resolver as Resolver, byRef))).toBe(collapse(css));
  });

  it('lists every token file in the resolver', () => {
    const refs = [
      ...Object.values((resolver as Resolver).sets).flatMap((set) => set.sources),
      ...Object.values((resolver as Resolver).modifiers).flatMap((m) =>
        Object.values(m.contexts).flat(),
      ),
    ].map((source) => source.$ref);
    expect(refs.sort()).toEqual(Object.keys(byRef).sort());
  });

  it('gives every modifier a default that is one of its contexts', () => {
    for (const modifier of Object.values((resolver as Resolver).modifiers)) {
      expect(Object.keys(modifier.contexts)).toContain(modifier.default);
    }
  });
});

describe('cssValue', () => {
  it.each([
    ['color', { colorSpace: 'srgb', components: [0, 0.4, 0.8], hex: '#0066CC' }, '#0066cc'],
    ['color', { colorSpace: 'srgb', components: [0, 0.4, 0.8] }, '#0066cc'],
    [
      'color',
      { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5, hex: '#000000' },
      'rgb(0 0 0 / 0.5)',
    ],
    ['dimension', { value: 0, unit: 'px' }, '0'],
    ['dimension', { value: 1.5, unit: 'rem' }, '1.5rem'],
    ['duration', { value: 0, unit: 'ms' }, '0ms'],
    ['number', 1.25, '1.25'],
    ['fontFamily', ['Geist Variable', 'system-ui'], "'Geist Variable', system-ui"],
    ['cubicBezier', [0.2, 0, 0, 1], 'cubic-bezier(0.2, 0, 0, 1)'],
    ['shadow', [], 'none'],
    [
      'shadow',
      {
        color: '{color.text}',
        offsetX: { value: 0, unit: 'px' },
        offsetY: { value: 1, unit: 'px' },
        blur: { value: 2, unit: 'px' },
        spread: { value: 0, unit: 'px' },
        inset: true,
      },
      'inset 0 1px 2px 0 var(--mb-color-text)',
    ],
    ['dimension', '{control.md}', 'var(--mb-control-md)'],
  ])('writes a %s token', (type, value, want) => {
    expect(cssValue(type, value, 'test')).toBe(want);
  });

  it('refuses a token without a supported type', () => {
    expect(() => cssValue('gradient', [], 'test')).toThrow(/test/);
    expect(() =>
      cssValue('color', { colorSpace: 'oklch', components: [0.5, 0.1, 120] }, 'test'),
    ).toThrow();
  });
});

describe('declarations', () => {
  it('names custom properties after the token path and inherits $type', () => {
    const doc: TokenNode = {
      'line-height': {
        $type: 'number',
        sm: { $value: 1.3 },
        $root: { $value: '{line-height.sm}' },
      },
      'card-padding': {
        $type: 'dimension',
        $extensions: { 'com.meadowboard.css': { shorthand: ['block', 'inline'] } },
        block: { $value: { value: 0.5, unit: 'rem' } },
        inline: { $value: { value: 1, unit: 'rem' } },
      },
    };
    expect(declarations(doc).map((d) => `${d.name}: ${d.value}`)).toEqual([
      '--mb-line-height-sm: 1.3',
      '--mb-line-height: var(--mb-line-height-sm)',
      '--mb-card-padding: 0.5rem 1rem',
    ]);
  });
});
