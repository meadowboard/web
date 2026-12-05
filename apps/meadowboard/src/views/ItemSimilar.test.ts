import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const item = (id: string, number: number, title: string) => ({
  kind: 'item',
  record: { id, project_id: 'p1', number, title, status_id: 's1', version: 1 },
});
const RECORDS = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  item('i1', 1, 'Login fails on Safari'),
  item('i2', 2, 'Safari users cannot sign in'),
  item('i3', 3, 'Sign-in page is slow'),
];
const ACCOUNT = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out' as const,
};

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

function fakeServer(answer: { status: number; body: unknown }) {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input) !== '/v1/search/similar') return new Response(null, { status: 404 });
      bodies.push(JSON.parse(init!.body as string));
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: {
          'content-type': answer.status >= 400 ? 'application/problem+json' : 'application/json',
        },
      });
    }),
  );
  return bodies;
}

const RESULTS = {
  model: 'embed-1',
  results: [
    {
      item: { id: 'i2', project_id: 'p1', number: 2, title: 'Safari users cannot sign in' },
      score: 0.93,
    },
    { item: { id: 'i3', project_id: 'p1', number: 3, title: 'Sign-in page is slow' }, score: 0.81 },
  ],
};

const section = (wrapper: Wrapper) =>
  wrapper.findAll('section').find((s) => s.find('h2').text() === 'Similar items')!;
const button = (wrapper: Wrapper, text: string) =>
  section(wrapper)
    .findAll('button')
    .find((b) => b.text() === text)!;

async function open() {
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: RECORDS as never[],
    account: ACCOUNT,
  });
  await flush();
  return mounted;
}

describe('Similar items', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('searches only when asked, and marks a duplicate', async () => {
    const bodies = fakeServer({ status: 200, body: RESULTS });
    const { wrapper } = await open();
    expect(bodies).toEqual([]);
    await button(wrapper, 'Find similar items').trigger('click');
    await flush();
    expect(bodies).toEqual([{ item_id: 'i1', limit: 5 }]);
    const rows = section(wrapper).findAll('li');
    expect(rows.map((row) => row.find('.target').text().replace(/\s+/g, ' '))).toEqual([
      'WEB-2 Safari users cannot sign in',
      'WEB-3 Sign-in page is slow',
    ]);
    expect(rows[0]!.find('.score').text()).toBe('93% match');

    await section(wrapper)
      .get('button[aria-label="Mark as duplicate of Safari users cannot sign in"]')
      .trigger('click');
    await flush();
    expect(section(wrapper).findAll('li')[0]!.text()).toContain('Marked as duplicate');
    const links = wrapper.findAll('section').find((s) => s.find('h2').text() === 'Links')!;
    expect(links.text()).toContain('Safari users cannot sign in');
    expect(button(wrapper, 'Search again').exists()).toBe(true);
    wrapper.unmount();
  });

  it('points to AI models when there is no embedding model', async () => {
    fakeServer({ status: 409, body: { reason_key: 'search.embeddings_unavailable' } });
    const { wrapper } = await open();
    await button(wrapper, 'Find similar items').trigger('click');
    await flush();
    const alert = section(wrapper).get('[role="alert"]');
    expect(alert.text()).toContain('needs an embedding model');
    expect(alert.get('a').attributes('href')).toBe('/models');
    wrapper.unmount();
  });

  it('says when nothing is similar', async () => {
    fakeServer({ status: 200, body: { model: 'embed-1', results: [] } });
    const { wrapper } = await open();
    await button(wrapper, 'Find similar items').trigger('click');
    await flush();
    expect(section(wrapper).text()).toContain('No similar items found.');
    wrapper.unmount();
  });

  it('is not offered without a server', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/items/i1',
      records: RECORDS as never[],
    });
    expect(wrapper.findAll('section h2').map((h) => h.text())).not.toContain('Similar items');
    wrapper.unmount();
  });
});
