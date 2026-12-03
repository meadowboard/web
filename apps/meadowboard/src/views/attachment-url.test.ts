import { describe, expect, it } from 'vite-plus/test';
import { httpsUrl, nameFromUrl } from './attachment-url.ts';

describe('httpsUrl', () => {
  it.each([
    ['https://files.example/a.pdf', 'https://files.example/a.pdf'],
    ['  https://files.example/  ', 'https://files.example/'],
  ])('accepts %j', (value, href) => {
    expect(httpsUrl(value)?.href).toBe(href);
  });

  it.each([
    '',
    'files.example/a.pdf',
    'http://files.example/a.pdf',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://files.example/a',
  ])('refuses %j', (value) => {
    expect(httpsUrl(value)).toBeUndefined();
  });
});

describe('nameFromUrl', () => {
  it.each([
    ['https://files.example/docs/Q3%20plan.pdf', 'Q3 plan.pdf'],
    ['https://files.example/docs/', 'docs'],
    ['https://files.example/', 'files.example'],
    ['https://files.example/%E0%A4%A', '%E0%A4%A'],
  ])('names %j %j', (value, name) => {
    expect(nameFromUrl(new URL(value))).toBe(name);
  });
});
