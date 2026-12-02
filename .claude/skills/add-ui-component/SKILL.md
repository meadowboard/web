---
name: add-ui-component
description: Use when adding or changing a component in packages/ui of meadowboard/web: builds it on the WAI-ARIA APG pattern with its a11y contract and tests.
---

# Add an accessible UI component

We build every component ourselves. No UI or ARIA libraries (AGENTS.md rule 12).

## 1. Pick the pattern

- Check whether native HTML already does the job (`button`, `dialog`, `details`, `select`, `input type=…`). If it does, use it and style it.
- Otherwise find the matching pattern in the W3C WAI-ARIA Authoring Practices Guide (combobox, listbox, menu button, tabs, tree, grid, dialog…). Follow its roles, states, keyboard map and focus rules exactly. Don't invent a variant.

## 2. Write the contract first

`packages/ui/src/<Component>/a11y.md` holds:
- The APG pattern and link.
- Roles, states and properties, and when each changes.
- The keyboard map (every key, including Home/End, typeahead and Escape).
- Focus behaviour: where focus goes on open, close and delete; roving tabindex or `aria-activedescendant`.
- Announcements: what a screen reader user hears, and which live region is used.
- Pointer: target size ≥ 24px (44px preferred), and a keyboard plus single-pointer alternative for any drag.

## 3. Tests before the implementation

- Playwright keyboard-only test that walks the whole keyboard map from the contract.
- axe-core check for every state (closed, open, disabled, invalid, empty).
- Vitest unit tests for logic.
- Run them and watch them fail (`test-first` skill).

## 4. Implement

- Vue 3 `script setup` with TypeScript. Props and emits typed; `v-model` where the pattern has a value.
- Styles use design tokens only, and **CSS logical properties** only (`padding-inline`, `inset-inline-start`).
- Must work in RTL, at 200% zoom and 320px width (reflow), with `prefers-reduced-motion` and forced-colors / high-contrast theme.
- Contrast ≥ 4.5:1 for text, ≥ 3:1 for UI boundaries and focus indicators, ≥ 7:1 in the high-contrast theme.
- Every visible string comes from props or the i18n layer. Nothing hard-coded (`add-translated-string` skill).

## 5. Done

- Run `browser-check` and attach the screenshots.
- Run `verify-before-done`.
- PR description includes "Manual a11y check needed" with what to try in NVDA, JAWS, VoiceOver and TalkBack.
