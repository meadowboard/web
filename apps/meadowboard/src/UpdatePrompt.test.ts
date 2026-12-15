import { ANNOUNCE_DELAY_MS, MbLiveRegion } from '@meadowboard/ui';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { defineComponent, h, nextTick, ref } from 'vue';
import { createI18n, loadMessages } from './i18n/index.ts';

const state = vi.hoisted(() => ({ update: vi.fn() }));
const offlineReady = ref(false);
const updateAvailable = ref(false);

vi.mock('./pwa.ts', () => ({
  useServiceWorker: () => ({ offlineReady, updateAvailable, update: state.update }),
}));

const { default: UpdatePrompt } = await import('./UpdatePrompt.vue');

async function mountPrompt() {
  const i18n = createI18n({ locale: 'en', messages: await loadMessages('en') });
  const Host = defineComponent(() => () => [h(MbLiveRegion), h(UpdatePrompt)]);
  return mount(Host, { global: { plugins: [i18n] } });
}

describe('UpdatePrompt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    offlineReady.value = false;
    updateAvailable.value = false;
    state.update.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('stays hidden until a new version is waiting, then says so quietly', async () => {
    const wrapper = await mountPrompt();
    expect(wrapper.find('.update-line').exists()).toBe(false);

    updateAvailable.value = true;
    await nextTick();
    expect(wrapper.get('.update-line span:not(.dot)').text()).toBe('New version ready');
    expect(wrapper.get('button').text()).toBe('Reload');
    expect(wrapper.get('button').attributes('aria-label')).toBe('Reload to update');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
    expect(wrapper.get('[data-mb-live="polite"]').text()).toBe('A new version is ready.');
  });

  it('applies the update from the reload button', async () => {
    updateAvailable.value = true;
    const wrapper = await mountPrompt();
    await wrapper.get('button').trigger('click');
    expect(state.update).toHaveBeenCalledOnce();
  });

  it('announces when the app is ready to work offline', async () => {
    const wrapper = await mountPrompt();
    offlineReady.value = true;
    await nextTick();
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
    expect(wrapper.get('[data-mb-live="polite"]').text()).toBe('The app is ready to work offline.');
  });
});
