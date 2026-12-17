import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { resetUndoForTests } from '../undo.ts';
import { flush, listRows, mountApp } from '../test-utils.ts';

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
  ...(
    [
      ['i1', 1, 'Write copy', 'a1'],
      ['i2', 2, 'Pick font', 'a2'],
      ['i3', 3, 'Write tests', 'a3'],
    ] as const
  ).map(([id, number, title, rank]) => ({
    kind: 'item',
    record: { id, project_id: 'p1', number, title, status_id: 's1', rank, priority: 0, version: 1 },
  })),
];

type Wrapper = Awaited<ReturnType<typeof mountApp>>['wrapper'];
const box = (wrapper: Wrapper, name: string) =>
  wrapper.get(`.item-list input[type="checkbox"][aria-label="Select ${name}"]`);
const field = (wrapper: Wrapper) => wrapper.get('dialog [role="combobox"]');
const optionNames = (wrapper: Wrapper) =>
  wrapper.findAll('dialog [role="option"] .mb-combobox__option-label').map((o) => o.text());
const groupNames = (wrapper: Wrapper) =>
  wrapper
    .findAll('dialog [role="listbox"] [role="group"]')
    .map((group) => document.getElementById(group.attributes('aria-labelledby')!)?.textContent);
const chips = (wrapper: Wrapper) => wrapper.findAll('dialog .chip span').map((c) => c.text());

async function openPalette() {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
  );
  await flush();
}

async function choose(wrapper: Wrapper, name: string) {
  const option = wrapper
    .findAll('dialog [role="option"]')
    .find((o) => o.get('.mb-combobox__option-label').text() === name);
  if (!option) throw new Error(`No option ${name}: ${optionNames(wrapper).join(', ')}`);
  await option.trigger('click');
  await flush();
}

describe('command palette on a selection', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('lists the bulk actions first, then sets a value on the selected items', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await openPalette();

    expect(chips(wrapper)).toEqual(['2 items']);
    expect(groupNames(wrapper)[0]).toBe('For the 2 selected items');
    expect(optionNames(wrapper).slice(0, 3)).toEqual([
      'Set status…',
      'Set priority…',
      'Assign to…',
    ]);

    await choose(wrapper, 'Set status…');
    expect(chips(wrapper)).toEqual(['2 items', 'Set status…']);
    expect(wrapper.get('dialog label').text()).toBe('Status');
    expect(optionNames(wrapper)).toEqual(['To do', 'Done']);
    await field(wrapper).setValue('do');
    await flush();
    expect(optionNames(wrapper)).toEqual(['To do', 'Done']);
    await field(wrapper).setValue('don');
    await flush();
    await field(wrapper).trigger('keydown', { key: 'Enter' });
    await flush();

    expect(wrapper.find('dialog[open] [role="combobox"]').exists()).toBe(false);
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['setStatus', { item_id: 'i1', status_id: 's2' }],
      ['setStatus', { item_id: 'i3', status_id: 's2' }],
    ]);
    expect(listRows(wrapper).map((row) => row.status)).toEqual(['To do', 'Done', 'Done']);
    wrapper.unmount();
  });

  it('steps back with Backspace in an empty field, then sets the selection aside', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await openPalette();
    expect(groupNames(wrapper)[0]).toBe('For the selected item');
    await choose(wrapper, 'Set priority…');
    expect(chips(wrapper)).toEqual(['1 item', 'Set priority…']);

    await field(wrapper).trigger('keydown', { key: 'Backspace' });
    await flush();
    expect(chips(wrapper)).toEqual(['1 item']);
    expect(wrapper.get('dialog label').text()).toBe('Project, item or page');

    await field(wrapper).trigger('keydown', { key: 'Backspace' });
    await flush();
    expect(chips(wrapper)).toEqual([]);
    expect(optionNames(wrapper)).not.toContain('Set status…');
    wrapper.unmount();
  });

  it('archives the selected items from the palette, or from the bulk bar', async () => {
    const { wrapper, engine } = await mountApp({ path: '/projects/WEB', records });
    await box(wrapper, 'WEB-1 Write copy').setValue(true);
    await box(wrapper, 'WEB-3 Write tests').setValue(true);
    await openPalette();
    await choose(wrapper, 'Archive');
    expect(engine.pendingMutations.map((m) => [m.name, m.args])).toEqual([
      ['archiveItem', { item_id: 'i1' }],
      ['archiveItem', { item_id: 'i3' }],
    ]);
    expect(listRows(wrapper).map((row) => row.title)).toEqual(['Pick font']);

    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    const archive = wrapper.get('.bulk [data-bulk="archive"]');
    expect(archive.attributes('aria-keyshortcuts')).toBe('Backspace');
    await archive.trigger('click');
    await flush();
    expect(engine.pendingMutations.at(-1)).toMatchObject({
      name: 'archiveItem',
      args: { item_id: 'i2' },
    });
    wrapper.unmount();
  });

  it('offers no selection actions while nothing is selected', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    await openPalette();
    expect(chips(wrapper)).toEqual([]);
    expect(optionNames(wrapper)).not.toContain('Set status…');
    // A command without values to choose from is not offered.
    await box(wrapper, 'WEB-2 Pick font').setValue(true);
    await field(wrapper).setValue('>');
    await flush();
    expect(optionNames(wrapper)).toEqual([
      'Set status…',
      'Set priority…',
      'Assign to…',
      'Archive',
      'New item',
      'Show or hide the sidebar',
      'Keyboard shortcuts',
    ]);
    wrapper.unmount();
  });
});
