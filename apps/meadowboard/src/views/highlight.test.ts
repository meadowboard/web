import { describe, expect, it } from 'vite-plus/test';
import { highlight } from './highlight.ts';

describe('highlight', () => {
  it('marks every match, ignoring case', () => {
    expect(highlight('Fix the Footer font', 'f', 'en')).toEqual([
      { text: 'F', match: true },
      { text: 'ix the ', match: false },
      { text: 'F', match: true },
      { text: 'ooter ', match: false },
      { text: 'f', match: true },
      { text: 'ont', match: false },
    ]);
  });

  it('marks a match that is the whole text', () => {
    expect(highlight('Launch', 'launch', 'en')).toEqual([{ text: 'Launch', match: true }]);
  });

  it('leaves text without a match unmarked', () => {
    expect(highlight('Launch', 'x', 'en')).toEqual([{ text: 'Launch', match: false }]);
  });

  it('leaves text unmarked when lower-casing changes its length', () => {
    expect(highlight('İstanbul trip', 'trip', 'en')).toEqual([
      { text: 'İstanbul trip', match: false },
    ]);
  });
});
