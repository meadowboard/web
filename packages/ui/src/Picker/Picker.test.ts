import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import MbPicker, { type PickerOption } from './Picker.vue';

const statuses: PickerOption[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'done', label: 'Done' },
];

const people: PickerOption[] = [
  { id: 'ana', label: 'Ana Novák', group: 'People' },
  { id: 'jiri', label: 'Jiří Dvořák', group: 'People' },
  { id: 'triage', label: 'Triage bot', description: 'Agent', group: 'Agents' },
];

let wrapper: VueWrapper;
const tick = () => new Promise((resolve) => setTimeout(resolve));

function mountPicker(props: Record<string, unknown> = {}) {
  wrapper = mount(MbPicker, {
    props: {
      label: 'Status',
      options: statuses,
      emptyText: 'No matches',
      modelValue: 'todo',
      'onUpdate:modelValue': (value: unknown) => wrapper.setProps({ modelValue: value }),
      ...props,
    },
    slots: {
      default: 'To do',
      option: '<span class="glyph" data-test="glyph"></span>',
    },
    attachTo: document.body,
  });
  return wrapper;
}

const trigger = () => wrapper.get('.mb-picker__trigger');
const input = () => wrapper.get('input[role="combobox"]');
const activeLabel = () => {
  const id = input().attributes('aria-activedescendant');
  return id ? document.getElementById(id)?.querySelector('.mb-picker__label')?.textContent : null;
};
const value = () => (wrapper.props() as Record<string, unknown>).modelValue;
const optionLabels = () => wrapper.findAll('.mb-picker__label').map((o) => o.text());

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

async function open() {
  await trigger().trigger('click');
  await tick();
}

async function press(key: string) {
  await input().trigger('keydown', { key });
  await tick();
}

async function type(text: string) {
  await input().setValue(text);
  await tick();
}

afterEach(() => wrapper?.unmount());

