import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations, THEMES } from './fixtures.ts';

// These tests fake the server with page.route, which a service worker's own requests bypass.
test.use({ serviceWorkers: 'block' });

const JANA = { id: '01938a00-0000-7000-8000-0000000000a1', kind: 'human', display_name: 'Jana' };
const DRAFT = '01938a00-0000-7000-8000-000000000c01';
const DRAFT_SET = {
  id: DRAFT,
  title: 'Support desk',
  rationale_md: null,
  author_actor_id: JANA.id,
  on_behalf_of_actor_id: null,
  status: 'open',
  steps: [{ name: 'createLabel', version: 1, args: { label_id: 'l1', name: 'Billing' } }],
  aliases: {},
  applied_by_actor_id: null,
  applied_at: null,
  applied_config_version: null,
  reverts_change_set_id: null,
  inverse_steps: null,
  created_at: '2026-12-06T10:00:00Z',
  updated_at: '2026-12-06T10:00:00Z',
  version: 1,
};
type Turn = { status: number; body: Record<string, unknown>; delay?: number };

const ANSWER: Turn = {
  status: 200,
  delay: 300,
  body: {
    message: {
      role: 'assistant',
      content:
        'I drafted a **Support** project with a Billing label.\n\n- Statuses: New, Waiting, Done',
    },
    change_set_id: DRAFT,
    tool_calls: 4,
    truncated: false,
  },
};

/** A fake server; the assistant answers with `turns` in order, the last one repeating. */
async function fakeServer(page: Page, turns: Turn[] = [ANSWER]) {
  const requests: Record<string, unknown>[] = [];
  const json = (status: number, body?: unknown) => ({
    status,
    contentType: status >= 400 ? 'application/problem+json' : 'application/json',
    body: body === undefined ? '' : JSON.stringify(body),
  });
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/v1/assistant/setup': {
        requests.push(route.request().postDataJSON() as Record<string, unknown>);
        const turn = turns.length > 1 ? turns.shift()! : turns[0]!;
        if (turn.delay) await new Promise((resolve) => setTimeout(resolve, turn.delay));
        // A stopped request is gone by the time a slow turn answers.
        return route.fulfill(json(turn.status, turn.body)).catch(() => undefined);
      }
      case `/v1/change-sets/${DRAFT}`:
        return route.fulfill(json(200, DRAFT_SET));
      case '/v1/model-providers':
        return route.fulfill(
          json(200, {
            chat: {
              role: 'chat',
              kind: 'anthropic',
              base_url: 'https://models.example.com/v1',
              model: 'big-model',
              has_api_key: true,
              updated_at: '2026-12-01T08:00:00Z',
            },
            embeddings: null,
          }),
        );
      case '/v1/me':
        return route.fulfill(json(200, { actor: JANA, scopes: [], role: 'owner' }));
      case '/v1/sync/snapshot':
        return route.fulfill(
          json(200, {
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
            actors: [JANA],
            fields: [],
          }),
        );
      case '/v1/change-sets':
        return route.fulfill(json(200, { change_sets: [], next_cursor: null }));
      default:
        return route.fulfill(json(404, { reason_key: 'problem.not_found' }));
    }
  });
  await page.routeWebSocket('**/v1/sync/stream**', (ws) => {
    ws.send(JSON.stringify({ type: 'ready', head_seq: 1, heartbeat_seconds: 30 }));
  });
  return requests;
}

async function openAssistant(page: Page) {
  await page.goto('/setup/assistant');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Set up with the assistant' }),
  ).toBeVisible();
}

const log = (page: Page) => page.getByRole('log');

test('keyboard only: describe the team, wait for the draft and open it', async ({ page }) => {
  const requests = await fakeServer(page);
  await openAssistant(page);
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.focus();
  await page.keyboard.type('We are a support team of five.');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Tickets come in by email.');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Setup assistant is working', { exact: true })).toBeVisible();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(
    'Setup assistant is working. This can take up to two minutes.',
  );
  await expect(log(page).getByRole('article')).toHaveCount(2);
  await expect(log(page).getByRole('article').nth(1)).toContainText(
    'Read the workspace and updated the draft in 4 steps',
  );
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('');
  expect(requests[0]).toEqual({
    messages: [
      { role: 'user', content: 'We are a support team of five.\nTickets come in by email.' },
    ],
    locale: 'en',
  });
  const draftTab = page.getByRole('tab', { name: 'Draft · 1 change' });
  await expect(draftTab).toBeVisible();
  await page.getByRole('tab', { name: 'Conversation' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(draftTab).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Draft: Support desk' })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Review and apply' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/changes/${DRAFT}$`));
});

test('a provider failure keeps the message, and Try again sends it', async ({ page }) => {
  const requests = await fakeServer(page, [
    { status: 502, body: { reason_key: 'assistant.provider_failed', detail: 'upstream 500' } },
    ANSWER,
  ]);
  await openAssistant(page);
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('Hello');
  await page.keyboard.press('Enter');
  await expect(
    page.getByText(
      'The model provider didn’t answer (upstream 500). Your message wasn’t answered.',
    ),
  ).toBeVisible();
  await expect(message).toHaveValue('Hello');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(log(page).getByRole('article')).toHaveCount(2);
  expect(requests).toHaveLength(2);
});

test('keyboard only: Escape stops a message and keeps it', async ({ page }) => {
  const requests = await fakeServer(page, [{ ...ANSWER, delay: 20_000 }, ANSWER]);
  await openAssistant(page);
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.focus();
  await page.keyboard.type('We are a support team of five.');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Setup assistant is working', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^Stopped\./)).toBeVisible();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText(/^Stopped\./);
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('We are a support team of five.');
  await expect(log(page).getByRole('article')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(log(page).getByRole('article')).toHaveCount(2);
  expect(requests).toHaveLength(2);
});

test('on a wide screen the draft sits beside the conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await fakeServer(page);
  await openAssistant(page);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByText('Nothing drafted yet.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Message' }).fill('We are a support team.');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Draft: Support desk' })).toBeVisible();
  await expect(page.locator('[data-mb-live="polite"]')).toHaveText('Draft updated: 1 change.');
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeFocused();
  await expectNoAxeViolations(page);
});

for (const theme of THEMES) {
  test(`the assistant has no axe violations (${theme.name})`, async ({ page }) => {
    await page.emulateMedia(theme.media);
    await fakeServer(page);
    await openAssistant(page);
    await expectNoAxeViolations(page);
    await page.getByRole('textbox', { name: 'Message' }).fill('We are a support team.');
    await page.keyboard.press('Enter');
    await expect(log(page).getByRole('article')).toHaveCount(2);
    await expectNoAxeViolations(page);
  });
}

test('the assistant is fully translated in the pseudo-locale', async ({ page }) => {
  await fakeServer(page);
  await page.goto('/setup/assistant?locale=en-XA');
  await expect(page.getByRole('log')).toBeAttached();
  await expect(page.locator('.disclosure')).toBeVisible();
  const untranslated = await page.locator('main').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text || node.parentElement?.closest('[translate="no"], nav')) continue;
      if (!/^⟦.*⟧$/su.test(text)) found.push(text);
    }
    return found;
  });
  expect(untranslated).toEqual([]);
});
