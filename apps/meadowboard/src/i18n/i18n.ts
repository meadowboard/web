import { IntlMessageFormat, type PrimitiveType } from 'intl-messageformat';
import { inject, readonly, ref, type App, type InjectionKey, type Ref } from 'vue';
import type { Messages } from './catalog.ts';
import { formattingLocale, type AppLocale } from './locales.ts';
import { dependOn } from '../depend-on';
import { withHourCycle } from './region.ts';

export type MessageValues = Record<string, PrimitiveType>;

export interface I18n {
  readonly locale: Readonly<Ref<AppLocale>>;
  /** Formats the ICU message with the given key. */
  t(key: string, values?: MessageValues): string;
  /** Whether the catalogue has a message with this key. */
  has(key: string): boolean;
  /** Formats a number with `Intl.NumberFormat`. */
  n(value: number | bigint, options?: Intl.NumberFormatOptions): string;
  /** Formats a date with `Intl.DateTimeFormat`, on the person's chosen clock if they chose one. */
  d(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
  /** Joins items with `Intl.ListFormat`. */
  list(items: Iterable<string>, options?: Intl.ListFormatOptions): string;
  /** Switches to another locale and its messages. */
  setLocale(locale: AppLocale, messages: Messages): void;
  install(app: App): void;
}

export const I18N_KEY: InjectionKey<I18n> = Symbol('i18n');

export function createI18n(options: { locale: AppLocale; messages: Messages }): I18n {
  const locale = ref<AppLocale>(options.locale);
  let messages = options.messages;
  let formatters = new Map<string, IntlMessageFormat>();

  function formatter(key: string): IntlMessageFormat | undefined {
    let cached = formatters.get(key);
    const message = messages[key];
    if (!cached && message !== undefined) {
      cached = new IntlMessageFormat(message, formattingLocale(locale.value));
      formatters.set(key, cached);
    }
    return cached;
  }

  const i18n: I18n = {
    locale: readonly(locale),
    t(key, values) {
      // Reading the ref makes templates re-render when the locale changes.
      dependOn(locale.value);
      const message = formatter(key);
      if (!message) {
        if (import.meta.env.DEV) console.warn(`Missing message: ${key}`);
        return key;
      }
      return String(message.format(values));
    },
    has(key) {
      dependOn(locale.value);
      return messages[key] !== undefined;
    },
    n(value, numberOptions) {
      return new Intl.NumberFormat(formattingLocale(locale.value), numberOptions).format(value);
    },
    d(value, dateOptions) {
      return new Intl.DateTimeFormat(
        formattingLocale(locale.value),
        withHourCycle(dateOptions),
      ).format(value);
    },
    list(items, listOptions) {
      return new Intl.ListFormat(formattingLocale(locale.value), listOptions).format(items);
    },
    setLocale(next, nextMessages) {
      messages = nextMessages;
      formatters = new Map();
      locale.value = next;
    },
    install(app) {
      app.provide(I18N_KEY, i18n);
    },
  };
  return i18n;
}

export function useI18n(): I18n {
  const i18n = inject(I18N_KEY);
  if (!i18n) throw new Error('useI18n() needs the i18n plugin installed on the app');
  return i18n;
}
