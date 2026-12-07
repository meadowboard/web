# Design tokens

These files are the source of every Meadowboard design token: colours for each theme, label swatches, shadows, type, spacing, radii, component sizes, focus ring and motion. They use the [W3C Design Tokens format](https://www.designtokens.org/tr/2025.10/) (2025.10), so any platform can read them: the web client, and native clients on iOS and Android.

- `meadowboard.resolver.json` is the entry point ([Resolver Module](https://www.designtokens.org/tr/2025.10/)). It resolves the `base` set, then one context of each modifier:
  - `theme`: `light`, `dark`, `high-contrast-light` or `high-contrast-dark`;
  - `density`: `compact` or `comfortable`;
  - `motion`: `full`, `reduced` or `off`.
- A client picks contexts from the system settings (appearance, increased contrast, touch or pointer, reduced motion) unless the person chose otherwise in their preferences, which sync between clients (`specs/preferences.md` in `meadowboard/server`).
- Token names map to CSS custom properties by joining the path with `-` and prefixing `--mb-`: `color.text-muted` is `--mb-color-text-muted`, and a group's `$root` token takes the group's name (`line-height.$root` is `--mb-line-height`). Native code generators should keep the same names, so a token means the same thing everywhere.
- `card-padding` is a group of two dimensions (`block`, `inline`). The `com.meadowboard.css` extension tells the CSS build to write it as one shorthand; other platforms can ignore it.

## Changing a token

1. Edit the `.tokens.json` files. Keep every theme defining the same colour tokens, and check contrast: `src/tokens/tokens.test.ts` enforces 4.5:1 for text (7:1 in high contrast) and 3:1 for marks.
2. Run `pnpm -C packages/ui tokens`. It regenerates `src/tokens/tokens.css`; never edit that file by hand.
3. Run `pnpm -C packages/ui test`. It fails if `tokens.css` is out of date.
