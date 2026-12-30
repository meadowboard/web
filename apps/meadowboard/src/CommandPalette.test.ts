import { describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from './test-utils.ts';

const records = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
  {
    kind: 'project',
    record: { id: 'p2', key: 'OLD', name: 'Old site', archived_at: '2026-01-01T00:00:00Z' },
  },
  {
    kind: 'status',
    record: {
      id: 's1',
      project_id: 'p1',
      name_key: 'status.todo',
      name: null,
      category: 'todo',
      position: 0,
    },
  },
  ...[1, 2, 3].map((number) => ({
    kind: 'item',
    record: {
      id: `i${number}`,
      project_id: 'p1',
      number,
      title: `Task ${number}`,
      rank: String(number),
      status_id: 's1',
      version: 1,
    },
  })),
];

async function openPalette() {
  const app = await mountApp({ records, path: '/projects' });
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  await flush();
  return app;
}

const groupNames = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper
    .findAll('[role="listbox"] [role="group"]')
    .map((group) => document.getElementById(group.attributes('aria-labelledby')!)?.textContent);

/** Each option's name and, after it, the keys it shows. */
const options = (wrapper: Awaited<ReturnType<typeof mountApp>>['wrapper']) =>
  wrapper.findAll('[role="option"]').map((option) => {
    const keys = option.find('kbd');
    const name = option.text().replace(keys.exists() ? keys.text() : '', '');
    return [name.replace(/\s+/g, ' ').trim(), keys.exists() ? keys.text() : '']
      .filter(Boolean)
      .join(' ');
  });

