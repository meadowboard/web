import { readonly, ref, type Ref } from 'vue';

/** The clock times of day show on, when the person chose one; otherwise the locale decides. */
const hourCycle = ref<'h12' | 'h23'>();
/** The first day of the week (1 Monday … 7 Sunday), when the person chose one. */
const firstDay = ref<number>();

/**
 * Sets the person's regional choices (`specs/preferences.md` `time_format` and `week_start`).
 * Undefined leaves each to the conventions of the language.
 */
export function setRegion(choices: { hourCycle?: 'h12' | 'h23'; firstDay?: number }): void {
  hourCycle.value = choices.hourCycle;
  firstDay.value = choices.firstDay;
}

export function chosenHourCycle(): Readonly<Ref<'h12' | 'h23' | undefined>> {
  return readonly(hourCycle);
}

export function chosenFirstDay(): Readonly<Ref<number | undefined>> {
  return readonly(firstDay);
}

/** Date options with the chosen clock added, when they show a time of day. */
export function withHourCycle(
  options: Intl.DateTimeFormatOptions = {},
): Intl.DateTimeFormatOptions {
  const cycle = hourCycle.value;
  const showsTime = options.timeStyle !== undefined || options.hour !== undefined;
  if (!cycle || !showsTime || options.hour12 !== undefined || options.hourCycle !== undefined)
    return options;
  return { ...options, hourCycle: cycle };
}

/** The locale's first day of the week (1 Monday … 7 Sunday), Monday when the browser can't say. */
export function localeFirstDay(locale: string): number {
  try {
    const info = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    return info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay ?? 1;
  } catch {
    return 1;
  }
}

/** The first day of the week to show: the person's choice, or else the locale's. */
export function firstDayOfWeek(locale: string): number {
  return firstDay.value ?? localeFirstDay(locale);
}
