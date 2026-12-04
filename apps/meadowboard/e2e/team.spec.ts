import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  type SeedRecord,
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
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'People and agents' })
    .focus();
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
