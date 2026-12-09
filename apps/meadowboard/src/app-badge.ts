import { onScopeDispose, watch, type Ref } from 'vue';

type BadgingNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

const ignore = () => undefined;

/** Removes any count from the installed app's icon, for example when the account signs out. */
export function clearAppIcon(): void {
  (navigator as BadgingNavigator).clearAppBadge?.().catch(ignore);
}

/**
 * Shows a count on the installed app's icon (the Badging API), such as the number of unread
 * Inbox entries, and clears it when the count reaches zero or the app shell closes.
 * Browsers without the API, and ones that refuse it (not installed, permission), change nothing.
 */
export function showCountOnAppIcon(count: Ref<number>): void {
  const nav = navigator as BadgingNavigator;
  if (typeof nav.setAppBadge !== 'function' || typeof nav.clearAppBadge !== 'function') return;
  watch(
    count,
    (value) => {
      if (value > 0) nav.setAppBadge?.(value).catch(ignore);
      else clearAppIcon();
    },
    { immediate: true },
  );
  onScopeDispose(clearAppIcon);
}
