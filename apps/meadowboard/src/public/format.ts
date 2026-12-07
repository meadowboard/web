import type { I18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { daysBetween } from './roadmap.ts';

/** "today", "tomorrow", "in 3 weeks", "2 months ago": how far a calendar day is from today. */
export function relativeDay(i18n: I18n, day: string, today: string): string {
  const days = daysBetween(today, day);
  const format = new Intl.RelativeTimeFormat(formattingLocale(i18n.locale.value), {
    numeric: 'auto',
  });
  const size = Math.abs(days);
  if (size < 14) return format.format(days, 'day');
  if (size < 60) return format.format(Math.round(days / 7), 'week');
  if (size < 730) return format.format(Math.round(days / 30.4), 'month');
  return format.format(Math.round(days / 365), 'year');
}

/** "just now", "5 minutes ago", "3 days ago": how long ago a moment was. */
export function relativeTime(i18n: I18n, at: string, now: Date): string {
  const seconds = Math.round((Date.parse(at) - now.getTime()) / 1000);
  const format = new Intl.RelativeTimeFormat(formattingLocale(i18n.locale.value), {
    numeric: 'auto',
  });
  const size = Math.abs(seconds);
  if (size < 45) return format.format(0, 'second');
  if (size < 3_600) return format.format(Math.round(seconds / 60), 'minute');
  if (size < 86_400) return format.format(Math.round(seconds / 3_600), 'hour');
  if (size < 30 * 86_400) return format.format(Math.round(seconds / 86_400), 'day');
  if (size < 365 * 86_400) return format.format(Math.round(seconds / (30.4 * 86_400)), 'month');
  return format.format(Math.round(seconds / (365 * 86_400)), 'year');
}

/** A moment as a full date and time in the viewer's time zone, for tooltips and `<time>`. */
export function fullTime(i18n: I18n, at: string): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return at;
  return new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(time);
}

/** A calendar day without its year when it is in `today`'s year ("Dec 20"), else with it. */
export function shortDay(i18n: I18n, day: string, today: string): string {
  const time = Date.parse(day);
  if (Number.isNaN(time)) return day;
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat(formattingLocale(i18n.locale.value), {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(time);
}

/** A status's own name, or the translation of a default status's key. */
export function statusLabel(
  i18n: I18n,
  status: { name: string | null; name_key: string | null } | undefined,
): string {
  if (status?.name) return status.name;
  return status?.name_key ? i18n.t(status.name_key) : i18n.t('status.unknown');
}
