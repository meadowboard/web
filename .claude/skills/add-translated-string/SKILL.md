---
name: add-translated-string
description: Use whenever meadowboard/web code shows text, numbers, dates or lists to the user: adds ICU MessageFormat keys and Intl formatting.
---

# Add user-visible text

## Strings

1. Add the key to `locales/en/<namespace>.json` only. Translators add `cs` and `de` in Weblate. Never write other locales or machine-translate.
2. Key names describe meaning, not wording: `item.status.changed.toast`, not `statusWasChanged`.
3. Use ICU MessageFormat for anything variable:
   - Plurals: `{count, plural, one {# item} other {# items}}`. Never build plurals with `if` in code.
   - Selection: `{actorKind, select, agent {…} app {…} other {…}}`.
   - Placeholders for names and values. Never concatenate translated fragments.
4. Add a translator comment when the context is not obvious (where it appears, what the placeholders are, length limits).

## Formatting

- Numbers, percentages, currencies: `Intl.NumberFormat` with the user's locale.
- Dates and times: `Intl.DateTimeFormat`, relative times with `Intl.RelativeTimeFormat`, in the user's time zone. Store and transmit UTC.
- Lists: `Intl.ListFormat`. Sorting: `Intl.Collator`.
- Never hard-code date patterns, decimal separators or list separators.

## Layout

- CSS logical properties only. Leave room for strings ~40% longer than English (German).
- Icons that imply direction (arrows, chevrons) flip in RTL.

## Check

- The pseudo-locale run must show every new string accented and expanded, with nothing truncated or left in plain English.
