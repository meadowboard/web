# @meadowboard/ui

The Meadowboard design system: Vue 3 components written from scratch on the [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/) patterns. No third-party UI or ARIA libraries.

Every component has an `a11y.md` contract (roles and states, keyboard map, focus behaviour, announcements), Vitest unit tests, and Playwright keyboard and axe-core tests. See `.claude/skills/add-ui-component/SKILL.md` for the checklist.

## Design tokens

`@meadowboard/ui/tokens.css` defines colours, type, spacing, radii and target sizes as `--mb-*` custom properties, with light, dark and high-contrast themes. It is generated from the platform-neutral token files in [`tokens/`](tokens/README.md) (W3C Design Tokens format), which native clients read too; change those files and run `pnpm -C packages/ui tokens`. `@meadowboard/ui/base.css` applies them to the page and adds the focus ring. Import both once in the app:

```ts
import '@meadowboard/ui/tokens.css';
import '@meadowboard/ui/base.css';
```

Themes follow `prefers-color-scheme` and `prefers-contrast: more`. Setting `data-theme` on `<html>` (`light`, `dark`, `high-contrast-light`, `high-contrast-dark`) overrides them. Components use tokens only, never raw colours. A unit test checks every theme against the WCAG contrast ratios: 4.5:1 for text (7:1 in high contrast) and 3:1 for borders and focus rings.
