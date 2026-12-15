import { ref } from 'vue';

const KEY = 'meadowboard.provenanceLens';

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

/**
 * The provenance lens: while it is on, every property on the item page shows who set it. It is
 * remembered on this device only.
 */
export const provenanceLens = ref(stored());

export function toggleProvenanceLens(): boolean {
  provenanceLens.value = !provenanceLens.value;
  try {
    if (provenanceLens.value) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage the lens still works until the page is reloaded.
  }
  return provenanceLens.value;
}
