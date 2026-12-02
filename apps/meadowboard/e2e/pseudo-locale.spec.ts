import { expect, test } from '@playwright/test';
import { openApp } from './fixtures.ts';

test('every visible string is translated in the pseudo-locale', async ({ page }) => {
  await openApp(page, 'en-XA');

  const untranslated = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });

  expect(untranslated).toEqual([]);
});

test('no text is clipped in the pseudo-locale', async ({ page }) => {
  await openApp(page, 'en-XA');

  const clipped = await page.evaluate(() =>
    [...document.body.querySelectorAll<HTMLElement>('*')]
      .filter((element) => {
        if (!element.textContent?.trim()) return false;
        const style = getComputedStyle(element);
        const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
        return (
          clips &&
          (element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1)
        );
      })
      .map((element) => element.outerHTML.slice(0, 120)),
  );

  expect(clipped).toEqual([]);
});

test('the page has no horizontal scroll in the pseudo-locale', async ({ page }) => {
  await openApp(page, 'en-XA');

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
