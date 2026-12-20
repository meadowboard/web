import { describe, expect, it } from 'vite-plus/test';
import { isOneEmoji } from './emoji.ts';

describe('isOneEmoji', () => {
  it.each([
    ['🚀', true],
    ['🇨🇿', true],
    ['👍🏽', true],
    ['👩‍💻', true],
    ['', false],
    ['a', false],
    ['rocket', false],
    ['🚀🚀', false],
    ['🚀a', false],
    ['1', false],
  ])('%j → %s', (text, expected) => {
    expect(isOneEmoji(text)).toBe(expected);
  });
});
