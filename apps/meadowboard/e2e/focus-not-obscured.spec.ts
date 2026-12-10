import { expect, test } from '@playwright/test';
import { openApp, SAMPLE_WORKSPACE, seedLocalData } from './fixtures.ts';

/**
 * WCAG 2.4.11 Focus Not Obscured (Minimum): moving focus with Tab and Shift+Tab never leaves the
 * focused control wholly under a sticky or fixed bar (top bars, group headers, the phone's bar of
 * destinations). A short viewport makes the pages scroll.
 */
const PAGES = [
  '/',
  '/inbox',
  '/projects',
  '/projects/WEB',
  '/projects/WEB/backlog',
  '/projects/WEB/board',
  '/projects/WEB/table',
  '/projects/WEB/timeline',
  '/projects/WEB/releases',
  '/projects/WEB/settings',
  '/projects/WEB/items/i2',
  '/preferences',
  '/roadmap',
  '/views',
];

test('no sticky or fixed bar hides the focused control', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 });
  await openApp(page);
  await seedLocalData(page, SAMPLE_WORKSPACE);
  const hidden = new Set<string>();
  for (const url of PAGES) {
    await page.goto(url);
    await expect(page.locator('main')).toBeVisible();
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let step = 0; step < 50; step++) {
        await page.keyboard.press(key);
        const covered = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          if (!active || active === document.body) return undefined;
          const box = active.getBoundingClientRect();
          if (box.height === 0) return undefined;
          // What a pointer at its centre reaches: the control itself, or a bar drawn over it.
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          if (!top || active.contains(top) || top.contains(active)) return undefined;
          const bar = [...document.querySelectorAll('body *')].find((el) => {
            const style = getComputedStyle(el);
            if (style.position !== 'sticky' && style.position !== 'fixed') return false;
            if (style.visibility === 'hidden' || el.contains(active)) return false;
            const b = el.getBoundingClientRect();
            return (
              box.top >= b.top - 1 &&
              box.bottom <= b.bottom + 1 &&
              box.left >= b.left - 1 &&
              box.right <= b.right + 1
            );
          });
          if (!bar) return undefined;
          const name = active.getAttribute('aria-label') ?? active.textContent ?? active.tagName;
          return `${name.trim().slice(0, 40)} under .${bar.className}`;
        });
        if (covered) hidden.add(`${url} (${key}): ${covered}`);
      }
    }
  }
  expect([...hidden]).toEqual([]);
});
