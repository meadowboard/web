import { expect, test, type Page } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
  sidebar,
} from './fixtures.ts';

/** Today's local calendar day, moved by `days`, as YYYY-MM-DD. */
function day(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DATES: Record<string, { start_on?: string; due_on?: string }> = {
  // Write the landing page copy: this week.
  i1: { start_on: day(-1), due_on: day(2) },
  // Pick the hero illustration: due only.
  i2: { due_on: day(4) },
  // Register the domain: long ago, outside the window.
  i4: { start_on: day(-120), due_on: day(-110) },
};

const WORKSPACE: SeedRecord[] = [
  ...SAMPLE_WORKSPACE.map((seed) =>
    seed.kind === 'item' && DATES[seed.record.id as string]
      ? { ...seed, record: { ...seed.record, ...DATES[seed.record.id as string] } }
      : seed,
  ),
  {
    kind: 'release',
    record: {
      id: 'r1',
      project_id: 'p1',
      name: 'Launch',
      description_md: '',
      starts_on: null,
      target_on: day(3),
      released_at: null,
      version: 1,
    },
  },
];

async function openTimeline(page: Page) {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  await page
    .getByRole('navigation', { name: 'Views' })
    .getByRole('link', { name: 'Timeline' })
    .click();
  await expect(page).toHaveURL(/\/projects\/WEB\/timeline$/);
  await expect(page.getByRole('list', { name: 'Scheduled items' })).toBeVisible();
}

const scheduled = (page: Page) =>
  page.getByRole('list', { name: 'Scheduled items' }).getByRole('listitem');

test('shows scheduled items with their days, releases and what is not scheduled', async ({
  page,
}) => {
  await openTimeline(page);
  await expect(scheduled(page)).toHaveCount(2);
  await expect(scheduled(page).first()).toContainText('Write the landing page copy');
  await expect(scheduled(page).first()).toContainText(' to ');
  await expect(scheduled(page).nth(1)).toContainText('Pick the hero illustration');
  await expect(scheduled(page).nth(1)).toContainText('due ');
  await expect(page.getByRole('list', { name: 'Releases' })).toContainText('Launch');
  await expect(page.getByText('1 more scheduled item is outside these weeks.')).toBeVisible();
  const unscheduled = page.getByRole('region', { name: /^Not scheduled \(2\)$/ });
  await expect(unscheduled.getByRole('link')).toHaveText([
    'Set up the contact form',
    'Draft the privacy notice',
  ]);
});

test('keyboard only: move the window earlier, back to today, and open an item', async ({
  page,
}) => {
  await openTimeline(page);
  const range = page.getByRole('main').getByRole('heading', { level: 2 }).first();
  const initial = await range.textContent();
  await page.getByRole('button', { name: 'Earlier' }).focus();
  for (let step = 0; step < 8; step++) await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(/^Showing /);
  await expect(range).not.toHaveText(initial ?? '');
  await expect(scheduled(page)).toHaveCount(1);
  await expect(scheduled(page).first()).toContainText('Register the domain');
  await expect(page).toHaveURL(/from=/);

  await page.getByRole('button', { name: 'Today' }).focus();
  await page.keyboard.press('Enter');
  await expect(range).toHaveText(initial ?? '');
  await expect(page).not.toHaveURL(/from=/);

  await scheduled(page).first().getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Write the landing page copy' }),
  ).toBeVisible();
});

test('no horizontal page scroll on a phone; the timeline scrolls in its own region', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openTimeline(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const region = page.getByRole('region', { name: /\d/ }).first();
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('on a phone the titles leave most of the timeline for the days', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await openTimeline(page);
  const region = page.getByRole('region', { name: /\d/ }).first();
  const title = scheduled(page).first().locator('.row-title');
  const regionWidth = (await region.boundingBox())!.width;
  const titleWidth = (await title.boundingBox())!.width;
  expect(titleWidth / regionWidth).toBeLessThanOrEqual(0.45);
  await expect(title.getByRole('link')).toBeVisible();

  // With nothing in the window, the message wraps inside the visible part of the timeline.
  await page.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: 'Later' }).click();
  const none = page.getByText('Nothing is scheduled', { exact: false });
  await expect(none).toBeVisible();
  const box = (await none.boundingBox())!;
  const regionBox = (await region.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(regionBox.x + regionBox.width + 1);
});

for (const theme of THEMES) {
  test(`the timeline has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openTimeline(page);
    await expectNoAxeViolations(page);
  });
}

test('keyboard only: open the Roadmap from the sidebar and an item from it', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/');
  await (await sidebar(page)).getByRole('link', { name: 'Roadmap' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Roadmap' })).toBeVisible();
  const website = page.getByRole('list', { name: 'Scheduled items in Website' });
  await expect(website.getByRole('link')).toHaveText([
    'Write the landing page copy',
    'Pick the hero illustration',
  ]);
  await website.getByRole('link', { name: 'Pick the hero illustration' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i2$/);
});

for (const theme of THEMES) {
  test(`the Roadmap has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, WORKSPACE);
    await page.goto('/roadmap');
    await expect(page.getByRole('list', { name: 'Scheduled items in Website' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
