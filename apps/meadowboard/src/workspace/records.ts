import type { LocalRecord } from '@meadowboard/sync-core';

/** A project as the client sees it (see the Project schema in the API spec). */
export interface Project extends LocalRecord {
  key: string;
  name: string;
  visibility?: 'workspace' | 'private' | 'public';
  archived_at?: string | null;
}
