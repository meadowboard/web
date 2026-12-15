import { ANNOUNCE_DELAY_MS, MbLiveRegion } from '@meadowboard/ui';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { defineComponent, h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import ErrorBoundary from './ErrorBoundary.vue';
import { createI18n, loadMessages } from './i18n/index.ts';

const broken = ref(true);
const Page = defineComponent(() => () => {
  if (broken.value) throw new Error('boom');
  return h('h1', 'Fine');
});

async function mountBoundary() {
  const i18n = createI18n({ locale: 'en', messages: await loadMessages('en') });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Page },
      { path: '/other', component: Page },
    ],
  });
  await router.push('/');
  const Host = defineComponent(() => () => [
    h(MbLiveRegion),
    h('main', h(ErrorBoundary, null, { default: () => h(Page) })),
  ]);
  const wrapper = mount(Host, { global: { plugins: [i18n, router] }, attachTo: document.body });
  return { wrapper, router };
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    broken.value = true;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows a message in place of a page that fails, and says so', async () => {
    const { wrapper } = await mountBoundary();
    await nextTick();
    const crash = wrapper.get('[data-crash]');
    expect(crash.get('h1').text()).toBe("This part of the page couldn't be shown");
    expect(crash.findAll('button').map((b) => b.text())).toEqual(['Reload', 'Copy details']);
    expect(document.activeElement).toBe(crash.get('h1').element);
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    await nextTick();
    expect(wrapper.get('[data-mb-live="assertive"]').text()).toBe(
      "This part of the page couldn't be shown",
    );
    wrapper.unmount();
  });

  it('copies the error details', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { wrapper } = await mountBoundary();
    await nextTick();
    await wrapper.findAll('[data-crash] button')[1]!.trigger('click');
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0]![0]).toContain('Error: boom');
    wrapper.unmount();
  });

  it('tries again on the next page', async () => {
    const { wrapper, router } = await mountBoundary();
    await nextTick();
    expect(wrapper.find('[data-crash]').exists()).toBe(true);
    broken.value = false;
    await router.push('/other');
    await nextTick();
    expect(wrapper.find('[data-crash]').exists()).toBe(false);
    expect(wrapper.get('h1').text()).toBe('Fine');
    wrapper.unmount();
  });
});
