import { describe, expect, it } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.default.backlog',
      name: null,
      category: 'backlog',
      position: 0,
    },
  },
  {
    kind: 'item',
    record: {
      id: 'i1',
      project_id: 'p1',
      number: 1,
      title: 'Existing',
      status_id: 's1',
      rank: 'a',
      priority: 0,
      version: 1,
    },
  },
];

async function openDialog() {
  const mounted = await mountApp({ path: '/projects/WEB', records });
  const button = mounted.wrapper.findAll('button').find((b) => b.text() === 'New item');
  await button!.trigger('click');
  await flush();
  return mounted;
}

describe('New item', () => {
  it('creates an item from a trimmed title and lists it as pending', async () => {
    const { wrapper, engine } = await openDialog();
    await wrapper.get('dialog input').setValue('  Write the launch post  ');
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    const [mutation] = engine.pendingMutations;
    expect(mutation).toMatchObject({
      name: 'createItem',
      args: { project_id: 'p1', title: 'Write the launch post' },
    });
    expect(String(mutation!.args.item_id)).toMatch(/^[0-9a-f-]{36}$/);
    const rows = wrapper
      .findAll('tbody tr')
      .map((row) => row.findAll('th, td').map((cell) => cell.text()));
    expect(rows).toEqual([
      ['WEB-1', 'Existing', '', 'Backlog', 'No priority'],
      ['Not yet numbered', 'Write the launch post', '', 'Backlog', 'No priority'],
    ]);
    expect(wrapper.find('dialog').attributes('open')).toBeUndefined();
  });

  it.each([
    ['   ', 'Enter a title.'],
    ['x'.repeat(501), 'Use at most 500 characters.'],
  ])('rejects %j without creating anything', async (value, message) => {
    const { wrapper, engine } = await openDialog();
    await wrapper.get('dialog input').setValue(value);
    await wrapper.get('dialog form').trigger('submit');
    await flush();
    expect(engine.pendingMutations).toEqual([]);
    expect(wrapper.get('dialog').text()).toContain(message);
    expect(wrapper.get('dialog input').attributes('aria-invalid')).toBe('true');
  });
});
