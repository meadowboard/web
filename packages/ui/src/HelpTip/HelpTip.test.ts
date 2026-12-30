import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { MbLiveRegion } from '../Announcer/index.ts';
import MbHelpTip, { HOVER_DELAY_MS } from './HelpTip.vue';

function mountTip() {
  return mount(MbHelpTip, {
    props: { label: 'About teams', text: 'Members see all of its projects.' },
    attachTo: document.body,
  });
}

type Tip = ReturnType<typeof mountTip>;
const shown = (wrapper: Tip) =>
  wrapper.get(`#${wrapper.get('button').attributes('aria-controls')}`);
const expanded = (wrapper: Tip) => wrapper.get('button').attributes('aria-expanded');
const pointer = (wrapper: Tip, type: string, pointerType = 'mouse') =>
  wrapper.element.dispatchEvent(Object.assign(new Event(type), { pointerType }));

describe('MbHelpTip', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('is a named button that controls an empty element while closed', () => {
    const wrapper = mountTip();
    const button = wrapper.get('button');
    expect(button.attributes('aria-label')).toBe('About teams');
    expect(expanded(wrapper)).toBe('false');
    expect(shown(wrapper).text()).toBe('');
  });

  it('shows and hides the text on click', async () => {
    const wrapper = mountTip();
    await wrapper.get('button').trigger('click');
    expect(expanded(wrapper)).toBe('true');
    expect(shown(wrapper).text()).toBe('Members see all of its projects.');
    await wrapper.get('button').trigger('click');
    expect(expanded(wrapper)).toBe('false');
    expect(shown(wrapper).text()).toBe('');
  });

  it('announces the text when it is clicked open, not when a mouse rests on it', async () => {
    const region = mount(MbLiveRegion);
    const said = () => region.get('[data-mb-live="polite"]').text();
    const wrapper = mountTip();
    pointer(wrapper, 'pointerenter');
    await vi.advanceTimersByTimeAsync(HOVER_DELAY_MS + 200);
    expect(expanded(wrapper)).toBe('true');
    expect(said()).toBe('');
    await wrapper.get('button').trigger('click');
    await vi.advanceTimersByTimeAsync(200);
    expect(said()).toBe('Members see all of its projects.');
  });

  it('closes on Escape, keeping the key from what is around it', async () => {
    const wrapper = mountTip();
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    await wrapper.get('button').trigger('click');
    await wrapper.get('button').trigger('keydown', { key: 'Escape' });
    expect(expanded(wrapper)).toBe('false');
    expect(outer).not.toHaveBeenCalled();
    await wrapper.get('button').trigger('keydown', { key: 'Escape' });
    expect(outer).toHaveBeenCalledOnce();
    document.body.removeEventListener('keydown', outer);
  });

  it('closes on a press elsewhere and when focus leaves', async () => {
    const wrapper = mountTip();
    await wrapper.get('button').trigger('click');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(expanded(wrapper)).toBe('false');
    await wrapper.get('button').trigger('click');
    await wrapper.get('button').trigger('focusout');
    expect(expanded(wrapper)).toBe('false');
  });

  it('follows a resting mouse, and a click keeps it open', async () => {
    const wrapper = mountTip();
    pointer(wrapper, 'pointerenter');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    await nextTick();
    expect(expanded(wrapper)).toBe('true');
    pointer(wrapper, 'pointerleave');
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(expanded(wrapper)).toBe('false');

    pointer(wrapper, 'pointerenter');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    await wrapper.get('button').trigger('click');
    pointer(wrapper, 'pointerleave');
    vi.advanceTimersByTime(200);
    await nextTick();
    expect(expanded(wrapper)).toBe('true');
  });

  it('ignores touch hovering, so a tap is one toggle', async () => {
    const wrapper = mountTip();
    pointer(wrapper, 'pointerenter', 'touch');
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    await nextTick();
    expect(expanded(wrapper)).toBe('false');
  });
});
