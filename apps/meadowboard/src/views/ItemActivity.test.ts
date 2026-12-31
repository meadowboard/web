import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  ...(
    [
      ['s1', 'status.todo', 'todo', 0],
      ['s2', 'status.done', 'done', 1],
    ] as const
  ).map(([id, name_key, category, position]) => ({
    kind: 'status',
    record: { id, project_id: 'p1', name_key, name: null, category, position },
  })),
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Jana' } },
  {
    kind: 'actor',
    record: { id: 'a3', kind: 'human', display_name: 'Gelöschte Person', erased: true },
  },
  { kind: 'actor', record: { id: 'a2', kind: 'agent', display_name: 'Triage bot' } },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 7,
      title: 'Write copy',
      status_id: 's2',
      rank: 'a',
      version: 2,
      updated_at: '2026-12-01T11:00:00Z',
    },
  },
];

const ev = (id: string, type: string, payload: Record<string, unknown>, extra = {}) => ({
  seq: 1,
  id,
  type,
  schema_version: 1,
  workspace_id: 'w',
  occurred_at: '2026-12-01T10:00:00Z',
  actor: { id: 'a1', kind: 'human' },
  subject: { kind: 'item', id: 'i1' },
  payload,
  ...extra,
});

function fakeServer(options: { offline?: boolean } = {}) {
  const calls: string[] = [];
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = String(input);
      calls.push(path);
      if (options.offline) throw new TypeError('offline');
      if (path.startsWith('/v1/items/i1/events')) {
        return path.includes('cursor=c2')
          ? json({
              events: [
                ev('e3', 'item.created', { item: {} }),
                ev(
                  'e4',
                  'comment.created',
                  { comment: { body_md: '' } },
                  { actor: { id: 'a3', kind: 'human' }, erased_at: '2026-12-02T10:00:00Z' },
                ),
              ],
              next_cursor: null,
            })
          : json({
              events: [
                ev(
                  'e1',
                  'item.updated',
                  { version: 2, changes: { status_id: { from: 's1', to: 's2' } } },
                  {
                    actor: { id: 'a2', kind: 'agent' },
                    on_behalf_of: { id: 'a1', kind: 'human' },
                  },
                ),
                ev('e2', 'comment.created', { comment: {} }, { imported: true }),
              ],
              next_cursor: 'c2',
            });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return calls;
}

const account = {
  account: { host: 'acme.test', actorId: 'a1' },
  signOut: async () => 'signed-out',
};

async function open(withAccount = true) {
  const mounted = await mountApp({
    path: '/projects/WEB/items/i1',
    records: records as never[],
    ...(withAccount ? { account: account as never } : {}),
  });
  await flush();
  await flush();
  return mounted;
}

const section = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
  wrapper
    .findAll('section')
    .find((s) => s.find('h2').exists() && s.get('h2').text() === 'Activity')!;

describe('ItemActivity', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('lists what happened, newest first, with who did it for whom, and loads older events', async () => {
    const calls = fakeServer();
    const { wrapper } = await open();
    expect(calls).toContain('/v1/items/i1/events?limit=20');
    const texts = () =>
      section(wrapper)
        .findAll('.entry .text')
        .map((e) => e.text());
    expect(texts()).toEqual(['Triage bot for Jana moved it to Done', 'Jana commented']);
    expect(section(wrapper).findAll('.entry')[1]!.text()).toContain('Imported');
    expect(section(wrapper).get('time').attributes('datetime')).toBe('2026-12-01T10:00:00Z');
    await section(wrapper).get('button').trigger('click');
    await flush();
    await flush();
    expect(texts().at(-2)).toBe('Jana created the item');
    // The person's data and the comment's text were erased: a translated name, and a note.
    expect(texts().at(-1)).toBe('Erased person commented');
    expect(section(wrapper).findAll('.entry').at(-1)!.text()).toContain('Text erased');
    expect(section(wrapper).find('button').exists()).toBe(false);
    wrapper.unmount();
  });

  it("draws each entry on a rail with the actor's shape, and folds a run of changes", async () => {
    const at = (minute: number) => `2026-12-01T10:${String(minute).padStart(2, '0')}:00Z`;
    // Relative times depend on the clock: pin it two hours after the events.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          events: [
            ev(
              'r1',
              'item.updated',
              { version: 3, changes: { priority: { from: 0, to: 2 } } },
              { occurred_at: at(9), actor: { id: 'a2', kind: 'agent' } },
            ),
            ev(
              'r2',
              'item.updated',
              { version: 2, changes: { status_id: { from: 's1', to: 's2' } } },
              { occurred_at: at(4), actor: { id: 'a2', kind: 'agent' } },
            ),
            ev('r3', 'item.created', { item: {} }, { occurred_at: at(1) }),
          ],
          next_cursor: null,
        }),
      ),
    );
    const { wrapper } = await open();
    const entries = section(wrapper).findAll('.trace > .entry');
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.find('.avatar').classes())).toEqual([
      expect.arrayContaining(['avatar--agent']),
      expect.arrayContaining(['avatar--human']),
    ]);
    const fold = entries[0]!.get('details');
    expect(fold.get('summary .text').text()).toBe('Triage bot made 2 changes');
    expect(fold.findAll('.folded .text').map((l) => l.text())).toEqual([
      'Triage bot set the priority to High',
      'Triage bot moved it to Done',
    ]);
    // The time reads as relative, with the full date in its tooltip.
    const time = entries[1]!.get('time');
    expect(time.attributes('datetime')).toBe(at(1));
    expect(time.attributes('title')).toContain('2026');
    expect(time.text()).toBe('2 hours ago');
    wrapper.unmount();
  });

  it('says when the activity cannot be loaded', async () => {
    fakeServer({ offline: true });
    const { wrapper } = await open();
    expect(section(wrapper).text()).toContain('Activity is shown when the server can be reached.');
    wrapper.unmount();
  });

  it('is not shown without a signed-in account', async () => {
    const calls = fakeServer();
    const { wrapper } = await open(false);
    expect(section(wrapper)).toBeUndefined();
    expect(calls.filter((c) => c.includes('/events'))).toEqual([]);
    wrapper.unmount();
  });
});
