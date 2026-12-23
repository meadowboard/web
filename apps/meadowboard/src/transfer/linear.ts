import type { CsvTable } from './csv.ts';
import {
  dateOnly,
  dateTime,
  projectKey,
  type SourceItem,
  type StatusCategory,
} from './document.ts';

/**
 * Reads a Linear issue export (CSV, from Settings → Import / Export or "Export issues as CSV").
 * Each Linear team becomes a project with the team's key, so `ENG-12` stays item 12 of ENG.
 * Linear's columns: ID, Team, Title, Description, Status, Estimate, Priority, Project ID,
 * Project, Creator, Assignee, Labels, Cycle Number, Cycle Name, Cycle Start, Cycle End,
 * Created, Updated, Started, Triaged, Completed, Canceled, Archived, Due Date, Parent issue,
 * Initiatives, Project Milestone ID, Project Milestone, SLA Status. The export has no comments.
 * Linear projects become labels and project milestones become releases.
 */

export const isLinear = (table: CsvTable) =>
  ['ID', 'Team', 'Title', 'Status'].every((h) => table.headers.includes(h));

const STATUS_NAMES: Record<string, StatusCategory> = {
  triage: 'backlog',
  backlog: 'backlog',
  todo: 'todo',
  'to do': 'todo',
  'in progress': 'in_progress',
  'in review': 'review',
  review: 'review',
  done: 'done',
  canceled: 'cancelled',
  cancelled: 'cancelled',
  duplicate: 'cancelled',
};

/** Linear's priorities use the same scale as Meadowboard's: 0 none, 1 urgent … 4 low. */
const PRIORITIES: Record<string, number> = {
  'no priority': 0,
  urgent: 1,
  high: 2,
  medium: 3,
  low: 4,
};

function priority(value: string): number {
  const known = PRIORITIES[value.trim().toLowerCase()];
  if (known !== undefined) return known;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 4 ? n : 0;
}

function category(record: { get(name: string): string }): StatusCategory {
  if (record.get('Canceled')) return 'cancelled';
  if (record.get('Completed')) return 'done';
  const named = STATUS_NAMES[record.get('Status').toLowerCase()];
  if (named) return named;
  return record.get('Started') ? 'in_progress' : 'todo';
}

export interface ReadResult {
  items: SourceItem[];
  /** Rows left out because they had no usable id or title. */
  skipped: number;
}

/**
 * The items of a Linear export. `cycleName` names a cycle Linear left unnamed.
 */
export function readLinear(
  table: CsvTable,
  options: { now: string; cycleName: (number: string) => string },
): ReadResult {
  const items: SourceItem[] = [];
  let skipped = 0;
  for (const r of table.records) {
    const ref = r.get('ID');
    const match = /^(.+)-(\d+)$/.exec(ref);
    const key = match ? projectKey(match[1]!) : undefined;
    const title = r.get('Title');
    if (!match || !key || !title) {
      skipped++;
      continue;
    }
    const created = dateTime(r.get('Created')) ?? options.now;
    const cycleNumber = r.get('Cycle Number');
    const starts = dateOnly(r.get('Cycle Start'));
    const ends = dateOnly(r.get('Cycle End'));
    const estimate = Number.parseFloat(r.get('Estimate'));
    items.push({
      ref,
      projectKey: key,
      projectName: r.get('Team') || key,
      number: Number(match[2]!),
      title,
      body: r.get('Description'),
      status: { name: r.get('Status') || 'Todo', category: category(r) },
      priority: priority(r.get('Priority')),
      assignee: r.get('Assignee') || undefined,
      creator: r.get('Creator') || undefined,
      // A Linear project can span teams, so it becomes a label of the same name.
      labels: [...r.get('Labels').split(','), r.get('Project')]
        .map((l) => l.trim())
        .filter(Boolean),
      cycle:
        cycleNumber && starts && ends
          ? {
              key: cycleNumber,
              name: r.get('Cycle Name') || options.cycleName(cycleNumber),
              startsOn: starts,
              endsOn: ends < starts ? starts : ends,
            }
          : undefined,
      release: r.get('Project Milestone') || undefined,
      parentRef: r.get('Parent issue') || undefined,
      dueOn: dateOnly(r.get('Due Date')),
      estimate: Number.isFinite(estimate)
        ? Math.max(0, Math.min(1000, Math.round(estimate)))
        : undefined,
      createdAt: created,
      updatedAt: dateTime(r.get('Updated')) ?? created,
      archivedAt: dateTime(r.get('Archived')),
      comments: [],
    });
  }
  return { items, skipped };
}
