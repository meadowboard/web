import { onBeforeUnmount, watch, type Ref } from 'vue';

/** The parts of the CloseWatcher API (HTML standard) used here; TypeScript's DOM library lacks it. */
interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}

type CloseWatcherConstructor = new () => CloseWatcherLike;

/**
 * While `open` is true, a close request (the Android back button or gesture, or Escape) calls
 * `close`, through a CloseWatcher where the browser has one. A menu or a picker that is open as
 * a sheet then closes on back, as a native dialog does, instead of the page navigating away.
 * The newest watcher handles a request first, so one inside an open dialog closes before it.
 */
export function useCloseRequest(open: Ref<boolean>, close: () => void): void {
  let watcher: CloseWatcherLike | undefined;

  function release() {
    if (!watcher) return;
    watcher.onclose = null;
    watcher.destroy();
    watcher = undefined;
  }

  watch(open, (isOpen) => {
    release();
    const Watcher = (globalThis as { CloseWatcher?: CloseWatcherConstructor }).CloseWatcher;
    if (!isOpen || !Watcher) return;
    try {
      watcher = new Watcher();
    } catch {
      // Too many watchers without a user action: Escape is still handled by the component.
      return;
    }
    watcher.onclose = () => {
      watcher = undefined;
      close();
    };
  });

  onBeforeUnmount(release);
}
