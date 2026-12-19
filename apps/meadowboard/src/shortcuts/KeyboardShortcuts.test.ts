import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { flush, mountApp } from '../test-utils.ts';
import { shortcutsOpen, singleKeyShortcuts } from './state.ts';

function press(key: string, target: EventTarget = document.body) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

const viewRecords = [
  { kind: 'project', record: { id: 'p1', key: 'WEB', name: 'Website', archived_at: null } },
];

describe('keyboard shortcuts', () => {
  afterEach(() => {
    shortcutsOpen.value = false;
    document.body.replaceChildren();
  });

  it('opens the list on ?, grouped by where the keys work', async () => {
    const { wrapper } = await mountApp();
    press('?');
    await flush();
    const dialog = wrapper.get('dialog[open]');
    expect(dialog.text()).toContain('Keyboard shortcuts');
    expect(dialog.findAll('h3').map((h) => h.text())).toEqual([
      'Anywhere',
      'Lists',
      'Search',
      'Boards',
      'Tables',
      'Item page',
      'Proposals to review',
      'Inbox',
      'Change sets',
    ]);
    const rows = dialog.findAll('.row').map((row) => [row.get('dt').text(), row.get('dd').text()]);
    expect(rows).toContainEqual(['Inbox', 'GthenI']);
    expect(rows).toContainEqual(['Show as Board', 'VthenB']);
    expect(rows).toContainEqual(['Next or previous item', 'J/K']);
    expect(rows).toContainEqual(['Back to the search field', '/']);
    expect(rows).toContainEqual(['Next or previous item in the project', 'J/K']);
    expect(rows).toContainEqual(['Edit the title', 'E']);
    expect(rows).toContainEqual(['Write a comment', 'M']);
    expect(rows).toContainEqual(['Change the status', 'S']);
    expect(rows).toContainEqual(['Change the labels', 'L']);
    expect(rows).toContainEqual(['Show or hide who set each value', 'Shift+P']);
    expect(rows).toContainEqual(['Edit the description', 'Ctrl+Shift+E']);
    // Each section lists a shortcut once.
    for (const section of dialog.findAll('section')) {
      const labels = section.findAll('.row dt').map((dt) => dt.text());
      expect(labels).toEqual([...new Set(labels)]);
    }
    wrapper.unmount();
  });

  it('goes to a page with G then a letter', async () => {
    const { wrapper, router } = await mountApp();
    press('g');
    press('i');
    // The pages load on demand, so the route changes once the page's code has loaded.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('inbox'));
    press('G');
    press('p');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('projects'));
    wrapper.unmount();
  });

  it('shows the project on screen in another layout with V then a letter', async () => {
    const { wrapper, router } = await mountApp({ records: viewRecords, path: '/projects/WEB' });
    press('v');
    press('b');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('board'));
    expect(router.currentRoute.value.params.projectKey).toBe('WEB');
    press('V');
    press('t');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('table'));
    press('v');
    press('l');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('project'));
    wrapper.unmount();
  });

  it('takes no V sequence outside a project', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects' });
    press('v');
    press('b');
    await flush();
    expect(router.currentRoute.value.name).toBe('projects');
    wrapper.unmount();
  });

  it('ends a G sequence on any other key, which does nothing else', async () => {
    const { wrapper, router } = await mountApp();
    press('g');
    press('c');
    press('i');
    await flush();
    expect(router.currentRoute.value.name).toBe('projects');
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('goes to Search on /', async () => {
    const { wrapper, router } = await mountApp();
    press('/');
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('search'));
    wrapper.unmount();
  });

  it('leaves the keys to text fields', async () => {
    const { wrapper, router } = await mountApp();
    const field = document.createElement('input');
    document.body.append(field);
    for (const key of ['?', '/', 'g', 'i']) press(key, field);
    await flush();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(router.currentRoute.value.name).toBe('projects');
    wrapper.unmount();
  });
});

describe('single-key shortcuts turned off', () => {
  afterEach(() => {
    singleKeyShortcuts.value = true;
    document.body.replaceChildren();
  });

  it('leaves ?, /, G sequences and C alone, and remembers the choice on this device', async () => {
    const { wrapper, router } = await mountApp({ path: '/projects' });
    singleKeyShortcuts.value = false;
    await flush();
    expect(localStorage.getItem('meadowboard.singleKeyShortcuts')).toBe('off');
    for (const key of ['?', '/', 'g', 'i', 'c']) press(key);
    await flush();
    expect(wrapper.find('dialog[open]').exists()).toBe(false);
    expect(router.currentRoute.value.name).toBe('projects');
    wrapper.unmount();
  });
});
