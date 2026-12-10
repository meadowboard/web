import { readonly, shallowRef } from 'vue';

/** The `beforeinstallprompt` event (not in the DOM typings): the browser's offer to install. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const offer = shallowRef<InstallPromptEvent>();
const installed = shallowRef(false);

/**
 * Keeps the browser's offer to install the app, so Preferences can show an Install button
 * instead of the browser's own banner. Call it as early as possible: browsers make the offer
 * soon after the page loads. Browsers without the offer (such as Safari) never show the button.
 */
export function listenForInstallOffer(target: Window = window): void {
  target.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer.value = event as InstallPromptEvent;
  });
  target.addEventListener('appinstalled', () => {
    offer.value = undefined;
    installed.value = true;
  });
}

/** Shows the browser's install prompt. An offer can be used once; the next one comes later. */
async function install(): Promise<void> {
  const event = offer.value;
  if (!event) return;
  offer.value = undefined;
  await event.prompt();
  await event.userChoice;
}

export function useInstall() {
  return {
    /** The browser offers to install the app now. */
    offer: readonly(offer),
    /** The app was installed while this page was open. */
    installed: readonly(installed),
    install,
  };
}