describe('MbPicker', () => {
  it('names the trigger by what it picks plus the current value', () => {
    mountPicker();
    expect(trigger().text().replace(/\s+/g, ' ')).toBe('Status To do');
    expect(trigger().attributes()).toMatchObject({
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
    });
  });

  it('opens with focus in the filter field and the current value active and selected', async () => {
    mountPicker();
    await open();
    expect(trigger().attributes('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(input().element);
    const listbox = wrapper.get('[role="listbox"]');
    expect(input().attributes('aria-controls')).toBe(listbox.attributes('id'));
    expect(listbox.attributes('aria-multiselectable')).toBeUndefined();
    expect(activeLabel()).toBe('To do');
    expect(wrapper.findAll('[role="option"]').map((o) => o.attributes('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ]);
    expect(wrapper.findAll('[data-test="glyph"]')).toHaveLength(4);
  });

  it('filters as you type, ignoring case and accents, and starts on the top match', async () => {
    mountPicker({ options: people, label: 'Assignee', modelValue: null });
    await open();
    await type('jiri');
    expect(optionLabels()).toEqual(['Jiří Dvořák']);
    expect(activeLabel()).toBe('Jiří Dvořák');
    await type('agent');
    expect(optionLabels()).toEqual(['Triage bot']);
  });

  it('chooses with Enter, closes and returns focus to the trigger', async () => {
    mountPicker();
    await open();
    await press('ArrowDown');
    expect(activeLabel()).toBe('In progress');
    await press('Enter');
    expect(wrapper.emitted('update:modelValue')).toEqual([['doing']]);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
  });

  it('wraps with the arrows and jumps with Page keys', async () => {
    mountPicker({ modelValue: null });
    await open();
    await press('ArrowUp');
    expect(activeLabel()).toBe('Done');
    await press('ArrowDown');
    expect(activeLabel()).toBe('Backlog');
    await press('PageDown');
    expect(activeLabel()).toBe('Done');
    await press('PageUp');
    expect(activeLabel()).toBe('Backlog');
  });

  it('says when nothing matches instead of showing an empty popup', async () => {
    mountPicker();
    await open();
    await type('zzz');
    expect(wrapper.get('[role="listbox"]').isVisible()).toBe(false);
    expect(wrapper.get('.mb-picker__empty').text()).toBe('No matches');
    expect(wrapper.get('[role="status"]').text()).toBe('No matches');
    expect(input().attributes('aria-activedescendant')).toBeUndefined();
  });

  it('offers to create what was typed when nothing has that name', async () => {
    mountPicker({ createLabel: (text: string) => `Create status “${text}”` });
    await open();
    await type('Review');
    expect(optionLabels()).toEqual(['Create status “Review”']);
    await press('Enter');
    expect(wrapper.emitted('create')).toEqual([['Review']]);
    await open();
    await type('done');
    expect(optionLabels()).toEqual(['Done']);
  });

  it('groups options under their headings', async () => {
    mountPicker({ options: people, label: 'Assignee', modelValue: null });
    await open();
    const groups = wrapper.findAll('[role="group"]');
    expect(groups.map((g) => wrapper.get(`#${g.attributes('aria-labelledby')}`).text())).toEqual([
      'People',
      'Agents',
    ]);
    expect(groups[1]!.get('[role="option"]').text()).toBe('Triage bot Agent');
  });

  it('with multiple values, toggles, stays open, counts and clears', async () => {
    mountPicker({
      label: 'Labels',
      multiple: true,
      modelValue: ['todo'],
      selectedText: (n: number) => `${n} selected`,
      clearLabel: 'Clear',
    });
    await open();
    expect(wrapper.get('[role="listbox"]').attributes('aria-multiselectable')).toBe('true');
    await press('ArrowDown');
    await press('Enter');
    expect(value()).toEqual(['todo', 'doing']);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    expect(wrapper.get('.mb-picker__footer').text()).toContain('2 selected');
    await press('ArrowUp');
    await press('Enter');
    expect(value()).toEqual(['doing']);
    await wrapper.get('.mb-picker__clear').trigger('click');
    expect(value()).toEqual([]);
    expect(document.activeElement).toBe(input().element);
  });

  it('closes on back (a close request) and returns focus to the trigger', async () => {
    vi.stubGlobal('CloseWatcher', FakeCloseWatcher);
    mountPicker();
    await open();
    FakeCloseWatcher.last!.requestClose();
    await tick();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
    vi.unstubAllGlobals();
  });

  it('Escape closes, returns focus, and does not reach a surrounding dialog', async () => {
    mountPicker();
    await open();
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    await press('Escape');
    document.body.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
  });

  it('a click chooses; pressing outside closes without choosing', async () => {
    mountPicker();
    await open();
    await wrapper.findAll('[role="option"]')[3]!.trigger('click');
    expect(value()).toBe('done');
    await open();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await tick();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it('ArrowDown on the trigger opens it; a disabled trigger does not', async () => {
    mountPicker();
    await trigger().trigger('keydown', { key: 'ArrowDown' });
    await tick();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    wrapper.unmount();
    mountPicker({ disabled: true });
    await trigger().trigger('click');
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it('opens from code and says when it closes', async () => {
    mountPicker();
    (wrapper.vm as unknown as { show(): void }).show();
    await tick();
    expect(document.activeElement).toBe(input().element);
    await press('Escape');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});

describe('MbPicker as a bottom sheet', () => {
  afterEach(() => {
    wrapper?.unmount();
    vi.unstubAllGlobals();
  });

  function asSheet() {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width < 40rem)',
      addEventListener() {},
      removeEventListener() {},
    }));
  }

  it('keeps the on-screen keyboard down for a short list until the field is tapped', async () => {
    asSheet();
    mountPicker();
    await trigger().trigger('click');
    await tick();
    expect(document.activeElement).toBe(input().element);
    expect(input().attributes('inputmode')).toBe('none');
    await input().trigger('pointerdown');
    expect(input().attributes('inputmode')).toBeUndefined();
  });

  it('brings the keyboard up at once for a list longer than eight', async () => {
    asSheet();
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }));
    mountPicker({ options: many, modelValue: null });
    await trigger().trigger('click');
    await tick();
    expect(document.activeElement).toBe(input().element);
    expect(input().attributes('inputmode')).toBeUndefined();
  });

  it('never holds the keyboard back for a popup beside its trigger', async () => {
    mountPicker();
    await trigger().trigger('click');
    await tick();
    expect(input().attributes('inputmode')).toBeUndefined();
  });
});
