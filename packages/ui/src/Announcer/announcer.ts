import { readonly, ref } from 'vue';

export type Politeness = 'polite' | 'assertive';

/** Delay between clearing a region and writing the new message, so repeats are read again. */
export const ANNOUNCE_DELAY_MS = 100;

const messages = {
  polite: ref(''),
  assertive: ref(''),
};
const timers: Partial<Record<Politeness, ReturnType<typeof setTimeout>>> = {};

/** Reads a translated message to screen-reader users through the shared live regions. */
export function announce(message: string, options: { politeness?: Politeness } = {}): void {
  const politeness = options.politeness ?? 'polite';
  const region = messages[politeness];
  clearTimeout(timers[politeness]);
  region.value = '';
  timers[politeness] = setTimeout(() => {
    region.value = message;
  }, ANNOUNCE_DELAY_MS);
}

/** The current text of both regions, for `<MbLiveRegion>`. */
export const liveMessages = {
  polite: readonly(messages.polite),
  assertive: readonly(messages.assertive),
};