describe('CommandPalette', () => {
  it('lists what was opened lately first, under Recent', async () => {
    const { wrapper, router } = await mountApp({ records, path: '/projects/WEB/items/i2' });
    await router.push('/projects/WEB/board');
    await flush();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await flush();
    const groups = wrapper.findAll('[role="listbox"] [role="group"]');
    const name = (group: (typeof groups)[number]) =>
      document.getElementById(group.attributes('aria-labelledby')!)?.textContent;
    expect(groups.map(name)).toEqual(['Recent', 'Commands', 'Pages', 'Projects']);
    expect(groups[0]!.findAll('[role="option"]').map((o) => o.text().replace(/\s+/g, ' '))).toEqual(
      ['Website Board of project WEB', 'WEB-2 Task 2 Website, To do'],
    );
    wrapper.unmount();
  });

  it('opens with Control+K and lists commands, pages and active projects', async () => {
    const { wrapper } = await openPalette();
    expect(wrapper.find('[role="combobox"]').exists()).toBe(true);
    expect(groupNames(wrapper)).toEqual(['Commands', 'Pages', 'Projects']);
    expect(options(wrapper)).toEqual([
      'New item C',
      'Show or hide the sidebar [',
      'Keyboard shortcuts ?',
      'For you Page',
      'Inbox Page',
      'Projects Page',
      'Teams Page',
      'People and agents Page',
      'Search Page',
      'Website Project WEB',
    ]);
    wrapper.unmount();
  });

  it('finds an actor of a kind it does not know by name, without naming a kind', async () => {
    const { wrapper } = await mountApp({
      records: [
        ...records,
        { kind: 'actor', record: { id: 'a1', kind: 'agent', display_name: 'Robin bot' } },
        { kind: 'actor', record: { id: 'a2', kind: 'future_kind', display_name: 'Robin' } },
      ],
      path: '/projects',
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await flush();
    await wrapper.get('[role="combobox"]').setValue('robin');
    await flush();
    expect(options(wrapper).slice(0, 2)).toEqual(['Robin', 'Robin bot Agent']);
    wrapper.unmount();
  });

  it('puts an exact ID match first, then other matches, then a full search', async () => {
    const { wrapper } = await openPalette();
    await wrapper.get('[role="combobox"]').setValue('web-2');
    await flush();
    expect(options(wrapper)).toEqual([
      'WEB-2 Task 2 Website, To do',
      'Search all items for “web-2”',
    ]);
    expect(groupNames(wrapper)).toEqual(['Items']);
    await wrapper.get('[role="combobox"]').setValue('task');
    await flush();
    expect(options(wrapper)).toEqual([
      'WEB-1 Task 1 Website, To do',
      'WEB-2 Task 2 Website, To do',
      'WEB-3 Task 3 Website, To do',
      'Search all items for “task”',
    ]);
    expect(wrapper.find('.mb-combobox__status').text()).toBe('3 results');
    wrapper.unmount();
  });

  it('finds setup and settings pages by name, not on opening', async () => {
    const { wrapper, router } = await openPalette();
    expect(options(wrapper).join()).not.toContain('Automations');
    await wrapper.get('[role="combobox"]').setValue('autom');
    await flush();
    expect(options(wrapper)).toEqual([
      'Automations Workspace setting',
      'Search all items for “autom”',
    ]);
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter' });
    await vi.waitUntil(() => router.currentRoute.value.name === 'automations');
    wrapper.unmount();
  });

  it('goes to the chosen target', async () => {
    const { wrapper, router } = await openPalette();
    await wrapper.get('[role="combobox"]').setValue('web-3');
    await flush();
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter' });
    // The first visit loads the page's code, which can take longer than a render.
    await vi.waitUntil(() => router.currentRoute.value.name === 'item');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/items/i3');
    wrapper.unmount();
  });

  it('narrows to one kind with a prefix', async () => {
    const { wrapper } = await openPalette();
    const field = wrapper.get('[role="combobox"]');
    await field.setValue('>');
    await flush();
    expect(options(wrapper)).toEqual([
      'New item C',
      'Show or hide the sidebar [',
      'Keyboard shortcuts ?',
    ]);
    await field.setValue('> short');
    await flush();
    expect(options(wrapper)).toEqual(['Keyboard shortcuts ?']);
    await field.setValue(':web');
    await flush();
    expect(options(wrapper)).toEqual(['Website Project WEB']);
    await field.setValue('@nobody');
    await flush();
    expect(options(wrapper)).toEqual([]);
    expect(wrapper.text()).toContain('Nothing matches.');
    wrapper.unmount();
  });

  it('finds labels with #, and opens the project filtered to one', async () => {
    const { wrapper, router } = await mountApp({
      records: [
        ...records,
        { kind: 'label', record: { id: 'l1', project_id: 'p1', name: 'Bug', color: 'red' } },
        { kind: 'label', record: { id: 'l2', project_id: 'p1', name: 'Docs', color: 'blue' } },
        { kind: 'label', record: { id: 'l3', project_id: 'p2', name: 'Bugfix', color: 'red' } },
      ],
      path: '/projects',
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await flush();
    const field = wrapper.get('[role="combobox"]');
    await field.setValue('#');
    await flush();
    // Labels of archived projects are left out.
    expect(options(wrapper)).toEqual(['Bug Label in Website', 'Docs Label in Website']);
    await field.setValue('#bu');
    await flush();
    expect(options(wrapper)).toEqual(['Bug Label in Website']);
    await field.trigger('keydown', { key: 'Enter' });
    await vi.waitUntil(() => router.currentRoute.value.name === 'project');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB?label=l1');
    wrapper.unmount();
  });

  it('finds cycles and releases by name, and goes to them', async () => {
    const cycle = (id: string, project_id: string, name: string) => ({
      kind: 'cycle',
      record: { id, project_id, name, starts_on: '2026-12-14', ends_on: '2026-12-27', version: 1 },
    });
    const release = (id: string, project_id: string, name: string) => ({
      kind: 'release',
      record: {
        id,
        project_id,
        name,
        starts_on: null,
        target_on: null,
        released_at: null,
        version: 1,
      },
    });
    const { wrapper, router } = await mountApp({
      records: [
        ...records,
        cycle('c1', 'p1', 'Sprint 9'),
        cycle('c2', 'p2', 'Sprint 9 old'),
        release('r1', 'p1', 'Spring launch'),
      ],
      path: '/projects',
    });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await flush();
    // Not listed on opening, where they would crowd out the rest.
    expect(groupNames(wrapper)).not.toContain('Cycles and releases');
    const field = wrapper.get('[role="combobox"]');
    await field.setValue('spr');
    await flush();
    expect(groupNames(wrapper)).toContain('Cycles and releases');
    // Archived projects' cycles are left out.
    expect(options(wrapper)).toEqual(
      expect.arrayContaining(['Spring launch Release in Website', 'Sprint 9 Cycle in Website']),
    );
    expect(options(wrapper).some((o) => o.startsWith('Sprint 9 old'))).toBe(false);
    const option = wrapper.findAll('[role="option"]').find((o) => o.text().startsWith('Sprint 9'))!;
    await option.trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'project');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB?cycle=c1');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    await flush();
    await wrapper.get('[role="combobox"]').setValue('launch');
    await flush();
    await wrapper
      .findAll('[role="option"]')
      .find((o) => o.text().startsWith('Spring launch'))!
      .trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'releases');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/releases?release=r1');
    wrapper.unmount();
  });

  it('finds the pages of the project on screen by typing, and opens one', async () => {
    const { wrapper, router } = await mountApp({ records, path: '/projects/WEB' });
    // From the page, as a key press there would come, so the list's own keys see an element.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
    );
    await flush();
    expect(options(wrapper)).not.toContain('Cycles Page in Website');
    await wrapper.get('[role="combobox"]').setValue('cycl');
    await flush();
    expect(options(wrapper)).toContain('Cycles Page in Website');
    await wrapper
      .findAll('[role="option"]')
      .find((o) => o.text().startsWith('Cycles'))!
      .trigger('click');
    await vi.waitUntil(() => router.currentRoute.value.name === 'cycles');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB/cycles');
    wrapper.unmount();
  });

  it('offers no project pages away from a project', async () => {
    const { wrapper } = await openPalette();
    await wrapper.get('[role="combobox"]').setValue('releases');
    await flush();
    expect(options(wrapper).some((o) => o.includes('Page in Website'))).toBe(false);
    wrapper.unmount();
  });

  it('shows the keys of each command, and runs it', async () => {
    const { wrapper } = await openPalette();
    const option = wrapper.findAll('[role="option"]')[2]!;
    expect(option.attributes('aria-keyshortcuts')).toBe('?');
    await wrapper.get('[role="combobox"]').setValue('>keyboard');
    await flush();
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter' });
    await flush();
    expect(document.querySelector('dialog[open] h2')?.textContent).toBe('Keyboard shortcuts');
    wrapper.unmount();
  });

  it('offers to create the item or search everywhere when nothing matches', async () => {
    const { wrapper } = await openPalette();
    await wrapper.get('[role="combobox"]').setValue('Fix the login page');
    await flush();
    expect(groupNames(wrapper)).toEqual(['Nothing matches “Fix the login page”']);
    expect(options(wrapper)).toEqual([
      'Create item “Fix the login page”',
      'Search all items for “Fix the login page”',
    ]);
    expect(wrapper.find('.mb-combobox__status').text()).toBe('No results');
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter' });
    await flush();
    const title = document.querySelector<HTMLInputElement>('dialog[open] input[type="text"]');
    expect(title?.value).toBe('Fix the login page');
    wrapper.unmount();
  });

  it('opens an item beside its list with Shift+Enter, and in a new tab with Ctrl+Enter', async () => {
    const { wrapper, router } = await openPalette();
    const field = wrapper.get('[role="combobox"]');
    await field.setValue('web-3');
    await flush();
    await field.trigger('keydown', { key: 'Enter', shiftKey: true });
    await vi.waitUntil(() => router.currentRoute.value.name === 'project');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB?peek=i3');

    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    // The list now on screen reads its keys from their target, so they start on the page.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
    );
    await flush();
    await wrapper.get('[role="combobox"]').setValue('web-2');
    await flush();
    await wrapper.get('[role="combobox"]').trigger('keydown', { key: 'Enter', ctrlKey: true });
    await flush();
    expect(opened).toHaveBeenCalledWith('/projects/WEB/items/i2', '_blank', 'noopener');
    expect(router.currentRoute.value.fullPath).toBe('/projects/WEB?peek=i3');
    expect(wrapper.find('dialog [role="combobox"]').exists()).toBe(false);
    opened.mockRestore();
    wrapper.unmount();
  });
});
