# Message catalogues

User-visible text for the web client, as [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/) strings in flat JSON files: `locales/<locale>/<namespace>.json`.

- **`en` is the source.** New keys go into `en` only.
- **`cs` and `de` are translated in [Weblate](https://hosted.weblate.org/projects/meadowboard/web/).** Don't edit them by hand and never machine-translate into them. Keys missing from a translation fall back to English.
- **Key names describe meaning**, such as `item.status.changed.toast`, not wording.
- **Use ICU syntax for anything variable**: `{count, plural, one {# item} other {# items}}`, `{kind, select, agent {…} other {…}}`, and placeholders like `{name}`. Never build sentences from fragments in code.

Numbers, dates and lists are formatted with `Intl` in the code (`n`, `d` and `list` from `useI18n()`), not in the catalogues.

## Pseudo-locale

`en-XA` is generated from `en` at runtime: every message is accented, about 40% longer and wrapped in `⟦…⟧`. Open the client with `?locale=en-XA` to spot text that is hard-coded, truncated or built from fragments. CI renders the app in `en-XA` and fails on any text outside the brackets. Text that must never be translated, such as the product name, is marked with `translate="no"`.
