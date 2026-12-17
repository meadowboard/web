import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import MbMenuButton from './MenuButton.vue';

const items = [
  { id: 'rename', label: 'Rename' },
  { id: 'archive', label: 'Archive', disabled: true },
  { id: 'duplicate', label: 'Duplicate' },
  { id: 'delete', label: 'Delete' },
];

let wrapper: VueWrapper;
const tick = () => new Promise((resolve) => setTimeout(resolve));

function mountMenu() {
  wrapper = mount(MbMenuButton, {
    props: { items },
    slots: { default: 'Actions' },
    attachTo: document.body,
  });
  return wrapper;
}

const trigger = () => wrapper.get('[aria-haspopup="menu"]');
const focusedLabel = () => document.activeElement?.textContent?.trim();

async function openWith(key: string) {
  await trigger().trigger('keydown', { key });
  await tick();
}

async function press(key: string) {
  await wrapper.get('[role="menu"]').trigger('keydown', { key });
  await tick();
}

/** Stands in for the browser's CloseWatcher: `requestClose` is what back on Android does. */
class FakeCloseWatcher {
  static last: FakeCloseWatcher | undefined;
  onclose: (() => void) | null = null;
  constructor() {
    FakeCloseWatcher.last = this;
  }
  destroy() {
    this.onclose = null;
  }
  requestClose() {
    this.onclose?.();
  }
}

afterEach(() => {
  wrapper?.unmount();
  vi.unstubAllGlobals();
});

