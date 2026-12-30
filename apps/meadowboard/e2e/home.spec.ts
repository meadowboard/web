import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
  sidebar,
} from './fixtures.ts';

/** The sample workspace, with recent changes to two items. */
const WORKSPACE = SAMPLE_WORKSPACE.map((row) =>
  row.kind === 'item' && (row.record.id === 'i1' || row.record.id === 'i3')
    ? { ...row, record: { ...row.record, updated_at: new Date().toISOString() } }
    : row,
);

test('starts on For you, and the sidebar leads there and back', async ({ page }) => {
  await openApp(page, 'en', '/');
  await expect(page).toHaveURL(/\/\?locale=en$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('For you');
  await expect(page).toHaveTitle('For you · Meadowboard');
  await expect(page.getByRole('main')).toContainText('Nothing assigned to you');
  await (await sidebar(page)).getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  // For you is in the main navigation everywhere: the sidebar, or the bar on a phone.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'For you' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'For you' })).toBeFocused();
});

test('keyboard only: open a recently updated item', async ({ page }) => {
  await openApp(page, 'en', '/');
  await seedLocalData(page, WORKSPACE);
  const recent = page.getByRole('region', { name: 'Recently updated' });
  await expect(recent.getByRole('link')).toHaveText([
    /Write the landing page copy|Set up the contact form/,
    /Write the landing page copy|Set up the contact form/,
  ]);
  await recent.getByRole('link', { name: 'Set up the contact form' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/items\/i3$/);
});

test('keyboard only: what was opened shows on For you and first in the palette', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, WORKSPACE);
  await page.goto('/projects/WEB/board');
  await expect(page.getByRole('heading', { level: 1, name: 'Website' })).toBeVisible();
  await page.goto('/projects/WEB/items/i2');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pick the hero illustration' }),
  ).toBeVisible();
  await page.goto('/');
  const opened = page.getByRole('region', { name: 'Recently opened' });
  await expect(opened.getByRole('link')).toHaveText([
    'Pick the hero illustration',
    'Board in Website',
  ]);
  await page.reload();
  await expect(opened.getByRole('link')).toHaveText([
    'Pick the hero illustration',
    'Board in Website',
  ]);

  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: 'Go to' });
  const recent = dialog.getByRole('group', { name: 'Recent' });
  await expect(recent.getByRole('option')).toHaveText([
    /^WEB-2 Pick the hero illustration Website, /,
    'Website Board of project WEB',
  ]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/projects\/WEB\/board$/);
  await expectNoAxeViolations(page);
});

test('proposals waiting for review come first, and the sidebar counts unread', async ({ page }) => {
  await openApp(page, 'en', '/');
  const now = new Date().toISOString();
  await seedLocalData(page, [
    ...WORKSPACE,
    {
      kind: 'proposal',
      record: {
        id: 'pr1',
        item_id: 'i3',
        proposer_actor_id: 'a2',
        mutation: { name: 'setStatus', version: 1, args: {} },
        status: 'open',
        created_at: now,
        version: 1,
      },
    },
    {
      kind: 'notification',
      record: {
        id: 'n1',
        reason: 'review_requested',
        event: {
          type: 'proposal.created',
          actor: { id: 'a2', kind: 'agent' },
          subject: { kind: 'proposal', id: 'pr1' },
          occurred_at: now,
        },
        item_id: 'i3',
        created_at: now,
        read_at: null,
        version: 1,
      },
    },
  ]);
  const review = page.getByRole('region', { name: 'Waiting for your review' });
  await expect(review.getByRole('link')).toHaveText([
    'Change the status of Set up the contact form',
  ]);
  await expect(review).toContainText('Proposed by Triage bot');
  const inbox = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Inbox/ });
  await expect(inbox).toHaveAccessibleName(/Inbox\s*1 unread/);
  await expectNoAxeViolations(page);
  await review.getByRole('link').click();
  await expect(page).toHaveURL(/\/inbox$/);
});

test('the sidebar links to teams and to people and agents', async ({ page }) => {
  await openApp(page);
  await (await sidebar(page)).getByRole('link', { name: 'Teams', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Teams' })).toBeVisible();
  await (await sidebar(page)).getByRole('link', { name: 'People and agents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'People and agents' })).toBeVisible();
});

for (const theme of THEMES) {
  test(`For you has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await openApp(page, 'en', '/');
    await seedLocalData(page, WORKSPACE);
    await expect(page.getByRole('region', { name: 'Recently updated' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
