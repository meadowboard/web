---
name: browser-check
description: Use to see a meadowboard/web change working in a real browser: runs the app, keyboard and axe checks, and takes screenshots for the PR.
---

# Browser check

Chromium and Playwright are preinstalled in cloud containers. Do not run `playwright install`.

## Steps

1. Start the server stack if the change needs live data (server repo `dev-environment` skill), or use the mock API fixtures.
2. Start the client: `pnpm --filter @meadowboard/app dev` and wait for the URL.
3. Run the relevant Playwright specs with `--trace off`. Use `--trace on` only to debug a failure.
4. Run the axe-core spec for every screen the change touches.
5. Screenshots of each touched screen and state, at `deviceScaleFactor: 2`:
   - 390px and 1280px wide
   - light, dark and high-contrast themes
   - `en` and the pseudo-locale, plus `ar` pseudo-RTL if layout changed
   - keyboard focus visible on the element under change
6. Look at every screenshot yourself before attaching it: overlapping text, truncation, missing focus ring, contrast problems.
7. Check the browser console for errors and warnings; fix or explain each.
8. Attach the screenshots to the PR and say what each shows.

Automated checks do not replace a screen reader test. List what still needs a manual check.
