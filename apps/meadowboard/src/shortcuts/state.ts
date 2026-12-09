import { ref, watch } from 'vue';

/** Whether the keyboard shortcuts dialog is open; `?` and Preferences open it. */
export const shortcutsOpen = ref(false);

const STORAGE_KEY = 'meadowboard.singleKeyShortcuts';

function readSingleKeys(): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * Whether shortcuts made of one character key (C, J, K, F, G sequences, /, ?) are on. They can be
 * turned off for speech input and anyone who presses keys by accident (WCAG 2.1.4). The choice
 * stays on this device. Keys with Ctrl, ⌘ or Alt, the arrows and F6 always work.
 */
export const singleKeyShortcuts = ref(readSingleKeys());
watch(singleKeyShortcuts, (on) => {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Storage can be blocked; the choice still applies until the page closes.
  }
});
