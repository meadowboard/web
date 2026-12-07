import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, LOCALES, THEMES } from './fixtures.ts';
import { ITEMS, publicServer, USER_TEXT } from './public-fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const roadmap = '/p/FIELD';

test('the roadmap shows releases on a trail, then open work and what shipped', async ({ page }) => {
  await publicServer(page);
  await page.goto(`${roadmap}?locale=en`);
  await expect(page.getByRole('heading', { level: 1, name: 'Field notes' })).toBeVisible();
  await expect(page).toHaveTitle('Roadmap · Field notes · Meadowboard');
  await expect(page.getByText('4 done, 3 in progress, 11 not started')).toBeVisible();

  const upcoming = page.getByRole('region', { name: 'Coming up' });
  const trails = upcoming.getByRole('article', { name: '2.4 · Trails' });
  await expect(trails.getByText('2 of 7 items done, 2 in progress')).toBeVisible();
  // The soonest release lists its items; later ones keep them folded.
  await expect(
    trails.getByRole('link', { name: /^Record a walk as a trail.*Done$/ }),
  ).toBeVisible();
  const trips = upcoming.getByRole('article', { name: '2.5 · Shared field trips' });
  await expect(trips.getByRole('link', { name: /Invite people/ })).toBeHidden();
  await trips.locator('summary').click();
  await expect(trips.getByRole('link', { name: /Invite people/ })).toBeVisible();

  const now = page.getByRole('region', { name: /^Now/ });
  await expect(now.getByRole('link')).toHaveText([/Sync photos over a metered connection/]);
  await expect(page.getByRole('region', { name: /^Later/ }).getByRole('link')).toHaveCount(3);

  const shipped = page.getByRole('region', { name: 'Shipped' });
  await expect(shipped.getByText('2.3 · Dark mode')).toBeVisible();
  // Cancelled items are nowhere on the roadmap.
  await expect(page.getByText('Old sync engine')).toHaveCount(0);
});

test('the pages read without credentials, even when this browser is signed in', async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: 'mb_session', value: 'secret', domain: 'localhost', path: '/' },
  ]);
  const server = await publicServer(page);
  await page.goto(`${roadmap}/items/2?locale=en`);
  await expect(page.getByText('Could the pin keep the compass heading too?')).toBeVisible();
  expect(server.requests.length).toBeGreaterThan(0);
  expect(server.requests.filter((request) => request.cookie || request.authorization)).toEqual([]);
  expect(server.requests.map((request) => request.path)).not.toContain('/v1/me');
});

test('the board is read only and opens items', async ({ page }) => {
  await publicServer(page);
  await page.goto(`${roadmap}?locale=en`);
  await page.getByRole('link', { name: 'Board' }).click();
  await expect(page).toHaveURL(/\/p\/FIELD\/board/);
  await expect(page.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');
  const board = page.getByRole('region', { name: 'Board of Field notes' });
  await expect(board.getByRole('heading', { level: 3 })).toHaveText([
    /Backlog\s*5/,
    /To do\s*6/,
    /In progress\s*2/,
    /In review\s*1/,
    /Done\s*4/,
  ]);
  await expect(board.getByRole('button')).toHaveCount(0);
  await board.getByRole('link', { name: 'Pin a note to a point on the trail' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pin a note to a point on the trail' }),
  ).toBeFocused();
  await expect(page).toHaveTitle('FIELD-2 Pin a note to a point on the trail · Meadowboard');
  await expect(page.getByText('In review', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Comments 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Snap pins to the nearest trail point' }).click();
  await expect(page.getByText('Part of')).toBeVisible();
});

test('keyboard only: switch views and open an item', async ({ page }) => {
  await publicServer(page);
  await page.goto(`${roadmap}?locale=en`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Tab'); // Sign in
  await page.keyboard.press('Tab'); // Roadmap
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Board' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/board/);
  // Switching views keeps focus on the link that did it.
  await expect(page.getByRole('link', { name: 'Board' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByText('Embed', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('region', { name: 'Board of Field notes' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Merge notes from two phones without losing either' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Merge notes from two phones without losing either',
    }),
  ).toBeFocused();
});

test('a project that is not public says so and offers sign-in', async ({ page }) => {
  await publicServer(page);
  await page.goto('/p/SECRET?locale=en');
  await expect(
    page.getByRole('heading', { level: 1, name: "This project isn't public" }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute(
    'href',
    '/projects/SECRET',
  );
});

test('offline, the last copy seen on this device is shown with a note', async ({ page }) => {
  const server = await publicServer(page);
  await page.goto(`${roadmap}?locale=en`);
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
  server.offline = true;
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: "You're offline" })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
});

test('offline without a copy, the page says why and offers to try again', async ({ page }) => {
  const server = await publicServer(page);
  server.offline = true;
  await page.goto(`${roadmap}?locale=en`);
  await expect(page.getByRole('heading', { name: "Can't reach the server" })).toBeVisible();
  server.offline = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
});

for (const path of [roadmap, `${roadmap}/board`, `${roadmap}/items/2`]) {
  for (const theme of THEMES) {
    for (const locale of LOCALES) {
      test(`${path} has no axe violations (${theme.name}, ${locale})`, async ({ page }) => {
        await publicServer(page);
        await page.emulateMedia(theme.media);
        await page.goto(`${path}?locale=${locale}`);
        await expect(page.locator('main h1, main h2').first()).toBeAttached();
        await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0);
        await expectNoAxeViolations(page);
      });
    }
  }

  test(`${path} is fully translated in the pseudo-locale, without clipping or sideways scroll`, async ({
    page,
  }) => {
    await publicServer(page);
    await page.goto(`${path}?locale=en-XA`);
    await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0);
    await expect(page.locator('main h1, main h2').first()).toBeAttached();
    const untranslated = await page.evaluate(
      (userText) => {
        const known = new Set(userText);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const found: string[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent?.trim();
          if (!text || node.parentElement?.closest('[translate="no"], script, style')) continue;
          // Dates and times are formatted by Intl, not taken from the catalogue.
          if (node.parentElement?.closest('time')) continue;
          // User data (titles, names) and markdown bodies are not interface text.
          if (known.has(text) || node.parentElement?.closest('.markdown, .mb-markdown')) continue;
          if (!/^⟦.*⟧$/su.test(text) && !/^[·,]$/u.test(text)) found.push(text);
        }
        return found;
      },
      [...USER_TEXT],
    );
    expect(untranslated).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('every item of the fixture is reachable from the roadmap or the board', async ({ page }) => {
  await publicServer(page);
  await page.goto(`${roadmap}/board?locale=en`);
  const board = page.getByRole('region', { name: 'Board of Field notes' });
  const open = ITEMS.filter((item) => !String(item.title).startsWith('Old'));
  await expect(board.locator('li.card')).toHaveCount(open.length);
});
