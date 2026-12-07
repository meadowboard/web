// Public entry point of @meadowboard/sync-core. It must stay free of any UI framework.
export {
  HttpError,
  HttpTransport,
  type HttpTransportOptions,
  type Problem,
} from './client/http.ts';
export {
  MAX_IN_FLIGHT,
  SYNC_SUBPROTOCOL,
  SyncStream,
  type Presence,
  type SocketLike,
  type StreamStatus,
  type SyncStreamOptions,
} from './client/stream.ts';
export { SyncClient, type SyncClientOptions, type SyncStatus } from './client/client.ts';
export { CursorTooOldError, type EventPage, type SyncTransport } from './client/transport.ts';
export {
  compareFieldValues,
  compareItemsBy,
  FILTER_MAX_CONDITIONS,
  FILTER_MAX_DEPTH,
  FILTER_MAX_VALUES,
  FilterError,
  hasFieldValue,
  isFilterOrder,
  matchesFilter,
  parseFilter,
  type FilterableItem,
  type FilterCondition,
  type FilterContext,
  type FilterMoment,
  type FilterNode,
  type FilterOrder,
  type BuiltInOrderField,
} from './filter/filter.ts';
export { itemEffects } from './effects/items.ts';
export { cycleEffects } from './effects/cycles.ts';
export { labelEffects } from './effects/labels.ts';
export { statusEffects } from './effects/statuses.ts';
export { projectEffects } from './effects/projects.ts';
export { settingsEffects } from './effects/settings.ts';
export { releaseEffects } from './effects/releases.ts';
export { teamEffects } from './effects/teams.ts';
export { viewEffects } from './effects/views.ts';
export { inboxEffects } from './effects/inbox.ts';
export {
  snapshotRecords,
  SyncEngine,
  type EffectContext,
  type MutationOutcome,
  type OptimisticEffect,
  type SyncChange,
  type AppliedEvent,
  type SyncEngineOptions,
} from './engine.ts';
export { createUuidV7, timestampOf, uuidv7, type UuidV7Options } from './id/uuidv7.ts';
export type * from './protocol.ts';
export { isDeferred, RATE_LIMITED } from './protocol.ts';
export { IndexedDbStorage, type IndexedDbStorageOptions } from './storage/indexeddb.ts';
export { MemoryStorage } from './storage/memory.ts';
export type { StorageBatch, StoredRecord, StoredState, SyncStorage } from './storage/storage.ts';
export {
  applyChanges,
  applyEvent,
  deleteRecord,
  FAVORITES,
  PREFERENCES,
  getRecord,
  itemLinkId,
  listRecords,
  purge,
  putRecord,
  SNAPSHOT_TABLES,
  type RecordKey,
  type Tables,
} from './tables.ts';
