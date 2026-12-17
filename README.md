<p align="center">
  <a href="https://meadowboard.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/meadowboard/.github/main/profile/meadowboard-logo-dark.svg">
      <img src="https://raw.githubusercontent.com/meadowboard/.github/main/profile/meadowboard-logo-light.svg" alt="Meadowboard" width="300">
    </picture>
  </a>
</p>

<p align="center">
  <strong>The Meadowboard web client.</strong> Local-first, keeps working offline, and built<br>
  on its own accessible Vue components.
</p>

<p align="center">
  <a href="#readme"><img src="https://img.shields.io/badge/status-pre--release-c2410c" alt="Status: pre-release"></a>
  <a href="https://github.com/meadowboard/web/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/meadowboard/web/ci.yml?branch=main&label=CI" alt="CI"></a>
  <a href="https://github.com/meadowboard/web/releases"><img src="https://img.shields.io/github/v/release/meadowboard/web?include_prereleases&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
  <a href="https://hosted.weblate.org/engage/meadowboard/"><img src="https://hosted.weblate.org/widget/meadowboard/web/svg-badge.svg" alt="Translation status"></a>
</p>

<p align="center">
  <a href="https://meadowboard.com">Website</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#translations">Translate</a> ·
  <a href="SECURITY.md">Security</a>
</p>

> [!WARNING]
> **Meadowboard isn't stable yet.** There is no supported release, and the API, the data model and everything built on them can still change in breaking ways from one commit to the next. Please don't trust it with work you can't afford to lose. Trying it out and telling us what breaks is very welcome.

## What's in here

Meadowboard is an open-source project tracker built for teams where coding agents do much of the work. Agents and apps go through one public API and an MCP server, and people supervise here, in the web client. It keeps a local copy of the workspace in the browser, so it's fast and keeps working offline. It aims for WCAG 2.2 AA and is translated from day one.

| Path                                         | What it is                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`apps/meadowboard`](apps/meadowboard)       | The web client itself, a Vue 3 PWA (`@meadowboard/app`)                                |
| [`packages/ui`](packages/ui)                 | Accessible components on the WAI-ARIA patterns, with no UI library (`@meadowboard/ui`) |
| [`packages/sync-core`](packages/sync-core)   | Framework-free sync engine, local store and mutation queue (`@meadowboard/sync-core`)  |
| [`packages/app-bridge`](packages/app-bridge) | Framework-free bridge for app iframes (`@meadowboard/app-bridge`)                      |

## Quick start

Click through the client with sample data, without a server: three projects, a team of people and agents, cycles, labels and blocked items.

```sh
pnpm install
pnpm demo
```

This opens the client at http://localhost:4173. The sample data is loaded into the browser's local database the first time, and your changes stay on your device. To start over, clear the site data for `localhost:4173`. Demo data is only included in demo builds.

To run the client against a real server, use [meadowboard/server](https://github.com/meadowboard/server): it embeds a pinned release of this client.

## Development

You need Node.js 22.18 or newer and pnpm. The workspace uses [Vite+](https://viteplus.dev) (`vp`); with the global `vp` CLI installed, drop the `pnpm exec` prefix.

```sh
pnpm install
pnpm dev                     # start the web client
pnpm exec vp check           # format check and lint
pnpm exec vp run typecheck
pnpm exec vp run test
pnpm exec vp run build
```

- **Browser tests.** Accessibility (axe-core), keyboard and pseudo-locale tests run in Playwright with Chromium: `cd apps/meadowboard && pnpm exec playwright install chromium && pnpm exec playwright test`. To use an existing Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its path.
- **Releases.** The manual `Release` workflow publishes the built client as a GitHub release, with the version worked out from the Conventional Commits since the last one, and the server embeds a pinned release. See [docs/releases.md](docs/releases.md).

## Contributing

You don't need anyone's permission to start. Some good ways in:

- **Report something.** A bug, a screen that's hard to use with a keyboard or a screen reader, a step missing from this README: [open an issue](https://github.com/meadowboard/web/issues/new). Security problems go through [SECURITY.md](SECURITY.md) instead, never a public issue.
- **Fix something.** Small pull requests get reviewed fastest. For anything bigger, open an issue first so we can agree on the approach. Changes to a contract (API, events, mutations, app manifest, sync) start in the [specs](https://github.com/meadowboard/server/tree/main/specs).
- **Translate.** See below.

Before your first pull request, read [CONTRIBUTING.md](CONTRIBUTING.md). Two things matter from the start: every commit is signed off under the [DCO](https://developercertificate.org/) (`git commit -s`) and [signed](CONTRIBUTING.md#signed-commits) with a GPG or SSH key so GitHub shows it as Verified, and [AGENTS.md](AGENTS.md) holds the architecture, accessibility and localisation rules, which apply to people and coding agents alike. Everyone taking part follows the [code of conduct](https://github.com/meadowboard/.github/blob/main/CODE_OF_CONDUCT.md).

## Translations

[![Translation status](https://hosted.weblate.org/widget/meadowboard/web/svg-badge.svg)](https://hosted.weblate.org/projects/meadowboard/web/)

Meadowboard is translated on [Hosted Weblate](https://hosted.weblate.org/engage/meadowboard/). English (`locales/en/`) is the source language. Czech and German are translated in Weblate only, and Weblate sends the changes back as pull requests. To help, sign up on Weblate and pick a language. Please don't edit the translated catalogues here by hand: Weblate would overwrite the change.

## License

[Apache License 2.0](LICENSE). Every feature is open source; nothing is held back for a paid edition.

---

<sub>Meadowboard lives in several repositories: <a href="https://github.com/meadowboard/server">server</a> · <b>web</b> · <a href="https://github.com/meadowboard/sdk-go">sdk-go</a> · <a href="https://github.com/meadowboard/sdk-js">sdk-js</a> · <a href="https://github.com/meadowboard/app-github">app-github</a> · <a href="https://github.com/meadowboard/app-forgejo">app-forgejo</a> · <a href="https://github.com/meadowboard/app-triage">app-triage</a></sub>
