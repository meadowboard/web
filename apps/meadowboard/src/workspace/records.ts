import type { LocalRecord } from '@meadowboard/sync-core';

/** A project as the client sees it (see the Project schema in the API spec). */
export interface Project extends LocalRecord {
  key: string;
  name: string;
  /** One emoji shown next to the name, or null for the default. */
  icon?: string | null;
  visibility?: 'workspace' | 'private' | 'public';
  archived_at?: string | null;
  /** The team the project belongs to, if any. */
  team_id?: string | null;
  /** How the project's items are estimated; absent means `points`. */
  estimate_scale?: EstimateScale;
  /** Where the project stands; separate from archiving. Absent means `active`. */
  state?: ProjectState;
  /** The planned first and last days (YYYY-MM-DD), or null for none. */
  starts_on?: string | null;
  target_on?: string | null;
  /** How the project's work is planned; it picks the project's home and charts. */
  method?: ProjectMethod;
  /** What clients show for the project, such as `cycles`, `releases` or `estimates`. */
  features?: string[];
}

/** A project's method; projects from before methods existed are Scrum with cycles, else Kanban. */
export function projectMethod(project: Pick<Project, 'method' | 'features'>): ProjectMethod {
  return project.method ?? (project.features?.includes('cycles') ? 'scrum' : 'kanban');
}

/** How a project's work is planned (see `projects.method` in the data model). */
export type ProjectMethod = 'relay' | 'kanban' | 'scrum';

/** Where a project stands (see `projects.state` in the data model). */
export type ProjectState = 'planned' | 'active' | 'paused' | 'completed' | 'cancelled';

/** The scales an item estimate can be on (see `estimate_scale` in the data model). */
export type EstimateScale = 'points' | 'fibonacci' | 'tshirt' | 'hours';

/** A team of people within the workspace (see the Team schema in the API spec). */
export interface Team extends LocalRecord {
  /** Short key such as WEB, unique among teams; it never changes. */
  key: string;
  name: string;
  /** One emoji shown next to the name, or null for the default. */
  icon?: string | null;
  description_md?: string;
  color_token?: LabelColor;
  member_actor_ids?: string[];
}

export type StatusCategory = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done' | 'cancelled';

/** A workflow state of one project. */
export interface Status extends LocalRecord {
  project_id: string;
  /** Message key of a default status; null when the status has a custom name. */
  name_key: string | null;
  /** The custom name, or null for a default status. */
  name: string | null;
  category: StatusCategory;
  position: number;
  /**
   * How many items the status should hold at most, or null for no limit. Advisory: a full review
   * status holds back new work from agents, nothing more.
   */
  wip_limit?: number | null;
}

export type LabelColor =
  | 'gray'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink';

/** A label of one project. */
export interface Label extends LocalRecord {
  project_id: string;
  name: string;
  color: LabelColor;
  /** What the label means, in plain text; empty when none is set. */
  description?: string;
  /**
   * The label group it is in: a top-level label of the same project. A label with labels in it
   * is a group, is never put on items, and an item carries at most one label of a group.
   */
  parent_label_id?: string | null;
}

/** A time box of one project. Dates are calendar dates (YYYY-MM-DD), both days included. */
export interface Cycle extends LocalRecord {
  project_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  /** What the cycle sets out to achieve, in plain text; empty when none is set. */
  goal?: string;
}

/**
 * A named delivery of one project, such as a version. Dates are calendar dates (YYYY-MM-DD);
 * `released_at` is set once it ships.
 */
export interface Release extends LocalRecord {
  project_id: string;
  name: string;
  description_md?: string;
  starts_on: string | null;
  target_on: string | null;
  released_at: string | null;
}

/** A saved way of looking at items (see `specs/views.md` in meadowboard/server). */
export interface SavedView extends LocalRecord {
  name: string;
  /** What the view is for, in plain text; empty when none is set. */
  description?: string;
  scope: { kind: 'workspace' | 'team' | 'project'; id: string | null };
  owner_actor_id: string | null;
  shared: boolean;
  layout: 'list' | 'board' | 'table' | 'timeline' | 'calendar';
  /** An item filter tree (`specs/filters.md`). */
  filter: unknown;
  group_by: string | null;
  sub_group_by: string | null;
  order_by: { field: string; direction?: 'asc' | 'desc' };
  properties: string[];
}

