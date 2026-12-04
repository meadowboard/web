# @meadowboard/sync-core

The framework-free sync engine behind the Meadowboard clients: the local store, the mutation queue and the client side of the sync protocol. It is tested against the conformance suite of the pinned specs release.

It must not depend on Vue or any other UI framework, so other clients can reuse it.

## Sync engine

`SyncEngine` implements the client side of the sync protocol (`specs/mutations-and-sync.md`, "Client sync"), independent of transport and UI:

- **Confirmed state**: built only from server snapshots (`applySnapshot`, which takes the spec's `Snapshot`) and events (`applyEvents`). Events are applied in `seq` order; anything at or below the cursor is skipped, so replays are harmless. Every event type in `specs/events.md` that changes client data is handled (creates, field and set changes, deletes, archiving, links, `access.revoked`); unknown types are skipped. Item events also carry the item's new `version`.
- **Queue**: `mutate(name, args)` builds a mutation with a UUIDv7 `client_mutation_id`; `enqueue(mutation)` queues one that is already built. Both persist it.
- **View**: the confirmed state with every queued mutation's optimistic effect replayed on top, in order. Effects never change `version`, so `getConfirmed()` gives the version to send as `base.item_version`.
- **Confirm and roll back**: a mutation leaves the queue when its own event is applied, or when its `applied` result's `seq` has been reached (a no-op emits no event). `rejected`, `conflict` and `proposed` results take it out at once, which rolls the view back, and are reported as `outcome` changes so the UI can show the localised `reason_key`.
- **Purge**: `access.revoked` deletes the subject and everything under it, and discards queued mutations whose args refer to anything deleted. They are reported as `discarded` outcomes.
- **Resend**: `unanswered` lists the queued mutations without a result, to send again after reconnecting.

Storage is pluggable (`SyncStorage`). `IndexedDbStorage` keeps data on the device and applies every batch in one transaction; use one database name per account and workspace. `MemoryStorage` is for tests and as a fallback. Both pass the shared contract tests in `src/storage/contract.ts`.

## Conformance

`src/filter/` parses and evaluates item filters (`specs/filters.md`) on local data, so saved views work offline; `src/filter/conformance.test.ts` runs the filter conformance vectors (copied into `conformance/filters/`, with their revision in its `SPECS_REF`).

`src/conformance/conformance.test.ts` runs the sync conformance vectors from the specs (copied into `conformance/`, see its README) against the engine and the effects.

## Sync client

`SyncClient` keeps an engine in step with the server through a `SyncTransport` (snapshot, events after a cursor, submit a mutation):

- Bootstraps from a snapshot when there is no cursor, and again when the server reports the cursor is too old (`CursorTooOldError`, HTTP 410). Pending mutations survive a re-bootstrap.
- Sends pending mutations in order, then pulls events page by page until caught up.
- On a network failure it switches to `offline` and retries with exponential backoff and jitter. Mutations are idempotent by `client_mutation_id`, so resending after a lost answer is safe.
- Polls while idle (`pollMs`) and coalesces sync requests made while a cycle runs.
- `status` and `onStatus()` report `idle`, `syncing` or `offline` for the UI.

`HttpTransport` implements the transport over the HTTP endpoints of `specs/openapi/v1.yaml`. A mutation the server refuses with a 4xx problem (other than 401, 408, 425 and 429) or with 501 comes back as `rejected` with the problem's `reason_key`, so it leaves the queue. Network failures, 429 and other 5xx responses are transient: they reject, the queue stays as it is, and `SyncClient` retries with backoff, waiting at least as long as `Retry-After`.

A `rejected` result with `problem.rate_limited` is a deferral, not an answer (`specs/mutations/README.md`, "Transient answers"). The engine keeps the mutation queued with its optimistic effect and reports no outcome. `SyncClient` and `SyncStream` stop sending until `retry_after_seconds` has passed, then resend everything still unanswered in queue order.

## Sync stream

`SyncStream` is the WebSocket client for `/v1/sync/stream` (subprotocol `meadowboard.sync.v1`). It is the live alternative to polling with `SyncClient`:

- Connects with the engine's cursor and the project scopes, after loading a snapshot if there is no cursor yet. Changing scopes (`setScopes()`) loads a new snapshot.
- Applies `event` messages in order, settles mutations from `result` messages, and passes `presence` on to `onPresence`.
- Sends queued mutations in order with at most 100 unanswered, and resends unanswered ones after a reconnect.
- Handles close codes as the spec says: `4000` re-bootstraps, `4001` reports `unauthorized`, `4003` reports `forbidden`, `4008` waits at least 60 s, `4009` reports `failed`, anything else reconnects with backoff from 1 s doubling to 60 s with jitter.
- Closes and reconnects when nothing arrives for twice the heartbeat interval.
- The socket, timers, clock and randomness are injectable for tests.

## Optimistic effects

`itemEffects` holds the effects of `createItem`, `deleteItem`, `setStatus`, `assign`, `updateItemFields`, `addLabel`, `removeLabel`, `setConfidential`, `moveItem`, `linkItems`, `unlinkItems`, `addComment`, `editComment` and `deleteComment`, each as its mutation spec describes under "Optimistic client effect". Pass them to the engine as `effects`, with the signed-in `actorId`.
