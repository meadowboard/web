import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openPlayground, THEMES } from './fixtures.ts';

const transformOf = (page: import('@playwright/test').Page, name: string) =>
  page.locator(`[data-icon="${name}"] svg`).evaluate((svg) => getComputedStyle(svg).transform);

test('icons that point in the reading direction mirror in right-to-left layouts', async ({
  page,
}) => {
  await openPlayground(page, '?dir=rtl');
  expect(await transformOf(page, 'chevron-end')).toBe('matrix(-1, 0, 0, 1, 0, 0)');
  expect(await transformOf(page, 'check')).toBe('none');
  await openPlayground(page);
  expect(await transformOf(page, 'chevron-end')).toBe('none');
});

test('icons are hidden from assistive technology and sized by the density', async ({ page }) => {
  await openPlayground(page, '?density=comfortable');
  const icon = page.locator('[data-icon="inbox"] svg');
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  expect((await icon.boundingBox())?.width).toBe(20);
  await openPlayground(page, '?density=compact');
  expect((await page.locator('[data-icon="inbox"] svg').boundingBox())?.width).toBe(16);
});

for (const theme of THEMES) {
  test(`the icon gallery has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openPlayground(page);
    await expectNoAxeViolations(page, '#icons');
  });
}
