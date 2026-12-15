import { readonly, ref, type Ref } from 'vue';

const memoryOnly = ref(false);

/**
 * Records whether the local database could not be opened (some private browsing modes), so the
 * workspace lives in memory only and is gone after a reload.
 */
export function setMemoryOnly(value: boolean): void {
  memoryOnly.value = value;
}

/** Whether this device keeps nothing between reloads. */
export function useMemoryOnly(): Readonly<Ref<boolean>> {
  return readonly(memoryOnly);
}
