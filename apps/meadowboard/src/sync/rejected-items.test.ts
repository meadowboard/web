import { dismissToast } from '@meadowboard/ui';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { resetRejectedItemsForTests, useRejectedItems } from './rejected-items.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: { id: 's1', project_id: 'p1', name_key: 'status.todo', name: null, category: 'todo' },
  },
  ...[1, 2].map((number) => ({
    kind: 'item',
    record: {
      id: `i${number}`,
      project_id: 'p1',
      number,
      title: `Item ${number}`,
      status_id: 's1',
      rank: `a${number}`,
      priority: 0,
      version: 1,
    },
  })),
];

afterEach(() => resetRejectedItemsForTests());

type App = Awaited<ReturnType<typeof mountApp>>;

/** Renames item i1 and has the server refuse it. */
async function refuse({ engine }: App, title = 'Refused') {
  await engine.mutate('updateItemFields', { item_id: 'i1', fields: { title } });
  const [mutation] = engine.pendingMutations;
  await engine.settle(mutation!.client_mutation_id, {
    status: 'rejected',
    reason_key: 'permission.denied',
  });
  await flush();
}

const VIEWS = [
  ['list', '/projects/WEB', '.item-list li.row'],
  ['board', '/projects/WEB/board', 'li.card'],
  ['table', '/projects/WEB/table', 'tbody tr'],
] as const;

describe.each(VIEWS)('A refused change on the %s', (_view, path, rows) => {
  it('marks the row until its toast is closed', async () => {
    const app = await mountApp({ path, records });
    await refuse(app);
    const marked = () =>
      app.wrapper
        .findAll(rows)
        .filter((row) => row.attributes('data-rejected') !== undefined)
        .map((row) => row.attributes('data-item-id'));
    expect(marked()).toEqual(['i1']);
    dismissToast(useRejectedItems().value.get('i1')!);
    await flush();
    expect(marked()).toEqual([]);
    app.wrapper.unmount();
  });
});

describe('A refused change', () => {
  it('is unmarked once the next change to the item goes through', async () => {
    const app = await mountApp({ path: '/projects/WEB', records });
    await refuse(app);
    expect(app.wrapper.find('[data-rejected]').exists()).toBe(true);
    await app.engine.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Allowed' } });
    const [mutation] = app.engine.pendingMutations;
    await app.engine.applyEvents([
      {
        seq: 20,
        id: 'e20',
        type: 'item.updated',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: '2026-12-19T10:00:00Z',
        actor: { id: 'me', kind: 'human' },
        subject: { kind: 'item', id: 'i1', project_id: 'p1' },
        mutation: { name: 'updateItemFields', client_mutation_id: mutation!.client_mutation_id },
        payload: { changes: { title: { from: 'Item 1', to: 'Allowed' } } },
      },
    ]);
    await flush();
    expect(app.wrapper.find('[data-rejected]').exists()).toBe(false);
    app.wrapper.unmount();
  });

  it("stays when someone else's change to the item arrives", async () => {
    const app = await mountApp({ path: '/projects/WEB', records });
    await refuse(app);
    await app.engine.applyEvents([
      {
        seq: 21,
        id: 'e21',
        type: 'item.updated',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: '2026-12-19T10:00:00Z',
        actor: { id: 'aiko', kind: 'human' },
        subject: { kind: 'item', id: 'i1', project_id: 'p1' },
        payload: { changes: { title: { from: 'Item 1', to: 'Theirs' } } },
      },
    ]);
    await flush();
    expect(app.wrapper.find('[data-item-id="i1"]').attributes()).toHaveProperty('data-rejected');
    app.wrapper.unmount();
  });
});

describe('The sync state', () => {
  it('lists a refused change while its toast shows', async () => {
    const app = await mountApp({ path: '/projects/WEB', records });
    await refuse(app);
    const state = () => app.wrapper.find('header .sync-state');
    expect(state().get('button.summary').text()).toBe('1 change not applied');
    await state().get('button.summary').trigger('click');
    expect(state().get('h2').text()).toBe('Not applied');
    expect(
      state()
        .findAll('.refused li')
        .map((li) => li.text()),
    ).toEqual(['Edit WEB-1']);
    dismissToast(useRejectedItems().value.get('i1')!);
    await flush();
    expect(state().exists()).toBe(false);
  });

  it('drops a refused change once the next change to the item goes through', async () => {
    const app = await mountApp({ path: '/projects/WEB', records });
    await refuse(app);
    await app.engine.mutate('updateItemFields', { item_id: 'i1', fields: { title: 'Fine' } });
    const [mutation] = app.engine.pendingMutations;
    await app.engine.applyEvents([
      {
        seq: 20,
        id: 'e20',
        type: 'item.updated',
        schema_version: 1,
        workspace_id: 'w',
        occurred_at: '2026-12-19T10:00:00Z',
        actor: { id: 'me', kind: 'human' },
        subject: { kind: 'item', id: 'i1', project_id: 'p1' },
        mutation: { name: 'updateItemFields', client_mutation_id: mutation!.client_mutation_id },
        payload: { changes: { title: { from: 'Item 1', to: 'Fine' } } },
      },
    ]);
    await flush();
    expect(app.wrapper.find('header .sync-state .refused').exists()).toBe(false);
  });
});
