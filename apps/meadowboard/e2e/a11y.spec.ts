import { test } from '@playwright/test';
import { expectNoAxeViolations, LOCALES, openApp, THEMES } from './fixtures.ts';

for (const theme of THEMES) {
  for (const locale of LOCALES) {
    test(`app shell has no axe violations (${theme.name}, ${locale})`, async ({ page }) => {
      await page.emulateMedia(theme.media);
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
