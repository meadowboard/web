import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
      version: 1,
    },
  },
  {
    kind: 'status',
    record: {
      id: 's2',
      project_id: 'p1',
      name_key: null,
      name: 'Doing',
      category: 'in_progress',
      position: 1,
      version: 1,
    },
  },
  { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red', version: 1 } },
  { kind: 'actor', record: { id: 'a1', kind: 'human', display_name: 'Petr' } },
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];

const open = (extra: typeof records = []) =>
  mountApp({ path: '/projects/WEB/settings', records: [...records, ...extra] });
const section = (wrapper: Wrapper) =>
  wrapper
    .findAll('section')
    .find((s) => s.find('h2').exists() && s.get('h2').text() === 'Import items')!;

async function chooseFile(wrapper: Wrapper, text: string) {
  const input = section(wrapper).get<HTMLInputElement>('input[type="file"]');
  const file = new File([text], 'items.csv', { type: 'text/csv' });
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  await input.trigger('change');
  await flush();
  await flush();
}

describe('Project import', () => {
  it('shows what a file adds and what matches nothing, then adds the items', async () => {
    const { wrapper, engine } = await open();
    await chooseFile(
      wrapper,
      'Title,Status,Labels,Assignee\nFix login,In progress,Bug;Crash,Petr\nWrite docs,,crash,Ann\n,,,\n',
    );
    const s = section(wrapper);
    expect(s.get('.found').text()).toBe('2 items to add. 1 row has no title and is left out.');
    expect(s.findAll('.unmatched li').map((li) => li.text())).toEqual([
      'Label “Crash”, lines 2 and 3',
      'Person “Ann”, line 3',
    ]);
    await s
      .findAll('button')
      .find((b) => b.text() === 'Add 2 items')!
      .trigger('click');
    await vi.waitFor(() => expect(section(wrapper).find('.result').exists()).toBe(true));
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      [
        'createItem',
        expect.objectContaining({
          project_id: 'p1',
          title: 'Fix login',
          status_id: 's2',
          label_ids: ['l1'],
          assignee_actor_id: 'a1',
        }),
      ],
      ['createItem', expect.objectContaining({ project_id: 'p1', title: 'Write docs' })],
    ]);
    expect(section(wrapper).get('.result').text()).toBe('Added 2 items to WEB.');
    expect(section(wrapper).find('.found').exists()).toBe(false);
    wrapper.unmount();
  });

  it('says when a file has no title column', async () => {
    const { wrapper, engine } = await open();
    await chooseFile(wrapper, 'Key,Status\nA-1,Done\n');
    const alert = section(wrapper).get('[role="alert"]');
    expect(alert.text()).toBe(
      "This file has no Title column. Name the column that holds each item's title “Title”.",
    );
    expect(section(wrapper).get('input[type="file"]').attributes('aria-describedby')).toBe(
      alert.attributes('id'),
    );
    expect(
      section(wrapper)
        .findAll('button')
        .some((b) => b.text().startsWith('Add')),
    ).toBe(false);
    expect(engine.pendingMutations).toEqual([]);
    wrapper.unmount();
  });

  it('is left out of an archived project', async () => {
    const { wrapper } = await mountApp({
      path: '/projects/WEB/settings',
      records: [
        {
          kind: 'project',
          record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: '2026-12-01T00:00:00Z' },
        },
      ],
    });
    expect(wrapper.findAll('h2').some((h) => h.text() === 'Import items')).toBe(false);
    wrapper.unmount();
  });
});
