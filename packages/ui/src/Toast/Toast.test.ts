import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { ANNOUNCE_DELAY_MS, MbLiveRegion } from '../Announcer/index.ts';
import {
  dismissToast,
  isToastShown,
  MAX_TOASTS,
  MbToastRegion,
  resetToastsForTests,
  toast,
  TOAST_ACTION_MS,
  TOAST_PLAIN_MS,
} from './index.ts';

function mountRegion() {
  return mount(
    {
      components: { MbToastRegion, MbLiveRegion },
      template: `<main><button id="before" type="button">Before</button>
        <MbToastRegion label="Notifications" close-label="Close" /></main><MbLiveRegion />`,
    },
    { attachTo: document.body },
  );
}

const messages = (wrapper: ReturnType<typeof mountRegion>) =>
  wrapper.findAll('.mb-toast-message').map((m) => m.text());

describe('MbToastRegion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetToastsForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('says whether a toast is still shown', () => {
    const id = toast('Saved');
    expect(isToastShown(id)).toBe(true);
    dismissToast(id);
    expect(isToastShown(id)).toBe(false);
  });

  it('is a labelled region that is always there, and reads each message once', async () => {
    const wrapper = mountRegion();
    const region = wrapper.get('section');
    expect(region.attributes('aria-label')).toBe('Notifications');
    expect(region.attributes('aria-live')).toBeUndefined();

    toast('Moved 2 items to Done.');
    await nextTick();
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Moved 2 items to Done.']);
    expect(wrapper.get('[data-mb-live="polite"]').text()).toBe('Moved 2 items to Done.');
    // The toast itself is not live, so it is not read twice.
    expect(wrapper.get('.mb-toast').attributes('role')).toBeUndefined();
    wrapper.unmount();
  });

  it('reads errors assertively and keeps them until closed', async () => {
    const wrapper = mountRegion();
    toast('Could not move WEB-2.', { kind: 'error' });
    await nextTick();
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
    expect(wrapper.get('[data-mb-live="assertive"]').text()).toBe('Could not move WEB-2.');
    vi.advanceTimersByTime(60_000);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Could not move WEB-2.']);
    await wrapper.get('.mb-toast button').trigger('click');
    expect(messages(wrapper)).toEqual([]);
    wrapper.unmount();
  });

  it('closes a plain toast after 4 seconds and one with an action after 6', async () => {
    const wrapper = mountRegion();
    toast('Saved.');
    toast('Archived WEB-2.', { action: { label: 'Undo', run: () => {} } });
    await nextTick();
    vi.advanceTimersByTime(TOAST_PLAIN_MS);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Archived WEB-2.']);
    vi.advanceTimersByTime(TOAST_ACTION_MS - TOAST_PLAIN_MS);
    await nextTick();
    expect(messages(wrapper)).toEqual([]);
    wrapper.unmount();
  });

  it('pauses while hovered or focused, then gives the full time again', async () => {
    const wrapper = mountRegion();
    toast('Saved.');
    await nextTick();
    vi.advanceTimersByTime(TOAST_PLAIN_MS - 100);
    await wrapper.get('section').trigger('pointerenter');
    vi.advanceTimersByTime(60_000);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Saved.']);
    await wrapper.get('section').trigger('pointerleave');
    vi.advanceTimersByTime(TOAST_PLAIN_MS - 100);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Saved.']);

    await wrapper.get('.mb-toast button').trigger('focusin');
    vi.advanceTimersByTime(60_000);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Saved.']);
    wrapper.unmount();
  });

  it('pauses while the page is hidden', async () => {
    const wrapper = mountRegion();
    toast('Saved.');
    await nextTick();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();
    vi.advanceTimersByTime(60_000);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Saved.']);
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();
    vi.advanceTimersByTime(TOAST_PLAIN_MS);
    await nextTick();
    expect(messages(wrapper)).toEqual([]);
    wrapper.unmount();
  });

  it(`shows at most ${MAX_TOASTS}, dropping the oldest`, async () => {
    const wrapper = mountRegion();
    for (const n of [1, 2, 3, 4]) toast(`Toast ${n}`);
    await nextTick();
    expect(messages(wrapper)).toEqual(['Toast 2', 'Toast 3', 'Toast 4']);
    wrapper.unmount();
  });

  it('runs the action, closes the toast and shows the shortcut', async () => {
    const wrapper = mountRegion();
    const run = vi.fn();
    toast('Archived WEB-2.', {
      action: { label: 'Undo', run, keys: [['Ctrl', 'Z']], ariaKeys: 'Control+Z' },
    });
    await nextTick();
    const action = wrapper.get('.mb-toast-action');
    expect(action.attributes('aria-keyshortcuts')).toBe('Control+Z');
    expect(action.find('.mb-kbd').exists()).toBe(true);
    await action.trigger('click');
    await nextTick();
    expect(run).toHaveBeenCalledOnce();
    expect(messages(wrapper)).toEqual([]);
    wrapper.unmount();
  });

  it('closes on Escape and sends focus to the next toast, then back where it was', async () => {
    const wrapper = mountRegion();
    const before = wrapper.get('#before').element as HTMLElement;
    before.focus();
    toast('First.');
    toast('Second.');
    await nextTick();
    const firstClose = wrapper.findAll('.mb-toast button')[0]!.element as HTMLElement;
    firstClose.focus();
    await wrapper.findAll('.mb-toast')[0]!.trigger('keydown', { key: 'Escape' });
    await nextTick();
    expect(messages(wrapper)).toEqual(['Second.']);
    expect(document.activeElement).toBe(wrapper.get('.mb-toast button').element);

    await wrapper.get('.mb-toast').trigger('keydown', { key: 'Escape' });
    await nextTick();
    expect(messages(wrapper)).toEqual([]);
    expect(document.activeElement).toBe(before);
    wrapper.unmount();
  });
});
