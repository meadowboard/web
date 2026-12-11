import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const THEMES = [
  { name: 'light', media: { colorScheme: 'light' } },
  { name: 'dark', media: { colorScheme: 'dark' } },
  { name: 'high-contrast light', media: { colorScheme: 'light', contrast: 'more' } },
  { name: 'high-contrast dark', media: { colorScheme: 'dark', contrast: 'more' } },
  { name: 'forced colours', media: { forcedColors: 'active' } },
] as const;

/**
 * Minimum target sizes in CSS pixels for each density: default controls (`--mb-control-md`) and
 * controls in dense rows (`--mb-control-sm`). All stay at or above the 24px minimum of WCAG 2.5.8;
 * comfortable keeps the preferred 44px.
 */
export const DENSITIES = [
  { density: 'compact', target: 28, dense: 24 },
  { density: 'comfortable', target: 44, dense: 36 },
] as const;

export async function openPlayground(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function expectNoAxeViolations(page: Page, include?: string): Promise<void> {
  // Contrast is measured on what is painted, so an element still fading in reads as faint.
  // Check once every transition and finite animation has finished (a spinner never does).
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );
  let builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
  ]);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  expect(
    results.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
  ).toEqual([]);
}

/** Pulls a sheet down by its grab bar with the pointer, in small steps, then lets go. */
export async function pullDown(page: Page, grab: Locator, distance: number): Promise<void> {
  const box = (await grab.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(x, y + (distance * step) / 10);
  }
  // A pause before letting go, so the release is not a flick.
  await page.waitForTimeout(150);
  await page.mouse.move(x, y + distance);
  await page.mouse.up();
}
