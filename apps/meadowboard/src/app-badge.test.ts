import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { effectScope, nextTick, ref } from 'vue';
import { showCountOnAppIcon } from './app-badge.ts';

describe('showCountOnAppIcon', () => {
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };

  afterEach(() => {
    delete (nav as { setAppBadge?: unknown }).setAppBadge;
    delete (nav as { clearAppBadge?: unknown }).clearAppBadge;
  });

  it('shows the count, clears it at zero and when the app closes', async () => {
    nav.setAppBadge = vi.fn(() => Promise.resolve());
    nav.clearAppBadge = vi.fn(() => Promise.resolve());
    const count = ref(3);
    const scope = effectScope();
    scope.run(() => showCountOnAppIcon(count));
    expect(nav.setAppBadge).toHaveBeenLastCalledWith(3);

    count.value = 0;
    await nextTick();
    expect(nav.clearAppBadge).toHaveBeenCalledTimes(1);

    count.value = 5;
    await nextTick();
    expect(nav.setAppBadge).toHaveBeenLastCalledWith(5);

    scope.stop();
    expect(nav.clearAppBadge).toHaveBeenCalledTimes(2);
  });

  it('does nothing where the Badging API is missing or refuses', async () => {
    const count = ref(1);
    const scope = effectScope();
    expect(() => scope.run(() => showCountOnAppIcon(count))).not.toThrow();
    scope.stop();

    nav.setAppBadge = vi.fn(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    nav.clearAppBadge = vi.fn(() => Promise.resolve());
    const refused = effectScope();
    refused.run(() => showCountOnAppIcon(count));
    await Promise.resolve();
    expect(nav.setAppBadge).toHaveBeenCalledWith(1);
    refused.stop();
  });
});
