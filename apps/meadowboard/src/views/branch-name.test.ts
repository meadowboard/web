import { describe, expect, it } from 'vite-plus/test';
import { branchName } from './branch-name.ts';

describe('branchName', () => {
  it.each([
    ['WEB-12', 'Fix the login page', 'web-12-fix-the-login-page'],
    ['WEB-12', 'Přidat české překlady', 'web-12-pridat-ceske-preklady'],
    ['WEB-12', "Don't break: the API (v2)!", 'web-12-don-t-break-the-api-v2'],
    ['WEB-12', '日本語のタイトル', 'web-12'],
    ['WEB-12', '   ', 'web-12'],
    [
      'API-3',
      'Make every endpoint return problem details with a translated reason key',
      'api-3-make-every-endpoint-return-problem',
    ],
  ])('%s %j gives %s', (reference, title, expected) => {
    expect(branchName(reference, title)).toBe(expected);
  });
});
