import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import MbTooltip, { OPEN_DELAY_MS, resetTooltipsForTests, WARM_MS } from './Tooltip.vue';

function mountTip(props: Record<string, unknown> = {}) {
  return mount(MbTooltip, {
    props: { text: 'Archive moves it out of the sidebar', ...props },
    slots: { default: '<button type="button" aria-describedby="help">Archive</button>' },
    attachTo: document.body,
  });
}

const tip = (wrapper: ReturnType<typeof mountTip>) => wrapper.get('[role="tooltip"]');
const hover = (wrapper: ReturnType<typeof mountTip>, type = 'pointerenter') =>
  wrapper
    .get('.mb-tooltip-anchor')
    .element.dispatchEvent(Object.assign(new Event(type), { pointerType: 'mouse' }));

describe('MbTooltip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetTooltipsForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('describes its trigger, keeping existing descriptions', () => {
    const wrapper = mountTip();
    const id = tip(wrapper).attributes('id');
    expect(wrapper.get('button').attributes('aria-describedby')).toBe(`help ${id}`);
    expect(tip(wrapper).attributes('hidden')).toBeDefined();
    expect(tip(wrapper).attributes('aria-hidden')).toBeUndefined();
  });

  it('in label mode only shows the name and is hidden from assistive technology', () => {
    const wrapper = mountTip({ mode: 'label' });
    expect(wrapper.get('button').attributes('aria-describedby')).toBe('help');
    expect(tip(wrapper).attributes('aria-hidden')).toBe('true');
  });

  it('opens after the hover delay and closes when the pointer leaves', async () => {
    const wrapper = mountTip();
    hover(wrapper);
    vi.advanceTimersByTime(OPEN_DELAY_MS - 1);
    await wrapper.vm.$nextTick();
    expect(tip(wrapper).attributes('hidden')).toBeDefined();
    vi.advanceTimersByTime(1);
    await wrapper.vm.$nextTick();
    expect(tip(wrapper).attributes('hidden')).toBeUndefined();

    hover(wrapper, 'pointerleave');
    vi.advanceTimersByTime(200);
    await wrapper.vm.$nextTick();
    expect(tip(wrapper).attributes('hidden')).toBeDefined();
  });

  it('opens the next tooltip at once shortly after one closed', async () => {
    const first = mountTip();
    hover(first);
    vi.advanceTimersByTime(OPEN_DELAY_MS);
    hover(first, 'pointerleave');
    vi.advanceTimersByTime(150);

    const second = mountTip();
    hover(second);
    vi.advanceTimersByTime(0);
    await second.vm.$nextTick();
    expect(tip(second).attributes('hidden')).toBeUndefined();

    hover(second, 'pointerleave');
    vi.advanceTimersByTime(150 + WARM_MS);
    const third = mountTip();
    hover(third);
    vi.advanceTimersByTime(0);
    await third.vm.$nextTick();
    expect(tip(third).attributes('hidden')).toBeDefined();
  });

  it('ignores touch', async () => {
    const wrapper = mountTip();
    wrapper
      .get('.mb-tooltip-anchor')
      .element.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'touch' }));
    vi.advanceTimersByTime(OPEN_DELAY_MS * 2);
    await wrapper.vm.$nextTick();
    expect(tip(wrapper).attributes('hidden')).toBeDefined();
  });

  it('closes on Escape without moving focus', async () => {
    const wrapper = mountTip();
    hover(wrapper);
    vi.advanceTimersByTime(OPEN_DELAY_MS);
    const button = wrapper.get('button').element as HTMLButtonElement;
    button.focus();
    await wrapper.vm.$nextTick();
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(tip(wrapper).attributes('hidden')).toBeDefined();
    expect(document.activeElement).toBe(button);
  });

  it('shows a shortcut hint after the text', () => {
    const wrapper = mountTip({ keys: [['Ctrl', 'K']] });
    expect(
      tip(wrapper)
        .findAll('kbd')
        .map((k) => k.text()),
    ).toEqual(['Ctrl', 'K']);
  });
});
