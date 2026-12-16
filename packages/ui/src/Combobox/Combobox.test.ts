import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { nextTick } from 'vue';
import MbCombobox, { type ComboboxOption } from './Combobox.vue';

const fruits: ComboboxOption[] = [
  { id: 'apple', label: 'Apple' },
  { id: 'banana', label: 'Banana', description: 'Yellow' },
  { id: 'cherry', label: 'Cherry' },
];

const NO_MODIFIERS = { ctrlKey: false, metaKey: false, shiftKey: false };

let wrapper: VueWrapper;

function mountCombobox(props: Record<string, unknown> = {}) {
  wrapper = mount(MbCombobox, {
    props: { label: 'Fruit', options: fruits, ...props },
    attachTo: document.body,
  });
  return wrapper;
}

const input = () => wrapper.get('input');
const listbox = () => wrapper.get('[role="listbox"]');
const activeLabel = () => {
  const id = input().attributes('aria-activedescendant');
  return id ? document.getElementById(id)?.textContent?.trim() : undefined;
};

async function press(key: string, init: KeyboardEventInit = {}) {
  await input().trigger('keydown', { key, ...init });
  await nextTick();
}

afterEach(() => wrapper?.unmount());

describe('MbCombobox', () => {
  it('labels the input and points it at the listbox', () => {
    mountCombobox({ description: 'Pick one' });
    const field = input();
    expect(field.attributes('role')).toBe('combobox');
    expect(field.attributes('aria-autocomplete')).toBe('list');
    expect(field.attributes('aria-expanded')).toBe('false');
    expect(field.attributes('aria-controls')).toBe(listbox().attributes('id'));
    expect(wrapper.get(`label[for="${field.attributes('id')}"]`).text()).toBe('Fruit');
    expect(listbox().attributes('aria-labelledby')).toBe(wrapper.get('label').attributes('id'));
    expect(document.getElementById(field.attributes('aria-describedby')!)?.textContent).toContain(
      'Pick one',
    );
    expect(listbox().isVisible()).toBe(false);
  });

  it('groups consecutive options under a labelled heading, and moves across groups', async () => {
    mountCombobox({
      inline: true,
      options: [
        { id: 'r1', label: 'Apple', group: 'Recent' },
        { id: 'r2', label: 'Banana', group: 'Recent' },
        { id: 'p1', label: 'Cherry', group: 'Pages' },
        { id: 'x', label: 'Date' },
      ],
    });
    const groups = wrapper.findAll('[role="group"]');
    expect(groups).toHaveLength(2);
    const name = (group: (typeof groups)[number]) =>
      document.getElementById(group.attributes('aria-labelledby')!)?.textContent;
    expect(groups.map(name)).toEqual(['Recent', 'Pages']);
    expect(groups[0]!.findAll('[role="option"]').map((o) => o.text())).toEqual(['Apple', 'Banana']);
    expect(wrapper.findAll('[role="option"]')).toHaveLength(4);
    expect(activeLabel()).toBe('Apple');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(activeLabel()).toBe('Cherry');
  });

  it('shows a shortcut and leading content without adding them to the name', () => {
    wrapper = mount(MbCombobox, {
      props: {
        label: 'Command',
        inline: true,
        options: [{ id: 'new', label: 'New item', shortcut: 'C', keyshortcuts: 'C' }],
      },
      slots: { leading: '<svg class="glyph"></svg>' },
      attachTo: document.body,
    });
    const option = wrapper.get('[role="option"]');
    expect(option.attributes('aria-keyshortcuts')).toBe('C');
    expect(option.get('kbd').attributes('aria-hidden')).toBe('true');
    expect(option.get('kbd').text()).toBe('C');
    expect(option.get('.glyph').element.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('reports the modifier keys held while choosing', async () => {
    mountCombobox({ inline: true });
    await press('Enter', { ctrlKey: true });
    await wrapper.findAll('[role="option"]')[1]!.trigger('click', { shiftKey: true });
    expect(wrapper.emitted('select')).toEqual([
      ['apple', { ctrlKey: true, metaKey: false, shiftKey: false }],
      ['banana', { ctrlKey: false, metaKey: false, shiftKey: true }],
    ]);
  });

  it('marks the input invalid and describes it with the error', () => {
    mountCombobox({ description: 'Pick one', error: 'Pick a fruit.' });
    const ids = input().attributes('aria-describedby')!.split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim())).toEqual([
      'Pick one',
      'Pick a fruit.',
    ]);
    expect(input().attributes('aria-invalid')).toBe('true');
  });

  it('expands on ArrowDown, then moves through the options and wraps', async () => {
    mountCombobox();
    await press('ArrowDown');
    expect(input().attributes('aria-expanded')).toBe('true');
    expect(activeLabel()).toBeUndefined();
    await press('ArrowDown');
    expect(activeLabel()).toBe('Apple');
    await press('ArrowDown');
    expect(activeLabel()).toBe('Banana Yellow');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(activeLabel()).toBe('Apple');
    await press('ArrowUp');
    expect(activeLabel()).toBe('Cherry');
    const selected = wrapper.findAll('[aria-selected="true"]');
    expect(selected.map((option) => option.text())).toEqual(['Cherry']);
  });

  it('ArrowUp from collapsed expands, then starts at the last option', async () => {
    mountCombobox();
    await press('ArrowUp');
    await press('ArrowUp');
    expect(activeLabel()).toBe('Cherry');
  });

  it('Alt+ArrowDown expands without moving, Alt+ArrowUp collapses', async () => {
    mountCombobox();
    await press('ArrowDown', { altKey: true });
    expect(input().attributes('aria-expanded')).toBe('true');
    expect(activeLabel()).toBeUndefined();
    await press('ArrowUp', { altKey: true });
    expect(input().attributes('aria-expanded')).toBe('false');
  });

  it('Enter chooses the active option and collapses', async () => {
    mountCombobox();
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('Enter');
    expect(wrapper.emitted('select')).toEqual([['banana', NO_MODIFIERS]]);
    expect(input().attributes('aria-expanded')).toBe('false');
    expect(input().attributes('aria-activedescendant')).toBeUndefined();
  });

  it('Enter without an active option chooses nothing', async () => {
    mountCombobox();
    await press('ArrowDown');
    await press('Enter');
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  it('typing expands and clears the active option', async () => {
    mountCombobox();
    await press('ArrowDown');
    await press('ArrowDown');
    await input().setValue('ch');
    expect(wrapper.emitted('update:modelValue')).toEqual([['ch']]);
    expect(input().attributes('aria-expanded')).toBe('true');
    expect(activeLabel()).toBeUndefined();
  });

  it('Escape collapses first, then clears the text', async () => {
    mountCombobox({ modelValue: 'an' });
    await press('ArrowDown');
    await press('Escape');
    expect(input().attributes('aria-expanded')).toBe('false');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    await press('Escape');
    expect(wrapper.emitted('update:modelValue')).toEqual([['']]);
  });

  it('keeps the active option when the options change and it is still there', async () => {
    mountCombobox();
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    await wrapper.setProps({ options: [fruits[1]!, fruits[2]!] });
    expect(activeLabel()).toBe('Banana Yellow');
    await wrapper.setProps({ options: [fruits[2]!] });
    expect(activeLabel()).toBeUndefined();
  });

  it('shows the empty text as a status when nothing matches', async () => {
    mountCombobox({ options: [], emptyText: 'No fruit matches.' });
    await press('ArrowDown');
    expect(wrapper.get('[role="status"]').text()).toBe('No fruit matches.');
    expect(listbox().isVisible()).toBe(false);
  });

  it('renders the status text in a live region', () => {
    mountCombobox({ status: '3 results' });
    expect(wrapper.get('[role="status"]').text()).toBe('3 results');
  });

  it('chooses an option on click', async () => {
    mountCombobox();
    await press('ArrowDown');
    await wrapper.findAll('[role="option"]')[2]!.trigger('click');
    expect(wrapper.emitted('select')).toEqual([['cherry', NO_MODIFIERS]]);
  });

  it('collapses on a pointer down outside', async () => {
    mountCombobox();
    await press('ArrowDown');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(input().attributes('aria-expanded')).toBe('false');
  });

  it('Tab collapses without choosing', async () => {
    mountCombobox();
    await press('ArrowDown');
    await press('ArrowDown');
    await press('Tab');
    expect(input().attributes('aria-expanded')).toBe('false');
    expect(wrapper.emitted('select')).toBeUndefined();
  });

  describe('inline', () => {
    it('is always expanded with the first option active', () => {
      mountCombobox({ inline: true });
      expect(input().attributes('aria-expanded')).toBe('true');
      expect(listbox().isVisible()).toBe(true);
      expect(activeLabel()).toBe('Apple');
    });

    it('Enter runs the top match and stays expanded', async () => {
      mountCombobox({ inline: true });
      await press('Enter');
      expect(wrapper.emitted('select')).toEqual([['apple', NO_MODIFIERS]]);
      expect(input().attributes('aria-expanded')).toBe('true');
    });

    it('the first option becomes active when the options change', async () => {
      mountCombobox({ inline: true });
      await press('ArrowDown');
      await wrapper.setProps({ options: [fruits[2]!] });
      expect(activeLabel()).toBe('Cherry');
    });

    it('Escape clears the text, and passes through once it is empty', async () => {
      mountCombobox({ inline: true, modelValue: 'ch' });
      const first = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      input().element.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(true);
      expect(wrapper.emitted('update:modelValue')).toEqual([['']]);
      await wrapper.setProps({ modelValue: '' });
      const second = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      input().element.dispatchEvent(second);
      expect(second.defaultPrevented).toBe(false);
    });
  });
});
