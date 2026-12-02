import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { nextTick } from 'vue';
import { ANNOUNCE_DELAY_MS, announce, MbLiveRegion } from './index.ts';

describe('live announcer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function settle() {
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
  }

  it('renders a polite status region and an assertive alert region', () => {
    const wrapper = mount(MbLiveRegion);
    const polite = wrapper.get('[data-mb-live="polite"]');
    const assertive = wrapper.get('[data-mb-live="assertive"]');

    expect(polite.attributes()).toMatchObject({
      role: 'status',
      'aria-live': 'polite',
      'aria-atomic': 'true',
    });
    expect(assertive.attributes()).toMatchObject({
      role: 'alert',
      'aria-live': 'assertive',
      'aria-atomic': 'true',
    });
    expect(wrapper.classes()).toContain('mb-visually-hidden');
  });

  it('routes messages by politeness', async () => {
    const wrapper = mount(MbLiveRegion);
    announce('Saved');
    announce('Could not save', { politeness: 'assertive' });
    await settle();

    expect(wrapper.get('[data-mb-live="polite"]').text()).toBe('Saved');
    expect(wrapper.get('[data-mb-live="assertive"]').text()).toBe('Could not save');
  });

  it('clears the region before repeating the same message', async () => {
    const wrapper = mount(MbLiveRegion);
    const polite = () => wrapper.get('[data-mb-live="polite"]').text();
    announce('Synced');
    await settle();

    announce('Synced');
    await nextTick();
    expect(polite()).toBe('');
    await settle();
    expect(polite()).toBe('Synced');
  });

  it('replaces a pending message with a newer one', async () => {
    const wrapper = mount(MbLiveRegion);
    announce('First');
    announce('Second');
    await settle();
    expect(wrapper.get('[data-mb-live="polite"]').text()).toBe('Second');
  });
});
