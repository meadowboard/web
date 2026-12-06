/** What happened to an entry's subject. Each draws its own shape next to the word. */
export type DiffOp =
  | 'add'
  | 'change'
  | 'remove'
  | 'archive'
  | 'restore'
  | 'member_add'
  | 'member_remove';

export interface DiffChange {
  /** The property's name, for example "Name". */
  label: string;
  /** The old value; left out when the property had none. */
  before?: string;
  /** The new value; left out when the property no longer has one. */
  after?: string;
}

export interface DiffNote {
  text: string;
  /** `danger` for something the reader must notice, such as "Can't be undone". */
  tone?: 'neutral' | 'danger';
}

export interface DiffEntry {
  id: string;
  op: DiffOp;
  /** The visible operation word, translated: "Added", "Changed", "Removed"… */
  opLabel: string;
  /** The subject as text; the `subject` slot can draw it instead. */
  title: string;
  changes?: DiffChange[];
  notes?: DiffNote[];
  /** Why this entry would fail, shown in danger text. */
  problem?: string;
}

export interface DiffGroup {
  id: string;
  /** The kind, for example "Statuses". */
  label: string;
  /** The heading's accessible name with the count in words: "Statuses, 3 changes". */
  accessibleLabel?: string;
  entries: DiffEntry[];
}

export interface DiffSection {
  id: string;
  /** The scope, for example "Workspace" or "Project Support desk". */
  label: string;
  groups: DiffGroup[];
}

/** The words the list needs, translated by the caller. */
export interface DiffListLabels {
  /** Hidden before an old value, for readers that don't announce deletions: "was". */
  was: string;
  /** Hidden before a new value: "now". */
  now: string;
  /** The summary that reveals a long entry's changes: "Show 5 details". */
  showDetails: (count: number) => string;
}

/** Entries with more property changes than this collapse them into a disclosure. */
export const DIFF_DETAILS_THRESHOLD = 3;
