import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { I18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import type { Item } from '../workspace/index.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long an item has been in its status, in the largest whole unit: days, hours or minutes. */
export function statusAge(
  item: Pick<Item, 'status_changed_at' | 'created_at'>,
  now: number,
): { value: number; unit: 'day' | 'hour' | 'minute' } | undefined {
  // Items synced before the server recorded the time count from their creation.
  const since = Date.parse(item.status_changed_at ?? item.created_at ?? '');
  if (Number.isNaN(since)) return undefined;
  const elapsed = Math.max(0, now - since);
  if (elapsed >= DAY) return { value: Math.floor(elapsed / DAY), unit: 'day' };
  if (elapsed >= HOUR) return { value: Math.floor(elapsed / HOUR), unit: 'hour' };
  return { value: Math.max(1, Math.floor(elapsed / MINUTE)), unit: 'minute' };
}

/**
 * The age as the locale writes it, short ("3d", "3 d") for the card and long ("3 days") for
 * screen readers, from CLDR unit patterns.
 */
export function formatStatusAge(
  i18n: I18n,
  age: NonNullable<ReturnType<typeof statusAge>>,
  display: 'narrow' | 'long',
): string {
  return new Intl.NumberFormat(formattingLocale(i18n.locale.value), {
    style: 'unit',
    unit: age.unit,
    unitDisplay: display,
  }).format(age.value);
}

/** The current time, updated every minute while the component is mounted. */
export function useMinuteClock() {
  const now = ref(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => {
    timer = setInterval(() => (now.value = Date.now()), MINUTE);
  });
  onBeforeUnmount(() => clearInterval(timer));
  return now;
}
