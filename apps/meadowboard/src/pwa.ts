import { readonly, ref } from 'vue';
import { registerSW } from 'virtual:pwa-register';

const offlineReady = ref(false);
const updateAvailable = ref(false);
let applyUpdate: (reload?: boolean) => Promise<void> = async () => {};

/**
 * Registers the service worker that precaches the app shell, so the client starts without a
 * network connection. A new version is installed in the background and waits until
 * `update()` is called.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  applyUpdate = registerSW({
    immediate: true,
    onOfflineReady() {
      offlineReady.value = true;
    },
    onNeedRefresh() {
      updateAvailable.value = true;
    },
  });
}

export function useServiceWorker() {
  return {
    /** True once the app shell is cached and the client works offline. */
    offlineReady: readonly(offlineReady),
    /** True when a new version is installed and waiting. */
    updateAvailable: readonly(updateAvailable),
    /** Activates the waiting version and reloads the page. */
    update: () => applyUpdate(true),
  };
}
