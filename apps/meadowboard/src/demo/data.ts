import type { LocalRecord, Snapshot } from '@meadowboard/sync-core';

/**
 * Sample data for trying the client without a server (`pnpm demo`). It is only bundled in
 * the `demo` build mode. Dates are relative to `today`, so the current cycle is always the
 * one in progress and recent activity looks recent.
 *
 * The record contents (names, titles, comments) are sample workspace data, like anything a
 * user would type, not interface text, so they are not in the message catalogues.
 */

/** The person the demo signs in as. */
export const DEMO_ACTOR_ID = '01930000-0000-7000-8000-a00000000001';

/**
 * A fixed UUIDv7 id, so the demo data is the same on every run. `group` is two hex digits that
 * keep the kinds of records apart.
 */
function uid(group: string, n: number): string {
  return `01930000-0000-7000-8000-${group}${n.toString(16).padStart(10, '0')}`;
}

function isoDate(day: Date): string {
  return day.toISOString().slice(0, 10);
}

function addDays(day: Date, days: number): Date {
  const next = new Date(day);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Monday of the week that contains `day`, at midnight UTC. */
function mondayOf(day: Date): Date {
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  return addDays(start, -((start.getUTCDay() + 6) % 7));
}

const ACTORS: [n: number, kind: 'human' | 'agent' | 'app', name: string][] = [
  [1, 'human', 'Mara Lindqvist'],
  [2, 'human', 'Tomás Ferreira'],
  [3, 'human', 'Aiko Tanaka'],
  [4, 'human', 'Priya Raman'],
  [5, 'human', 'Jonas Becker'],
  [6, 'agent', 'Triage agent'],
  [7, 'agent', 'Release notes agent'],
  [8, 'app', 'Forge sync'],
];

const actor = (n: number): string => uid('a0', n);

const STATUSES = [
  { key: 'backlog', category: 'backlog', name: null },
  { key: 'todo', category: 'todo', name: null },
  { key: 'doing', category: 'in_progress', name: null },
  { key: 'review', category: 'review', name: null },
  { key: 'done', category: 'done', name: null },
  { key: 'cancelled', category: 'cancelled', name: null },
] as const;
type StatusKey = (typeof STATUSES)[number]['key'];

interface ItemSpec {
  title: string;
  status: StatusKey;
  priority?: number;
  assignee?: number;
  labels?: string[];
  /** Cycles before the current one (-3 to -1), the current one (0) or the next (1); unset for no cycle. */
  cycle?: -3 | -2 | -1 | 0 | 1;
  body?: string;
  /** Item numbers in the same project that this item blocks. */
  blocks?: number[];
  /** Days ago the item was created. */
  age?: number;
  /** What must be true for the item to be done: text and whether it is met. */
  criteria?: [text: string, met: boolean][];
  /** The actor working on the item under a claim. */
  claimedBy?: number;
}

interface ProjectSpec {
  n: number;
  key: string;
  name: string;
  visibility: 'workspace' | 'private' | 'public';
  labels: [name: string, color: string][];
  cycles: boolean;
  method: 'relay' | 'kanban' | 'scrum';
  items: ItemSpec[];
}

const PROJECTS: ProjectSpec[] = [
  {
    n: 1,
    key: 'APP',
    name: 'Field notes app',
    visibility: 'workspace',
    labels: [
      ['Bug', 'red'],
      ['Feature', 'green'],
      ['Design', 'purple'],
      ['Performance', 'orange'],
      ['Accessibility', 'teal'],
    ],
    cycles: true,
    method: 'scrum',
    items: [
      {
        title: 'Offline edits are lost when the app is killed mid-sync',
        status: 'doing',
        priority: 1,
        assignee: 2,
        labels: ['Bug'],
        cycle: 0,
        age: 6,
        blocks: [7],
        body: 'Steps to reproduce:\n\n1. Go offline\n2. Edit a note\n3. Force-quit the app before it reconnects\n\nThe edit is gone after relaunch. The queue should be written before the UI confirms the change.',
      },
      {
        title: 'Photo attachments upload at full resolution',
        status: 'review',
        priority: 2,
        assignee: 3,
        labels: ['Performance'],
        cycle: 0,
        age: 9,
        body: 'Resize to 2048 px on the long edge before upload and keep the original only on the device.',
      },
      {
        title: 'Screen reader skips the map pin list',
        status: 'todo',
        priority: 2,
        assignee: 1,
        labels: ['Accessibility', 'Bug'],
        cycle: 0,
        age: 4,
      },
      {
        title: 'Share a note as a read-only link',
        status: 'todo',
        priority: 3,
        assignee: 4,
        labels: ['Feature'],
        cycle: 0,
        age: 12,
        blocks: [8],
      },
      {
        title: 'Dark mode colours for the tag chips',
        status: 'done',
        priority: 4,
        assignee: 3,
        labels: ['Design'],
        cycle: 0,
        age: 14,
      },
      {
        title: 'Search ignores accents ("cafe" does not find "café")',
        status: 'done',
        priority: 3,
        assignee: 2,
        labels: ['Bug'],
        cycle: 0,
        age: 11,
      },
      {
        title: 'Release 2.4 to the app stores',
        status: 'todo',
        priority: 2,
        assignee: 5,
        cycle: 0,
        age: 3,
        body: 'Checklist:\n\n- [ ] Release notes\n- [ ] Screenshots for the new map view\n- [ ] Staged rollout at 10 %',
      },
      {
        title: 'Public link preview card',
        status: 'backlog',
        priority: 4,
        labels: ['Feature', 'Design'],
        cycle: 1,
        age: 12,
      },
      {
        title: 'Draft release notes for 2.4',
        status: 'doing',
        priority: 3,
        assignee: 7,
        cycle: 0,
        age: 2,
      },
      {
        title: 'Duplicate crash reports from the same device',
        status: 'todo',
        priority: 3,
        assignee: 6,
        labels: ['Bug'],
        cycle: 0,
        age: 1,
        body: 'Group reports by device and stack trace hash before opening items.',
      },
      {
        title: 'Swipe to archive needs a button alternative',
        status: 'review',
        priority: 2,
        assignee: 1,
        labels: ['Accessibility'],
        cycle: 0,
        age: 7,
      },
      {
        title: 'Map tiles flicker when zooming out quickly',
        status: 'backlog',
        priority: 4,
        labels: ['Bug', 'Performance'],
        age: 20,
      },
      {
        title: 'Import notes from a CSV file',
        status: 'backlog',
        priority: 0,
        labels: ['Feature'],
        cycle: 1,
        age: 25,
      },
      {
        title: 'Onboarding: explain offline mode',
        status: 'todo',
        priority: 3,
        assignee: 3,
        labels: ['Design'],
        cycle: 1,
        age: 5,
      },
      {
        title: 'Reduce cold start time below one second',
        status: 'doing',
        priority: 2,
        assignee: 2,
        labels: ['Performance'],
        cycle: 0,
        age: 10,
      },
      {
        title: 'Location permission prompt appears twice',
        status: 'done',
        priority: 2,
        assignee: 4,
        labels: ['Bug'],
        cycle: -1,
        age: 18,
      },
      {
        title: 'Tag autocomplete',
        status: 'done',
        priority: 3,
        assignee: 1,
        labels: ['Feature'],
        cycle: -1,
        age: 21,
      },
      {
        title: 'Widget for the home screen',
        status: 'cancelled',
        priority: 4,
        labels: ['Feature'],
        cycle: -1,
        age: 30,
      },
      {
        title: 'Larger tap targets in the note toolbar',
        status: 'todo',
        priority: 3,
        labels: ['Accessibility', 'Design'],
        cycle: 1,
        age: 2,
      },
      {
        title: 'Sync conflicts show both versions side by side',
        status: 'backlog',
        priority: 2,
        assignee: 2,
        labels: ['Feature'],
        age: 15,
      },
      {
        title: 'Export notes as Markdown',
        status: 'done',
        priority: 3,
        assignee: 1,
        labels: ['Feature'],
        cycle: -3,
        age: 52,
      },
      {
        title: 'Crash when a photo is larger than 20 MB',
        status: 'done',
        priority: 1,
        assignee: 2,
        labels: ['Bug'],
        cycle: -3,
        age: 53,
      },
      {
        title: 'Dark mode for the map view',
        status: 'done',
        priority: 3,
        assignee: 3,
        labels: ['Design'],
        cycle: -3,
        age: 55,
      },
      {
        title: 'Search finds words inside attachments',
        status: 'done',
        priority: 2,
        assignee: 1,
        labels: ['Feature'],
        cycle: -2,
        age: 38,
      },
      {
        title: 'Faster start-up on older phones',
        status: 'done',
        priority: 2,
        assignee: 2,
        labels: ['Performance'],
        cycle: -2,
        age: 39,
      },
      {
        title: 'VoiceOver reads the note list in order',
        status: 'done',
        priority: 2,
        assignee: 4,
        labels: ['Accessibility'],
        cycle: -2,
        age: 40,
      },
      {
        title: 'Pin a note to the top of the list',
        status: 'done',
        priority: 4,
        assignee: 3,
        labels: ['Feature'],
        cycle: -2,
        age: 41,
      },
      {
        title: 'Share a note as a PDF',
        status: 'cancelled',
        priority: 4,
        labels: ['Feature'],
        cycle: -2,
        age: 42,
      },
      // Left over when the last sprint ended, so the cycle can offer to move it on.
      {
        title: 'Offline search across note attachments',
        status: 'doing',
        priority: 2,
        assignee: 3,
        labels: ['Feature'],
        cycle: -1,
        age: 20,
      },
    ],
  },
  {
    n: 2,
    key: 'WEB',
    name: 'Website',
    visibility: 'public',
    labels: [
      ['Copy', 'blue'],
      ['Design', 'purple'],
      ['SEO', 'yellow'],
    ],
    cycles: false,
    method: 'kanban',
    items: [
      {
        title: 'Rewrite the pricing page',
        status: 'doing',
        priority: 2,
        assignee: 4,
        labels: ['Copy'],
        age: 5,
        blocks: [4],
      },
      {
        title: 'New screenshots of the map view',
        status: 'todo',
        priority: 3,
        assignee: 3,
        labels: ['Design'],
        age: 3,
      },
      {
        title: 'Structured data for the help articles',
        status: 'backlog',
        priority: 4,
        labels: ['SEO'],
        age: 16,
      },
      {
        title: 'Launch post for release 2.4',
        status: 'todo',
        priority: 2,
        assignee: 5,
        labels: ['Copy'],
        age: 2,
      },
      {
        title: 'Fix broken links on the changelog',
        status: 'done',
        priority: 3,
        assignee: 6,
        age: 8,
      },
      {
        title: 'Translate the landing page into German',
        status: 'review',
        priority: 3,
        assignee: 5,
        labels: ['Copy'],
        age: 6,
      },
      {
        title: 'Footer contrast fails in dark mode',
        status: 'done',
        priority: 2,
        assignee: 3,
        labels: ['Design'],
        age: 13,
      },
    ],
  },
  {
    n: 3,
    key: 'OPS',
    name: 'Infrastructure',
    visibility: 'private',
    labels: [
      ['Incident', 'red'],
      ['Maintenance', 'gray'],
      ['Security', 'pink'],
    ],
    cycles: false,
    method: 'relay',
    items: [
      {
        title: 'Move backups to a second region',
        status: 'doing',
        priority: 2,
        assignee: 5,
        labels: ['Maintenance'],
        age: 9,
        blocks: [3],
      },
      {
        title: 'Rotate the push notification keys',
        status: 'todo',
        priority: 1,
        assignee: 2,
        labels: ['Security'],
        age: 1,
      },
      {
        title: 'Restore drill from the off-site backup',
        status: 'backlog',
        priority: 3,
        labels: ['Maintenance'],
        age: 9,
        criteria: [
          ['The runbook lists every step', true],
          ['A full restore finishes within an hour', false],
        ],
      },
      {
        title: 'API latency spike after the database upgrade',
        status: 'done',
        priority: 1,
        assignee: 5,
        labels: ['Incident'],
        age: 4,
        body: 'Caused by a missing index on `notes.updated_at`. Added it; p95 is back under 120 ms.',
      },
      {
        title: 'Upgrade the database to the latest major version',
        status: 'review',
        priority: 3,
        assignee: 6,
        labels: ['Maintenance'],
        age: 11,
      },
      {
        title: 'Renew the certificates before they expire',
        status: 'doing',
        priority: 2,
        assignee: 6,
        labels: ['Security'],
        age: 1,
        claimedBy: 6,
      },
      {
        title: 'Alert when the disk is nearly full',
        status: 'backlog',
        priority: 3,
        labels: ['Maintenance'],
        age: 2,
      },
    ],
  },
];

const COMMENTS: [project: number, item: number, author: number, hoursAgo: number, body: string][] =
  [
    [
      1,
      1,
      6,
      140,
      'Seen in 23 crash reports this week, all on devices with low storage. Marked as urgent.',
    ],
    [
      1,
      1,
      2,
      30,
      'Found it: the queue is flushed to disk after the optimistic update. Swapping the order now.',
    ],
    [
      1,
      1,
      1,
      26,
      'Thanks! This blocks the release, so let me know if you want a second pair of eyes.',
    ],
    [1, 2, 3, 20, 'Ready for review. Uploads on a typical 12 MP photo went from 4.1 MB to 610 KB.'],
    [1, 3, 1, 50, 'The pins are in a `div` list without roles. I will switch it to a native list.'],
    [1, 10, 6, 12, 'Grouped 41 reports into 6 items. Linked the two that look like duplicates.'],
    [2, 1, 4, 40, 'First draft is in the doc. Waiting on final numbers before it goes live.'],
    [3, 4, 5, 90, 'Resolved. Post-incident notes are in the description.'],
  ];

/** The demo workspace as a sync snapshot, with dates around `today`. */
export function demoSnapshot(today: Date): Snapshot {
  const monday = mondayOf(today);
  const hoursAgo = (hours: number): string =>
    new Date(today.getTime() - hours * 3_600_000).toISOString();

  const actors = ACTORS.map(([n, kind, display_name]) => ({ id: actor(n), kind, display_name }));
  const projects: LocalRecord[] = [];
  const statuses: LocalRecord[] = [];
  const labels: LocalRecord[] = [];
  const cycles: LocalRecord[] = [];
  const items: LocalRecord[] = [];
  const itemLinks: Snapshot['item_links'] = [];
  const comments: LocalRecord[] = [];
  const itemIds = new Map<string, string>();

  for (const p of PROJECTS) {
    const projectId = uid('b0', p.n);
    projects.push({
      id: projectId,
      key: p.key,
      name: p.name,
      visibility: p.visibility,
      method: p.method,
      features: p.method === 'scrum' ? ['cycles', 'estimates'] : [],
      archived_at: null,
      version: 1,
    });

    const statusIds = new Map<StatusKey, string>();
    STATUSES.forEach((s, position) => {
      const id = uid(`c${p.n}`, position + 1);
      statusIds.set(s.key, id);
      statuses.push({
        id,
        project_id: projectId,
        name_key: s.name ? null : `status.${s.category}`,
        name: s.name,
        category: s.category,
        position,
        // A Relay project's review takes a few items at a time, so agents wait for people.
        wip_limit: s.category === 'review' && p.method === 'relay' ? 3 : null,
        version: 1,
      });
    });

    const labelIds = new Map<string, string>();
    p.labels.forEach(([name, color], i) => {
      const id = uid(`d${p.n}`, i + 1);
      labelIds.set(name, id);
      labels.push({ id, project_id: projectId, name, color, version: 1 });
    });

    const cycleIds = new Map<number, string>();
    if (p.cycles) {
      // Three ended sprints give velocity an average to show. The older two were added later, so
      // their ids come after the others', so the existing sprints keep theirs.
      for (const offset of [-3, -2, -1, 0, 1]) {
        const id = uid(`e${p.n}`, offset >= -1 ? offset + 2 : 10 - offset);
        const start = addDays(monday, offset * 14 - 7);
        cycleIds.set(offset, id);
        cycles.push({
          id,
          project_id: projectId,
          name: `Sprint ${offset + 24}`,
          starts_on: isoDate(start),
          ends_on: isoDate(addDays(start, 13)),
          version: 1,
        });
      }
    }

    p.items.forEach((spec, index) => {
      const number = index + 1;
      const id = uid(`f${p.n}`, number);
      itemIds.set(`${p.n}-${number}`, id);
      const ageHours = (spec.age ?? 7) * 24;
      const created = hoursAgo(ageHours);
      const updatedHours = Math.min(ageHours, index * 5 + 2);
      // Items entered their status between creation and the last change, so cards show a range
      // of ages, from half a day to a few days.
      const statusHours = Math.min(ageHours, Math.max(updatedHours, (((index * 13) % 9) + 1) * 12));
      // Items in a cycle are planned inside it, so the timeline has something to show.
      const cycleStart =
        spec.cycle === undefined ? undefined : addDays(monday, spec.cycle * 14 - 7);
      const startOn = cycleStart ? addDays(cycleStart, (index * 3) % 9) : undefined;
      const dueOn = startOn ? addDays(startOn, 1 + (index % 4)) : undefined;
      items.push({
        id,
        project_id: projectId,
        number,
        title: spec.title,
        body_md: spec.body ?? '',
        status_id: statusIds.get(spec.status),
        priority: spec.priority ?? 0,
        assignee_actor_id: spec.assignee ? actor(spec.assignee) : null,
        label_ids: (spec.labels ?? []).map((name) => labelIds.get(name)),
        cycle_id: spec.cycle === undefined ? null : cycleIds.get(spec.cycle),
        parent_item_id: null,
        start_on: startOn ? isoDate(startOn) : null,
        due_on: dueOn ? isoDate(dueOn) : null,
        estimate: startOn ? 1 + ((index * 2) % 8) : null,
        rank: `a${String(index).padStart(3, '0')}`,
        created_at: created,
        updated_at: hoursAgo(updatedHours),
        status_changed_at: hoursAgo(statusHours),
        created_by_actor_id: actor(1 + (index % 5)),
        criteria: (spec.criteria ?? []).map(([text, met], c) => ({
          id: uid(`g${p.n}`, number * 100 + c + 1),
          text,
          met,
        })),
        claimed_by_actor_id: spec.claimedBy ? actor(spec.claimedBy) : null,
        // A real lease lasts minutes to hours; the demo's lasts a week, since it is kept on the device.
        claim_expires_at: spec.claimedBy ? hoursAgo(-7 * 24) : null,
        version: 1,
      });
    });

    p.items.forEach((spec, index) => {
      for (const blocked of spec.blocks ?? []) {
        itemLinks.push({
          from_item_id: itemIds.get(`${p.n}-${index + 1}`)!,
          to_item_id: itemIds.get(`${p.n}-${blocked}`)!,
          kind: 'blocks',
        });
      }
    });
  }

  COMMENTS.forEach(([p, n, author, hours, body_md], i) => {
    comments.push({
      id: uid('0c', i + 1),
      item_id: itemIds.get(`${p}-${n}`)!,
      author_actor_id: actor(author),
      body_md,
      created_at: hoursAgo(hours),
      edited_at: null,
    });
  });

  return {
    seq: 1,
    projects,
    statuses,
    labels,
    cycles,
    items,
    item_links: itemLinks,
    comments,
    attachments: [],
    actors,
  };
}
