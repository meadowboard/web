import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.backlog',
      name: null,
      category: 'backlog',
      position: 0,
    },
  },
];
const ACCOUNT = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out' as const,
};

function fakeServer(answer: { status: number; body: unknown }) {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) !== '/v1/search/similar') return new Response(null, { status: 404 });
      bodies.push(JSON.parse(init!.body as string));
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  return bodies;
}

async function openDialog(account = true) {
  const mounted = await mountApp({
    path: '/projects/WEB',
    records: records as never[],
    ...(account ? { account: ACCOUNT } : {}),
  });
  await flush();
  await mounted.wrapper
    .findAll('button')
    .find((b) => b.attributes('aria-keyshortcuts') === 'C')!
    .trigger('click');
  await flush();
  return mounted;
}

const check = (wrapper: Awaited<ReturnType<typeof openDialog>>['wrapper']) =>
  wrapper
    .findAll('dialog button')
    .find((b) => b.text() === 'Check for duplicates')!
    .trigger('click');

describe('New item duplicates', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('checks the title against the project on request', async () => {
    const bodies = fakeServer({
      status: 200,
      body: {
        model: 'embed-1',
        results: [
          {
            item: { id: 'i9', project_id: 'p1', number: 9, title: 'Safari login is broken' },
            score: 0.88,
          },
        ],
      },
    });
    const { wrapper } = await openDialog();
    await check(wrapper);
    await flush();
    // Nothing to check without a title.
    expect(bodies).toEqual([]);

    await wrapper.get('dialog input').setValue('Login fails on Safari');
    await check(wrapper);
    await flush();
    expect(bodies).toEqual([{ text: 'Login fails on Safari', project: 'p1', limit: 3 }]);
    const list = wrapper.get('.duplicates ul');
    expect(list.text().replace(/\s+/g, ' ')).toBe('WEB-9 Safari login is broken 88% match');

    // Changing the title clears the answer, which no longer fits it.
    await wrapper.get('dialog input').setValue('Login fails on Safari 18');
    expect(wrapper.find('.duplicates ul').exists()).toBe(false);
    wrapper.unmount();
  });

  it('explains a missing embedding model', async () => {
    fakeServer({ status: 409, body: { reason_key: 'search.embeddings_unavailable' } });
    const { wrapper } = await openDialog();
    await wrapper.get('dialog input').setValue('Login fails');
    await check(wrapper);
    await flush();
    expect(wrapper.get('.duplicates [role="alert"]').text()).toContain('needs an embedding model');
    wrapper.unmount();
  });

  it('is not offered without a server', async () => {
    const { wrapper } = await openDialog(false);
    expect(wrapper.find('.duplicates').exists()).toBe(false);
    wrapper.unmount();
  });
});
