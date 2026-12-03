import { expect, test } from '@playwright/test';
import {
  expectNoAxeViolations,
  openApp,
  SAMPLE_WORKSPACE,
  seedLocalData,
  THEMES,
} from './fixtures.ts';

test('the web app manifest describes an installable app', async ({ page, request }) => {
  await openApp(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();

  const manifest = await (await request.get(href ?? '')).json();
  expect(manifest).toMatchObject({ name: 'Meadowboard', start_url: '/', display: 'standalone' });
  const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(
    true,
  );
});

test('the app starts without a network connection after the first visit', async ({
  page,
  context,
}) => {
  await openApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The first visit installs the service worker; the next load is served through it.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  for (const locale of ['en', 'en-XA']) {
    await openApp(page, locale);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await context.setOffline(false);
});

for (const theme of THEMES) {
  test(`the header says when changes are waiting and when the app is offline (${theme.name})`, async ({
    page,
    context,
  }) => {
    await page.emulateMedia(theme.media);
    await openApp(page);
    await seedLocalData(page, SAMPLE_WORKSPACE);
    await page.goto('/projects/WEB');
    const header = page.getByRole('banner');
    await page.getByRole('button', { name: 'New item' }).click();
    await page.getByRole('textbox', { name: 'Title' }).fill('Check the footer links');
    await page.getByRole('textbox', { name: 'Title' }).press('Enter');
    await expect(header).toContainText('1 change waiting to sync');

    await context.setOffline(true);
    await expect(header).toContainText('Offline · 1 change kept on this device');
    await expect(page.getByRole('status')).toHaveText(
      "You're offline. Changes are kept on this device and sync when you're back online.",
    );
    await expectNoAxeViolations(page);
    await context.setOffline(false);
    await expect(page.getByRole('status')).toHaveText('Back online.');
    await expect(header).toContainText('1 change waiting to sync');
  });
}