/** An item (task, bug, …) as the client sees it. */
export interface Item extends LocalRecord {
  project_id: string;
  /** Unset until the server assigns it. */
  number?: number | null;
  title: string;
  status_id: string;
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority?: number;
  assignee_actor_id?: string | null;
  label_ids?: string[];
  cycle_id?: string | null;
  release_id?: string | null;
  parent_item_id?: string | null;
  /** Planned start and due days (YYYY-MM-DD); the due day is never before the start day. */
  start_on?: string | null;
  due_on?: string | null;
  /** Estimated size in the project's own units (0–1000). */
  estimate?: number | null;
  /** How the item repeats; it needs a due day, which the schedule counts from. */
  recurrence?: ItemRecurrence | null;
  /**
   * A confidential item, or one under an embargo that has not passed, is restricted: only
   * owners, admins, its creator, its assignee and people given access see it.
   */
  confidential?: boolean;
  embargo_until?: string | null;
  /** When the item was archived; lists leave archived items out. Null or unset while it is not. */
  archived_at?: string | null;
  /** Values of app-defined fields, by the app's manifest id, then field key. */
  custom_fields?: Record<string, Record<string, string | number | boolean | null>>;
  /** What must be true for the item to be done, in order; each marked met or not. */
  criteria?: Criterion[];
  /**
   * Who is working on the item right now under a claim, until `claim_expires_at`. A claim whose
   * time has passed is free, though it may still be stored.
   */
  claimed_by_actor_id?: string | null;
  claim_expires_at?: string | null;
  created_at?: string;
  updated_at?: string;
  /** When the item entered its current status; older data may not have it. */
  status_changed_at?: string;
  created_by_actor_id?: string | null;
  /** Fractional index; compare as a byte string. */
  rank?: string;
  version: number;
}

/** An acceptance criterion of an item. */
export interface Criterion {
  id: string;
  text: string;
  met: boolean;
}

/** The actor holding a claim on the item that has not lapsed by `now`, if any. */
export function activeClaim(item: Item, now: number): string | undefined {
  const holder = item.claimed_by_actor_id;
  const until = item.claim_expires_at ? Date.parse(item.claim_expires_at) : NaN;
  return holder && until > now ? holder : undefined;
}

/** How often a recurring item comes back. */
export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

/** An item's schedule: every `interval` days, weeks, months or years from `anchor_on`. */
export interface ItemRecurrence {
  frequency: RecurrenceFrequency;
  interval: number;
  /** The due day the schedule counts from (YYYY-MM-DD); set by the server. */
  anchor_on: string;
}

/** Compares ranks byte by byte, as the server does, not by locale. */
export function compareRank(a: Item, b: Item): number {
  const left = a.rank ?? '';
  const right = b.rank ?? '';
  return left < right ? -1 : left > right ? 1 : 0;
}

/** A directed relation between two items, possibly in different projects. */
export interface ItemLink extends LocalRecord {
  from_item_id: string;
  to_item_id: string;
  kind: 'blocks' | 'relates' | 'duplicates';
}

/** A comment on an item. Unconfirmed comments have no `created_at` yet. */
export interface Comment extends LocalRecord {
  item_id: string;
  author_actor_id: string | null;
  body_md: string;
  created_at?: string;
  edited_at?: string | null;
  /** Each emoji with the actors who reacted with it, earliest first. */
  reactions?: { emoji: string; actor_ids: string[] }[];
  /** The top-level comment this one replies to; replies are one level deep. */
  parent_comment_id?: string | null;
  /** Set while the thread this top-level comment starts is resolved. */
  resolved_at?: string | null;
  resolved_by_actor_id?: string | null;
}

/** A link to a file stored elsewhere. The core keeps the link, never the file. */
export interface Attachment extends LocalRecord {
  item_id: string;
  url: string;
  name: string;
  mime_type?: string | null;
  preview_url?: string | null;
  source_app_actor_id?: string | null;
  created_by_actor_id?: string | null;
  created_at?: string;
}

/** A person, agent or app in the workspace. */
export interface Actor extends LocalRecord {
  kind: 'human' | 'agent' | 'app';
  /** For someone whose data was erased, `useRecords` gives a translated placeholder. */
  display_name: string;
  /** Present and true when the person's data was erased (`specs/erasure.md`). */
  erased?: boolean;
}

/** An inbox entry (the Notification schema). Its text is built from `reason` and `event`. */
export interface Notification extends LocalRecord {
  reason:
    | 'mentioned'
    | 'assigned'
    | 'review_requested'
    | 'proposal_decided'
    | 'replied'
    | 'commented'
    | 'status_changed'
    | 'due_soon'
    | 'overdue'
    | 'project_update_posted'
    | 'change_set_waiting'
    | 'change_set_decided';
  event: {
    type: string;
    actor: { id: string; kind: string };
    subject: { kind: string; id: string };
    occurred_at: string;
    /** The event's payload; a project update's names its project. */
    payload?: Record<string, unknown>;
  };
  item_id: string | null;
  created_at: string;
  read_at: string | null;
  /** Set while the notification is archived: it is out of the inbox. */
  archived_at?: string | null;
  /** While this is in the future the notification is snoozed: out of the inbox until then. */
  snoozed_until?: string | null;
}

/** A change an agent or app proposed, waiting for a person (the Proposal schema). */
export interface Proposal extends LocalRecord {
  item_id: string | null;
  proposer_actor_id: string;
  on_behalf_of_actor_id?: string | null;
  mutation: { name: string; version: number; args: Record<string, unknown> };
  rationale_md?: string | null;
  status: 'open' | 'approved' | 'rejected' | 'conflict' | 'superseded';
  created_at: string;
}
