import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, openApp, SAMPLE_WORKSPACE, seedLocalData } from './fixtures.ts';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 86_400_000;

test('keyboard only: review lists the longest waiting first, with how long each waited', async ({
  page,
}) => {
  await openApp(page);
  await seedLocalData(page, [
    // The Website project works the Relay way, with In review as its review status.
    ...SAMPLE_WORKSPACE.map((r) => {
      if (r.kind === 'project' && r.record.id === 'p1')
        return { ...r, record: { ...r.record, method: 'relay' } };
      if (r.kind === 'status' && r.record.id === 's5')
        return { ...r, record: { ...r.record, category: 'review', wip_limit: 3 } };
      if (r.kind === 'item' && r.record.id === 'i1')
        return {
          ...r,
          record: { ...r.record, status_id: 's5', status_changed_at: ago(3_600_000 * 2 + 60_000) },
        };
      if (r.kind === 'item' && r.record.id === 'i3')
        return {
          ...r,
          record: { ...r.record, status_id: 's5', status_changed_at: ago(2 * DAY + 60_000) },
        };
      return r;
    }),
  ]);
  await page.goto('/projects/WEB/queues');
  const review = page.getByRole('region', { name: /^Review/ });
  await expect(review.getByRole('listitem')).toHaveText([
    /Set up the contact form\s*Waiting 2 days/,
    /Write the landing page copy\s*Waiting 2 hours/,
  ]);
  await expectNoAxeViolations(page);

  const first = review.getByRole('link', { name: 'Set up the contact form' });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up the contact form' }),
  ).toBeVisible();
});
