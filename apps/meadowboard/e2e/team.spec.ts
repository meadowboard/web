import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
  sidebar,
} from './fixtures.ts';

/** The sample workspace, with the contact form assigned to the triage bot. */
const WORKSPACE: SeedRecord[] = SAMPLE_WORKSPACE.map((row) =>
  row.kind === 'item' && row.record.id === 'i3'
    ? { kind: 'item', record: { ...row.record, assignee_actor_id: 'a2' } }
    : row,
);

test('keyboard only: open the team, then an agent, then one of its items', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await (await sidebar(page)).getByRole('link', { name: 'People and agents' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'People and agents' })).toBeFocused();
  const agents = page.getByRole('region', { name: 'Agents' });
  const bot = agents.getByRole('link', { name: 'Triage bot' });
  await expect(bot).toHaveAccessibleDescription(/open item/);
  await bot.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Triage bot' })).toBeFocused();
  await expect(page).toHaveTitle('Triage bot · Meadowboard');
  const link = page.getByRole('region', { name: 'Website' }).getByRole('link');
  await expect(link).toHaveText('WEB-3 Set up the contact form');
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
});

test('the palette finds people and agents', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.getByRole('button', { name: 'Go to…' }).click();
  await page.keyboard.type('alex');
  await expect(page.getByRole('option', { name: 'Alex Novak Person' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Alex Novak' })).toBeFocused();
});

test('avatars show the initials on top of their shape', async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/team');
  const avatars = page.locator('.actor-link .avatar');
  await expect(avatars.first()).toBeVisible();
  // Each kind of shape (person, agent, app) must look different without its initials.
  for (const kind of ['human', 'agent']) {
    const avatar = page.locator(`.actor-link .avatar--${kind}`).first();
    const withInitials = await avatar.screenshot();
    await avatar.evaluate((element) => element.setAttribute('data-initials', ''));
    const withoutInitials = await avatar.screenshot();
    expect(withInitials.equals(withoutInitials), kind).toBe(false);
  }
});

test('the work counts form a column beside the names, and go under them on a phone', async ({
  page,
}, testInfo) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/team');
  // Where the first character of an element's text starts.
  const textStart = (selector: string, index: number) =>
    page
      .locator(`.actor-link ${selector}`)
      .nth(index)
      .evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const rect = range.getClientRects()[0];
        return { left: rect?.left ?? Number.NaN, top: rect?.top ?? Number.NaN };
      });
  const name = await textStart('.actor-name', 0);
  const work = await textStart('.actor-work', 0);
  if (testInfo.project.name === 'phone') {
    expect(Math.abs(work.left - name.left)).toBeLessThan(1);
    expect(work.top).toBeGreaterThan(name.top);
  } else {
    expect(work.left).toBeGreaterThan(name.left);
    // Each row's counts start at the same place.
    const next = await textStart('.actor-work', 1);
    expect(Math.abs(next.left - work.left)).toBeLessThan(1);
  }
});

test("an avatar's shape fills the avatar, also in an item row", async ({ page }) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB');
  const avatar = page.locator('.slot .avatar').first();
  await expect(avatar).toBeVisible();
  const box = await avatar.boundingBox();
  const shape = await avatar.locator('.shape').boundingBox();
  expect(shape?.width).toBeCloseTo(box?.width ?? 0, 0);
  expect(shape?.height).toBeCloseTo(box?.height ?? 0, 0);
});

for (const theme of THEMES) {
  test(`the team pages have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, WORKSPACE);
    await page.goto('/team');
    await expect(page.getByRole('heading', { level: 1, name: 'People and agents' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('link', { name: 'Alex Novak' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Alex Novak' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