describe('MbMenuButton', () => {
  it('describes the closed menu on the trigger', () => {
    mountMenu();
    expect(trigger().attributes()).toMatchObject({
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    });
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  });

  it('opens on click with focus on the first item and links menu and trigger', async () => {
    mountMenu();
    await trigger().trigger('click');
    await tick();
    const menu = wrapper.get('[role="menu"]');
    expect(trigger().attributes('aria-expanded')).toBe('true');
    expect(trigger().attributes('aria-controls')).toBe(menu.attributes('id'));
    expect(menu.attributes('aria-labelledby')).toBe(trigger().attributes('id'));
    expect(focusedLabel()).toBe('Rename');
    expect(wrapper.get('[aria-disabled="true"]').text()).toBe('Archive');
  });

  it('ArrowUp opens on the last item', async () => {
    mountMenu();
    await openWith('ArrowUp');
    expect(focusedLabel()).toBe('Delete');
  });

  it('leaves an arrow key with Alt, Ctrl or Meta to the page', async () => {
    mountMenu();
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        bubbles: true,
        cancelable: true,
        [modifier]: true,
      });
      trigger().element.dispatchEvent(event);
      await tick();
      expect(event.defaultPrevented).toBe(false);
      expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    }
  });

  it.each([
    [['ArrowDown'], 'Archive'],
    [['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown'], 'Rename'],
    [['ArrowUp'], 'Delete'],
    [['End', 'Home'], 'Rename'],
    [['d'], 'Duplicate'],
    [['d', 'd'], 'Delete'],
    [['D', 'D', 'd'], 'Duplicate'],
  ])('keys %j move focus to %s', async (keys, label) => {
    mountMenu();
    await openWith('ArrowDown');
    for (const key of keys) await press(key);
    expect(focusedLabel()).toBe(label);
  });

  it('Enter activates the item, closes and returns focus', async () => {
    mountMenu();
    await openWith('ArrowDown');
    await press('End');
    await press('Enter');
    expect(wrapper.emitted('select')).toEqual([['delete']]);
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
  });

  it('a disabled item does nothing', async () => {
    mountMenu();
    await openWith('ArrowDown');
    await press('ArrowDown');
    await press(' ');
    await wrapper.get('[aria-disabled="true"]').trigger('click');
    expect(wrapper.emitted('select')).toBeUndefined();
    expect(wrapper.find('[role="menu"]').exists()).toBe(true);
  });

  it('Escape closes and returns focus; Tab closes without moving focus back', async () => {
    mountMenu();
    await openWith('ArrowDown');
    await press('Escape');
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
    await openWith('ArrowDown');
    await press('Tab');
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  });

  it('clicking an item selects it; pressing outside closes', async () => {
    mountMenu();
    await trigger().trigger('click');
    await wrapper.findAll('[role="menuitem"]')[2]!.trigger('click');
    expect(wrapper.emitted('select')).toEqual([['duplicate']]);
    await trigger().trigger('click');
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await nextTick();
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  });

  it('a quiet trigger shows no chevron and keeps its name from the slot', () => {
    wrapper = mount(MbMenuButton, {
      props: { items, variant: 'quiet' },
      slots: { default: '<span class="mb-visually-hidden">Move Draft notes</span>' },
      attachTo: document.body,
    });
    expect(trigger().find('svg').exists()).toBe(false);
    expect(trigger().text()).toBe('Move Draft notes');
  });

  it('lines the menu up with the requested edge', async () => {
    wrapper = mount(MbMenuButton, {
      props: { items, align: 'end' },
      slots: { default: 'Actions' },
      attachTo: document.body,
    });
    await trigger().trigger('click');
    await tick();
    expect(wrapper.get('[role="menu"]').classes()).toContain('mb-menu-button__menu--end');
  });

  it('groups items under headings, with separators and danger items last', async () => {
    wrapper = mount(MbMenuButton, {
      props: {
        items: [
          { id: 'title', label: 'Title', group: 'Order by', type: 'radio', checked: true },
          { id: 'priority', label: 'Priority', group: 'Order by', type: 'radio' },
          { id: 'done', label: 'Show done', type: 'checkbox', checked: false },
          { id: 'delete', label: 'Delete', icon: 'trash', danger: true },
        ],
      },
      slots: { default: 'View' },
      attachTo: document.body,
    });
    await trigger().trigger('click');
    await tick();
    const group = wrapper.get('[role="group"]');
    expect(wrapper.get(`#${group.attributes('aria-labelledby')}`).text()).toBe('Order by');
    expect(
      group.findAll('[role="menuitemradio"]').map((item) => item.attributes('aria-checked')),
    ).toEqual(['true', 'false']);
    expect(wrapper.get('[role="menuitemcheckbox"]').attributes('aria-checked')).toBe('false');
    expect(wrapper.findAll('[role="separator"]')).toHaveLength(2);
    const danger = wrapper.get('.mb-menu-button__item--danger');
    expect(danger.text()).toBe('Delete');
    expect(danger.find('.mb-icon').exists()).toBe(true);
    // Arrow keys run across groups in order.
    await press('End');
    expect(focusedLabel()).toBe('Delete');
    await press('ArrowUp');
    expect(focusedLabel()).toBe('Show done');
    await press('Enter');
    expect(wrapper.emitted('select')).toEqual([['done']]);
  });

  it('shows a shortcut hint and exposes it with aria-keyshortcuts', async () => {
    wrapper = mount(MbMenuButton, {
      props: {
        items: [{ id: 'up', label: 'Move up', keys: [['Alt', '↑']], ariaKeys: 'Alt+ArrowUp' }],
      },
      slots: { default: 'More' },
      attachTo: document.body,
    });
    await trigger().trigger('click');
    await tick();
    const item = wrapper.get('[role="menuitem"]');
    expect(item.attributes('aria-keyshortcuts')).toBe('Alt+ArrowUp');
    expect(item.get('.mb-kbd').attributes('aria-hidden')).toBe('true');
  });

  it('moves the highlight with the mouse, so pointer and keys share one', async () => {
    mountMenu();
    await trigger().trigger('click');
    await tick();
    const third = wrapper.findAll('[role="menuitem"]')[2]!;
    third.element.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }),
    );
    await tick();
    expect(focusedLabel()).toBe('Duplicate');
    await press('ArrowDown');
    expect(focusedLabel()).toBe('Delete');
  });

  it('opens above the trigger when there is no room below', async () => {
    mountMenu();
    const triggerBox = { top: 700, bottom: 728, left: 0, right: 80, width: 80, height: 28 };
    const menuBox = { top: 732, bottom: 900, left: 0, right: 200, width: 200, height: 168 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.getAttribute('role') === 'menu' ? menuBox : triggerBox) as DOMRect;
    });
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(768);
    await trigger().trigger('click');
    await tick();
    expect(wrapper.get('[role="menu"]').classes()).toContain('mb-menu-button__menu--above');
    vi.restoreAllMocks();
  });

  it('closes on back (a close request) and returns focus to the trigger', async () => {
    vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
    mountMenu();
    await openWith('ArrowDown');
    FakeCloseWatcher.last!.requestClose();
    await tick();
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
  });

  it('Escape does not reach a surrounding dialog', async () => {
    mountMenu();
    const outer = vi.fn();
    await openWith('ArrowDown');
    document.body.addEventListener('keydown', outer);
    await press('Escape');
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
  });

  it('opens from a page shortcut through show(), and names the shortcut', async () => {
    wrapper = mount(MbMenuButton, {
      props: { items, shortcut: 'F' },
      slots: { default: 'Filter' },
      attachTo: document.body,
    });
    expect(trigger().attributes('aria-keyshortcuts')).toBe('F');
    (wrapper.vm as unknown as { show(at: 'first' | 'last'): void }).show('first');
    await tick();
    expect(focusedLabel()).toBe('Rename');
  });

  it('opens through show() on the item with a given id, or the first when it is disabled', async () => {
    wrapper = mount(MbMenuButton, {
      props: { items },
      slots: { default: 'Actions' },
      attachTo: document.body,
    });
    const vm = wrapper.vm as unknown as { show(at: { id: string }): void };
    vm.show({ id: 'duplicate' });
    await tick();
    expect(focusedLabel()).toBe('Duplicate');
    await trigger().trigger('click');
    await tick();
    vm.show({ id: 'archive' });
    await tick();
    expect(focusedLabel()).toBe('Rename');
  });
});
