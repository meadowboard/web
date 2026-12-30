import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const ME = {
  actor: { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' },
  scopes: [],
  role: 'admin',
};
const SNAPSHOT = {
  seq: 1,
  projects: [],
  statuses: [],
  labels: [],
  cycles: [],
  releases: [],
  teams: [],
  views: [],
  favorites: [],
  preferences: {},
  items: [],
  item_links: [],
  comments: [],
  attachments: [],
  actors: [ME.actor],
};
const EMBEDDINGS = {
  role: 'embeddings',
  kind: 'openai_compatible',
  base_url: 'https://models.example.com/v1',
  model: 'text-embedding-3-small',
  dimensions: 512,
  has_api_key: true,
  updated_at: '2026-12-01T08:00:00Z',
  reembed: null,
};

/** A fake server where Jana is an admin and only the embeddings slot is set up. */
async function fakeServer(page: Page) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  let slots: Record<string, unknown> = { chat: null, embeddings: EMBEDDINGS };
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname.startsWith('/v1/model-providers/')) {
      const role = url.pathname.split('/').at(-1)!;
      const body = method === 'PUT' ? route.request().postDataJSON() : undefined;
      writes.push({ method, path: url.pathname, body });
      if (method === 'DELETE') {
        slots = { ...slots, [role]: null };
        return route.fulfill({ status: 204 });
      }
      const saved = {
        role,
        ...body,
        has_api_key: typeof body.api_key === 'string',
        updated_at: '2026-12-05T08:00:00Z',
        reembed: null,
      };
      slots = { ...slots, [role]: saved };
      return route.fulfill(json(200, saved));
    }
    switch (url.pathname) {
      case '/v1/me':
        return route.fulfill(json(200, ME));
      case '/v1/sync/snapshot':
        return route.fulfill(json(200, SNAPSHOT));
      case '/v1/model-providers':
        return route.fulfill(json(200, slots));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (socket) => {
    socket.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return writes;
}

async function openModels(page: Page) {
  await page.goto('/models');
  await expect(page.getByRole('heading', { level: 1, name: 'AI models' })).toBeVisible();
  await expect(page.getByText('text-embedding-3-small')).toBeVisible();
}

test('keyboard only: set up a chat model', async ({ page }) => {
  const writes = await fakeServer(page);
  await openModels(page);
  await page.getByRole('button', { name: 'Set up Chat' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Chat model' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Provider', { exact: true }).selectOption('anthropic');
  await dialog.getByLabel('Model', { exact: true }).focus();
  await page.keyboard.type('claude-haiku-5-5');
  await dialog.getByLabel('API key', { exact: true }).focus();
  await page.keyboard.type('sk-example');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Chat' })).toBeFocused();
  await expect(page.getByText('claude-haiku-5-5')).toBeVisible();
  expect(writes).toEqual([
    {
      method: 'PUT',
      path: '/v1/model-providers/chat',
      body: {
        kind: 'anthropic',
        base_url: 'https://api.anthropic.com',
        model: 'claude-haiku-5-5',
        api_key: 'sk-example',
      },
    },
  ]);
});

test('keyboard only: change a model keeping its key, then remove it', async ({ page }) => {
  const writes = await fakeServer(page);
  await openModels(page);
  await page.getByRole('button', { name: 'Change model for Similar items' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Similar items model' });
  await expect(dialog.getByText('Leave empty to keep the stored key.')).toBeVisible();
  await dialog.getByLabel('Vector size (optional)').fill('256');
  await dialog.getByRole('button', { name: 'Test and save' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(writes.at(-1)?.body).toEqual({
    kind: 'openai_compatible',
    base_url: 'https://models.example.com/v1',
    model: 'text-embedding-3-small',
    dimensions: 256,
  });

  await page.getByRole('button', { name: 'Remove model for Similar items' }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Remove the Similar items model?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Set up Similar items' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Similar items' })).toBeFocused();
  expect(writes.at(-1)).toMatchObject({ method: 'DELETE', path: '/v1/model-providers/embeddings' });
});

for (const theme of THEMES) {
  test(`AI models have no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openModels(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Change model for Similar items' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}

test('AI models are fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/models?locale=en-XA');
  await expect(page.getByText('text-embedding-3-small')).toBeVisible();
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
