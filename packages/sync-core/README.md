# @meadowboard/sync-core

The framework-free sync engine behind the Meadowboard clients: the local store, the mutation queue and the client side of the sync protocol. It is tested against the conformance suite of the pinned specs release.

It must not depend on Vue or any other UI framework, so other clients can reuse it.

## Sync engine

`SyncEngine` implements the client side of the sync protocol, independent of transport and UI:

- **Confirmed state**: built only from server snapshots (`applySnapshot`) and events (`applyEvents`). Events are applied in `seq` order; anything at or below the cursor is skipped, so replays after a reconnect are harmless. `*.created` stores the snapshot, `*.updated` applies field-level changes, and `*.deleted` and `access.revoked` purge the subject and everything under it.
- **Pending queue**: `mutate(name, args)` queues a mutation with a UUIDv7 `client_mutation_id` and persists it.
- **View**: the confirmed state with every pending mutation's optimistic effect replayed on top. An event carrying our own `client_mutation_id` confirms the mutation; `settle()` with `rejected` or `conflict` drops it, which rolls the view back, and reports it so the UI can show the localised `reason_key`.

Optimistic effects are registered per mutation name and must match the mutation specs. Storage is pluggable (`SyncStorage`). `IndexedDbStorage` keeps data on the device and applies every batch in one transaction; use one database name per account and workspace. `MemoryStorage` is for tests and as a fallback. Both pass the shared contract tests in `src/storage/contract.ts`.
