# meadowboard/web

The Meadowboard web client (Vue 3, local-first PWA) and its sync-core, ui and app-bridge packages.

Meadowboard is an open-source, agent-native project tracker: agents and apps work through one public API and MCP, and people supervise in a fast, accessible, local-first web client.

> **Pre-alpha.** Nothing here is usable yet. Not for production.

## Layout

| Path                  | Contents                                                          |
| --------------------- | ----------------------------------------------------------------- |
| `apps/meadowboard`    | The Vue 3 web client (`@meadowboard/app`)                         |
| `packages/ui`         | Accessible Vue components (`@meadowboard/ui`)                     |
| `packages/sync-core`  | Framework-free sync engine (`@meadowboard/sync-core`)             |
| `packages/app-bridge` | Framework-free bridge for app iframes (`@meadowboard/app-bridge`) |

## Try it locally

To click through the client with sample data (three projects, a team of people and agents, cycles, labels, assignees and blocked items):

```sh
pnpm install
pnpm demo
```

This builds the client in demo mode and opens it at http://localhost:4173. The client does not talk to a server yet, so there is nothing to sign in to: the sample data is loaded into the browser's local database the first time, and your changes stay on your device. To start over, clear the site data for `localhost:4173` in the browser. Demo data is only included in demo builds.

## Development

The workspace uses [Vite+](https://viteplus.dev) (`vp`) and pnpm. You need Node.js 22.18 or newer.

```sh
pnpm install
pnpm dev                 # start the web client
pnpm exec vp check       # format check and lint
pnpm exec vp run typecheck
pnpm exec vp run test
pnpm exec vp run build
```

Browser tests (axe-core, keyboard and pseudo-locale) use Playwright with Chromium:

```sh
cd apps/meadowboard
pnpm exec playwright install chromium   # once
pnpm exec playwright test
```

To use an existing Chromium instead of a downloaded one, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its path.

With the global `vp` CLI installed, drop the `pnpm exec` prefix.

## Releases

The built client is published as a GitHub release on each `vX.Y.Z` tag, and the Meadowboard server embeds a pinned release. See [docs/releases.md](docs/releases.md).

## Translations

[![Translation status](https://hosted.weblate.org/widget/meadowboard/web/svg-badge.svg)](https://hosted.weblate.org/projects/meadowboard/web/)

Translations are managed on [Hosted Weblate](https://hosted.weblate.org/engage/meadowboard/). English (`locales/en/`) is the source language. Czech and German are translated in Weblate only, and Weblate sends the changes back as pull requests. To help translate, sign up on Weblate and pick a language. Please don't edit the translated catalogues here by hand.

## License

Licensed under the Apache License 2.0.
