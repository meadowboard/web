import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const EMBEDDINGS = {
  role: 'embeddings',
  kind: 'openai_compatible',
  base_url: 'http://localhost:11434/v1',
  model: 'nomic-embed-text',
  dimensions: null,
  has_api_key: false,
  updated_at: '2026-12-01T08:00:00Z',
  reembed: { done: 120, total: 1500 },
};

type Call = { path: string; method: string; body?: Record<string, unknown> };

/** A fake server. `forbidden` answers 403; `failTest` fails every save's test request. */
function fakeServer(options: { forbidden?: boolean; failTest?: boolean } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ path, method, body });
      if (options.forbidden) return json({ reason_key: 'permission.denied' }, 403);
      if (method === 'GET' && path === '/v1/model-providers')
        return json({ chat: null, embeddings: EMBEDDINGS });
      if (method === 'PUT') {
        if (options.failTest)
          return json({ reason_key: 'model_provider.unreachable', detail: 'HTTP 401' }, 422);
        return json({
          role: path.split('/').at(-1),
          ...body,
          has_api_key: typeof body.api_key === 'string',
          updated_at: '2026-12-05T08:00:00Z',
          reembed: null,
        });
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

async function open() {
  const mounted = await mountApp({
    path: '/models',
    account: { account: { host: 'acme.test', actorId: 'a1' }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

const sections = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper.findAll('main section');
const dialogButton = (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], text: string) =>
  wrapper
    .get('dialog[open]')
    .findAll('button')
    .find((b) => b.text() === text)!;

describe('ModelsView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows each slot, and where a configured one sends data', async () => {
    fakeServer();
    const { wrapper } = await open();
    expect(wrapper.get('main h1').text()).toBe('AI models');
    const [chat, embeddings] = sections(wrapper);
    expect(chat!.text()).toContain('Not set up.');
    expect(embeddings!.text()).toContain('nomic-embed-text');
    expect(embeddings!.text()).toContain('Sends data to');
    expect(embeddings!.text()).toContain('localhost:11434');
    expect(embeddings!.text()).toContain('120 of 1,500 done');
    expect(wrapper.get('nav[aria-label="Settings"] .wide a[aria-current="page"]').text()).toBe(
      'AI models',
    );
    wrapper.unmount();
  });

  it('sets up a chat model, sending the key once', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Set up Chat"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    await dialog.get('select').setValue('anthropic');
    expect(dialog.get<HTMLInputElement>('input[type="url"]').element.value).toBe(
      'https://api.anthropic.com',
    );
    await dialogButton(wrapper, 'Test and save').trigger('click');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(dialog.text()).toContain("Enter the model's name.");
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([]);

    const inputs = dialog.findAll<HTMLInputElement>('input:not([type="checkbox"])');
    await inputs[1]!.setValue('claude-haiku-5-5');
    await dialog.get('input[type="password"]').setValue('sk-secret');
    await dialog.get('form').trigger('submit');
    await flush();
    expect(calls.at(-1)).toEqual({
      path: '/v1/model-providers/chat',
      method: 'PUT',
      body: {
        kind: 'anthropic',
        base_url: 'https://api.anthropic.com',
        model: 'claude-haiku-5-5',
        api_key: 'sk-secret',
      },
    });
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(sections(wrapper)[0]!.text()).toContain('claude-haiku-5-5');
    expect(sections(wrapper)[0]!.text()).toContain('Stored');
    wrapper.unmount();
  });

  it('keeps a stored key unless told otherwise, and says why a test failed', async () => {
    const calls = fakeServer({ failTest: true });
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Change model for Similar items"]').trigger('click');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    // A local model without a key: the box is ticked and no key field shows.
    expect(dialog.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(true);
    expect(dialog.find('input[type="password"]').exists()).toBe(false);
    await dialog.get('form').trigger('submit');
    await flush();
    expect(calls.at(-1)?.body).toEqual({
      kind: 'openai_compatible',
      base_url: 'http://localhost:11434/v1',
      model: 'nomic-embed-text',
      api_key: null,
    });
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'The test request failed (HTTP 401). Check the address, model and key.',
    );
    expect(wrapper.find('dialog[open]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('removes a model after confirming', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    await wrapper.get('button[aria-label="Remove model for Similar items"]').trigger('click');
    await flush();
    expect(wrapper.get('dialog[open]').text()).toContain('Remove the Similar items model?');
    await dialogButton(wrapper, 'Remove model').trigger('click');
    await flush();
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/model-providers/embeddings',
      method: 'DELETE',
    });
    expect(sections(wrapper)[1]!.text()).toContain('Not set up.');
    wrapper.unmount();
  });

  it('tells members that only admins can see the models', async () => {
    fakeServer({ forbidden: true });
    const { wrapper } = await open();
    expect(wrapper.text()).toContain('Only owners and admins');
    expect(wrapper.text()).not.toContain('Not set up.');
    expect(wrapper.find('main button:not(.mb-help-tip__button)').exists()).toBe(false);
    wrapper.unmount();
  });
});
