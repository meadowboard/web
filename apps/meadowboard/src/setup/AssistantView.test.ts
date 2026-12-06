import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { resetMeForTests } from '../connection/me.ts';
import { flush, mountApp } from '../test-utils.ts';

const ME = 'a1';
type Turn = { status: number; body: Record<string, unknown>; headers?: Record<string, string> };

function fakeServer(role: string, turns: Turn[]) {
  const requests: Record<string, unknown>[] = [];
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': status >= 400 ? 'application/problem+json' : 'application/json',
        ...headers,
      },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = String(input);
      if (path === '/v1/me') return json({ actor: { id: ME, kind: 'human' }, scopes: [], role });
      if (path === '/v1/model-providers')
        return json({
          chat: {
            role: 'chat',
            kind: 'anthropic',
            base_url: 'https://models.example.com/v1',
            model: 'big-model',
            has_api_key: true,
            updated_at: '2026-12-01T08:00:00Z',
          },
          embeddings: null,
        });
      if (path === '/v1/assistant/setup') {
        requests.push(JSON.parse(init!.body as string));
        const turn = turns.length > 1 ? turns.shift()! : turns[0]!;
        return json(turn.body, turn.status, turn.headers);
      }
      if (path === `/v1/change-sets/${DRAFT.id}`) return json(DRAFT);
      return new Response(null, { status: 404 });
    }),
  );
  return requests;
}

async function open() {
  const mounted = await mountApp({
    path: '/setup/assistant',
    account: { account: { host: 'acme.test', actorId: ME }, signOut: async () => 'signed-out' },
  });
  await flush();
  await flush();
  return mounted;
}

const DRAFT = {
  id: '0193c9e2-0000-7000-8000-00000000c501',
  title: 'Support desk',
  rationale_md: null,
  author_actor_id: ME,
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

type Wrapper = Awaited<ReturnType<typeof open>>['wrapper'];
async function say(wrapper: Wrapper, text: string) {
  await wrapper.get('main textarea').setValue(text);
  await wrapper.get('main textarea').trigger('keydown', { key: 'Enter' });
  for (let i = 0; i < 4; i++) await flush();
}
const log = (wrapper: Wrapper) =>
  wrapper.findAll('[role="log"] article').map((a) => [a.get('h2').text(), a.text()]);

const ANSWER = {
  status: 200,
  body: {
    message: { role: 'assistant', content: 'I drafted **two projects**.' },
    change_set_id: '0193c9e2-0000-7000-8000-00000000c501',
    tool_calls: 3,
    truncated: false,
  },
};

describe('AssistantView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetMeForTests();
    sessionStorage.clear();
    document.body.innerHTML = '';
  });

  it('sends with Enter, appends the answer and links to the draft', async () => {
    const requests = fakeServer('owner', [ANSWER]);
    const { wrapper } = await open();
    expect(wrapper.text()).toContain('Sent to big-model at models.example.com');
    await say(wrapper, 'We are a support team');
    expect(requests).toEqual([
      { messages: [{ role: 'user', content: 'We are a support team' }], locale: 'en' },
    ]);
    const entries = log(wrapper);
    expect(entries.map(([author]) => author)).toEqual(['You', 'Setup assistant']);
    expect(entries[1]![1]).toContain('I drafted two projects.');
    expect(entries[1]![1]).toContain('Read the workspace and updated the draft in 3 steps');
    expect(wrapper.get<HTMLTextAreaElement>('main textarea').element.value).toBe('');
    const tabs = wrapper.findAll('[role="tab"]').map((tab) => tab.text());
    expect(tabs).toEqual(['Conversation', 'Draft · 1 change']);
    expect(wrapper.get('.draft h2').text()).toBe('Draft: Support desk');
    expect(wrapper.get('.draft .review-link').attributes('href')).toBe(
      '/changes/0193c9e2-0000-7000-8000-00000000c501',
    );

    await say(wrapper, 'Add a Billing label');
    expect(requests[1]).toMatchObject({
      change_set_id: '0193c9e2-0000-7000-8000-00000000c501',
      messages: [{ role: 'user' }, { role: 'assistant' }, { role: 'user' }],
    });
    wrapper.unmount();
  });

  it('keeps the message after a provider failure, keeps the draft, and retries', async () => {
    const requests = fakeServer('admin', [
      {
        status: 502,
        body: {
          reason_key: 'assistant.provider_failed',
          detail: 'upstream 500',
          change_set_id: '0193c9e2-0000-7000-8000-00000000c502',
        },
      },
      ANSWER,
    ]);
    const { wrapper } = await open();
    await say(wrapper, 'Hello');
    expect(wrapper.findAll('.failure p').map((p) => p.text())).toEqual([
      'The model provider didn’t answer (upstream 500). Your message wasn’t answered.',
      'The draft so far is kept.',
    ]);
    expect(wrapper.get<HTMLTextAreaElement>('main textarea').element.value).toBe('Hello');
    expect(log(wrapper)).toEqual([]);
    await wrapper
      .findAll('.failure button')
      .find((b) => b.text() === 'Try again')!
      .trigger('click');
    for (let i = 0; i < 4; i++) await flush();
    expect(requests[1]).toMatchObject({ change_set_id: '0193c9e2-0000-7000-8000-00000000c502' });
    expect(wrapper.find('.failure').exists()).toBe(false);
    expect(log(wrapper)).toHaveLength(2);
    wrapper.unmount();
  });

  it('says when no chat model is set up, with a link to set one up', async () => {
    fakeServer('owner', [{ status: 409, body: { reason_key: 'assistant.chat_unavailable' } }]);
    const { wrapper } = await open();
    await say(wrapper, 'Hello');
    expect(wrapper.get('.failure').text()).toContain('No chat model is set up.');
    expect(wrapper.get('.failure a').attributes('href')).toBe('/models');
    wrapper.unmount();
  });

  it('fills the composer from an example without sending', async () => {
    const requests = fakeServer('owner', [ANSWER]);
    const { wrapper } = await open();
    await wrapper.get('.examples button').trigger('click');
    await flush();
    expect(wrapper.get<HTMLTextAreaElement>('main textarea').element.value).toMatch(
      /^We are a support team of five/,
    );
    expect(requests).toEqual([]);
    wrapper.unmount();
  });

  it('keeps the conversation across a reload', async () => {
    fakeServer('owner', [ANSWER]);
    const first = await open();
    await say(first.wrapper, 'We are a support team');
    first.wrapper.unmount();
    const second = await open();
    expect(log(second.wrapper)).toHaveLength(2);
    second.wrapper.unmount();
  });

  it('is not found for members', async () => {
    fakeServer('member', [ANSWER]);
    const { wrapper } = await open();
    expect(wrapper.find('main textarea').exists()).toBe(false);
    expect(wrapper.get('main h1').text()).not.toBe('Set up with the assistant');
    wrapper.unmount();
  });
});
