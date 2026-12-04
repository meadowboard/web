import { resetToastsForTests } from '@meadowboard/ui';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { mountApp } from '../test-utils.ts';
import { resetUndoForTests } from '../undo.ts';
import { TOUCH_HOLD_MS } from './row-drag.ts';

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
    },
  },
  ...['Write copy', 'Pick font'].map((title, index) => ({
    kind: 'item',
    record: {
      id: `i${index + 1}`,
      project_id: 'p1',
      number: index + 1,
      title,
      status_id: 's1',
      rank: `a${index}`,
      priority: 0,
      version: 1,
    },
  })),
];

const pointer = (type: string, init: PointerEventInit) =>
  new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    isPrimary: true,
    pointerId: 1,
    ...init,
  });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('row drag on touch screens', () => {
  afterEach(() => {
    resetUndoForTests();
    resetToastsForTests();
  });

  it('lifts a row after the finger rests on it, and then keeps the page from scrolling', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const title = wrapper.get('.item-list a.title').element;
    title.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 }));
    await wait(TOUCH_HOLD_MS / 2);
    expect(wrapper.find('.drag-ghost').exists()).toBe(false);
    await wait(TOUCH_HOLD_MS / 2 + 50);
    expect(wrapper.get('.drag-ghost').text()).toContain('Write copy');
    expect(wrapper.get('li.row.lifted').text()).toContain('Write copy');

    const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);

    document.dispatchEvent(pointer('pointercancel', { pointerType: 'touch' }));
    await wait(0);
    expect(wrapper.find('.drag-ghost').exists()).toBe(false);
    wrapper.unmount();
  });

  it('lets the finger scroll when it moves before the hold ends', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    const title = wrapper.get('.item-list a.title').element;
    title.dispatchEvent(pointer('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 }));
    document.dispatchEvent(
      pointer('pointermove', { pointerType: 'touch', clientX: 10, clientY: 30 }),
    );
    await wait(TOUCH_HOLD_MS + 50);
    expect(wrapper.find('.drag-ghost').exists()).toBe(false);
    const move = new TouchEvent('touchmove', { bubbles: true, cancelable: true });
    document.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    wrapper.unmount();
  });

  it('leaves presses on the row checkbox and menu alone', async () => {
    const { wrapper } = await mountApp({ path: '/projects/WEB', records });
    for (const selector of ['input[type="checkbox"]', '.row-menu button']) {
      wrapper
        .get(`.item-list ${selector}`)
        .element.dispatchEvent(pointer('pointerdown', { pointerType: 'touch' }));
      await wait(TOUCH_HOLD_MS + 50);
      expect(wrapper.find('.drag-ghost').exists()).toBe(false);
    }
    wrapper.unmount();
  });
});
