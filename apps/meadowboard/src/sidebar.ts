import { ref } from 'vue';

const KEY = 'meadowboard.sidebar';

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === 'hidden';
  } catch {
    return false;
  }
}

/**
 * Whether the sidebar is hidden on wide screens, leaving a slim bar across the top. It is
 * remembered on this device only, since how much room there is depends on the screen.
 */
export const sidebarHidden = ref(stored());

/** Hides a shown sidebar or shows a hidden one; returns whether it is hidden now. */
export function toggleSidebar(): boolean {
  sidebarHidden.value = !sidebarHidden.value;
  try {
    if (sidebarHidden.value) localStorage.setItem(KEY, 'hidden');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage the choice still holds until the page is reloaded.
  }
  return sidebarHidden.value;
}
