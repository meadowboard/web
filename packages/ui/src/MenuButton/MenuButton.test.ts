import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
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

afterEach(() => wrapper?.unmount());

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
});
