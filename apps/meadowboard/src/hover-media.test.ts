import { describe, expect, it } from 'vite-plus/test';

/**
 * Touch screens keep a hover style after a tap, so a hover style is drawn only where a pointer
 * can hover: every `:hover` state sits inside `@media (hover: hover)`. Selectors that test
 * `:hover` inside `:not()`, `:is()` or `:where()` are skipped, because they don't draw a hover
 * state themselves.
 */
const sources = {
  ...import.meta.glob<string>('./**/*.{vue,css}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  ...import.meta.glob<string>('../../../packages/ui/src/**/*.{vue,css}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
};

function stylesOf(path: string, source: string): string {
  if (!path.endsWith('.vue')) return source;
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gu)].map(([, css]) => css).join('\n');
}

/** The selectors with a bare `:hover` that no `@media (hover: hover)` encloses. */
function unguarded(css: string): string[] {
  const found: string[] = [];
  const stack: string[] = [];
  let prelude = '';
  for (const char of css.replace(/\/\*[\s\S]*?\*\//gu, '')) {
    if (char === '{') {
      const head = prelude.trim();
      const guarded = stack.some((outer) => /hover:\s*hover/u.test(outer));
      if (!head.startsWith('@') && !guarded) {
        for (const selector of head.split(/,(?![^(]*\))/u)) {
          if (/:hover(?![\w-])/u.test(selector) && !/:(?:not|is|where)\(/u.test(selector))
            found.push(selector.trim());
        }
      }
      stack.push(head);
      prelude = '';
    } else if (char === '}') {
      stack.pop();
      prelude = '';
    } else if (char === ';') {
      prelude = '';
    } else prelude += char;
  }
  return found;
}

describe('hover styles', () => {
  it('are drawn only where a pointer can hover', () => {
    const missing = Object.entries(sources)
      .filter(([path]) => !path.includes('.test.'))
      .flatMap(([path, source]) => unguarded(stylesOf(path, source)).map((s) => `${path}: ${s}`));
    expect(missing).toEqual([]);
  });

  it('are found at all', () => {
    const hovers =
      Object.values(sources)
        .join('\n')
        .match(/:hover/gu) ?? [];
    expect(hovers.length).toBeGreaterThan(30);
  });
});
