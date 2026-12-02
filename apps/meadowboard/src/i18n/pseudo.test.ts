import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vite-plus/test';
import { PSEUDO_CLOSE, PSEUDO_OPEN, pseudoLocalize } from './pseudo.ts';

function format(message: string, values?: Record<string, unknown>): string {
  return String(new IntlMessageFormat(message, 'en').format(values as never));
}

describe('pseudoLocalize', () => {
  it('accents, expands and brackets plain text', () => {
    const result = pseudoLocalize('Save changes');

    expect(result.startsWith(PSEUDO_OPEN)).toBe(true);
    expect(result.endsWith(PSEUDO_CLOSE)).toBe(true);
    expect(result).not.toMatch(/[a-z]{2}/i);
    expect(result.length).toBeGreaterThanOrEqual(Math.ceil('Save changes'.length * 1.3));
  });

  it('keeps placeholders untouched', () => {
    const result = pseudoLocalize('Hello {name}');

    expect(result).toContain('{name}');
    expect(format(result, { name: 'Ada' })).toContain('Ada');
  });

  it('keeps plural and select keywords valid', () => {
    const result = pseudoLocalize(
      '{count, plural, one {# item} other {# items}} by {kind, select, agent {an agent} other {a person}}',
    );

    expect(format(result, { count: 1, kind: 'agent' })).toMatch(/^⟦1 .+ .+⟧$/u);
    expect(format(result, { count: 5, kind: 'person' })).toContain('5');
  });

  it('keeps rich-text tags', () => {
    const result = pseudoLocalize('Read the <link>guide</link>');

    expect(result).toContain('<link>');
    expect(result).toContain('</link>');
  });
});
