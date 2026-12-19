import { describe, expect, it } from 'vite-plus/test';

/**
 * Phones pick the keyboard's Enter key and capitalisation from `enterkeyhint` and
 * `autocapitalize`, so every one-line text field sets both. Date, number and search fields, and
 * multi-line ones, are left to their type.
 */
const sources = import.meta.glob<string>('./**/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const SKIPPED_TYPES = new Set(['date', 'search', 'number', 'datetime-local']);

function missingHints(source: string): string[] {
  return [...source.matchAll(/<MbTextField\b[^>]*?\/?>/gsu)].flatMap(([tag]) => {
    const type = /\btype="([a-z-]+)"/u.exec(tag)?.[1] ?? 'text';
    if (SKIPPED_TYPES.has(type) || /\bmultiline\b/u.test(tag)) return [];
    const missing = ['autocapitalize', 'enterkeyhint'].filter((hint) => !tag.includes(hint));
    const label = /:label="([^"]+)"/u.exec(tag)?.[1] ?? tag.slice(0, 40);
    return missing.map((hint) => `${label}: ${hint}`);
  });
}

describe('text fields', () => {
  it('set enterkeyhint and autocapitalize', () => {
    const missing = Object.entries(sources).flatMap(([path, source]) =>
      missingHints(source).map((field) => `${path} ${field}`),
    );
    expect(missing).toEqual([]);
  });

  it('are all found', () => {
    // Guards the check above against a glob or pattern that quietly matches nothing.
    const fields = Object.values(sources).flatMap((source) => [
      ...source.matchAll(/<MbTextField\b/gu),
    ]);
    expect(fields.length).toBeGreaterThan(30);
  });
});
