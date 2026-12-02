import { test } from '@playwright/test';
import { expectNoAxeViolations, LOCALES, openApp, SCHEMES } from './fixtures.ts';

for (const colorScheme of SCHEMES) {
  for (const locale of LOCALES) {
    test(`app shell has no axe violations (${colorScheme}, ${locale})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openApp(page, locale);
      await expectNoAxeViolations(page);
    });
  }
}

test('app shell has no axe violations with the skip link focused', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Tab');
  await expectNoAxeViolations(page);
});
