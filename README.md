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

With the global `vp` CLI installed, drop the `pnpm exec` prefix.

## License

Licensed under the Apache License 2.0.
