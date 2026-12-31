import type { CsvTable } from './csv.ts';
import {
  categoryFromName,
  dateOnly,
  dateTime,
  projectKey,
  type SourceItem,
  type StatusCategory,
} from './document.ts';

/**
 * Reads a plain list of work saved as CSV from a spreadsheet, or exported by a tracker without a
 * reader of its own. The only column it needs holds each item's title. The file becomes one
 * project named after it, statuses are taken in the order they first appear, and each row
 * becomes an item numbered in file order. Column names are matched without regard to case:
 *
 * - title: Title, Name, Summary, Task, Task name or Subject (required)
 * - Description, Notes, Details, Body, Task content or Content
 * - Status, State, Stage, Column, List or Section
 * - Priority: 0–4, or a word such as Urgent, High, Medium, Normal, Low or P0–P3
 * - Labels, Label, Tags or Tag, separated by commas or semicolons
 * - Assignee, Assignees, Assigned to, Owner or Person: a member's name or email (the first one
 *   when the cell lists several)
 * - Due, Due date, Due on or Deadline; Start or Start date
 * - Estimate, Points or Story points
 * - Created, Created at, Created date, Date created or Created time; Updated, Updated at, Date
 *   updated or Last edited time
 *
 * These cover the CSV exports of ClickUp, Notion and monday.com as well. Other columns are
 * ignored.
 */

const COLUMNS = {
  title: ['title', 'name', 'summary', 'task', 'task name', 'subject'],
  body: ['description', 'notes', 'details', 'body', 'task content', 'content'],
  status: ['status', 'state', 'stage', 'column', 'list', 'section'],
  priority: ['priority'],
  labels: ['labels', 'label', 'tags', 'tag'],
  assignee: ['assignee', 'assignees', 'assigned to', 'owner', 'person'],
  due: ['due', 'due date', 'due on', 'deadline'],
  start: ['start', 'start date'],
  estimate: ['estimate', 'points', 'story points'],
  created: ['created', 'created at', 'created date', 'date created', 'created time'],
  updated: ['updated', 'updated at', 'date updated', 'last edited time'],
} as const;

type Column = keyof typeof COLUMNS;

/** The header each column is read from, the first one in the file that matches. */
function columnsOf(table: CsvTable): Partial<Record<Column, string>> {
  const found: Partial<Record<Column, string>> = {};
  for (const [column, names] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
    const header = table.headers.find((h) => names.includes(h.toLowerCase()));
    if (header !== undefined) found[column] = header;
  }
  return found;
}

export const isSpreadsheet = (table: CsvTable) => columnsOf(table).title !== undefined;

const PRIORITIES: [RegExp, number][] = [
  [/^(none|no priority)$/i, 0],
  [/urgent|critical|highest|^p0$/i, 1],
  [/high|^p1$/i, 2],
  [/medium|normal|^p2$/i, 3],
  [/low|^p3$/i, 4],
];

function priority(value: string): number {
  if (/^[0-4]$/.test(value)) return Number(value);
  return PRIORITIES.find(([pattern]) => pattern.test(value))?.[1] ?? 0;
}

export function readSpreadsheet(table: CsvTable, options: { now: string; projectName: string }) {
  const columns = columnsOf(table);
  const name = options.projectName.trim();
  const key = projectKey(name) ?? 'IMPORT';
  const cell = (record: CsvTable['records'][number], column: Column) => {
    const header = columns[column];
    return header === undefined ? '' : record.get(header);
  };

  const statuses: { name: string; category: StatusCategory }[] = [];
  for (const record of table.records) {
    const status = cell(record, 'status');
    if (status && !statuses.some((s) => s.name === status))
      statuses.push({ name: status, category: categoryFromName(status, statuses.length) });
  }

  const items: SourceItem[] = [];
  let skipped = 0;
  table.records.forEach((record, index) => {
    const title = cell(record, 'title');
    if (!title) {
      skipped++;
      return;
    }
    const createdAt = dateTime(cell(record, 'created')) ?? options.now;
    const start = dateOnly(cell(record, 'start'));
    const due = dateOnly(cell(record, 'due'));
    const estimate = Number.parseFloat(cell(record, 'estimate'));
    items.push({
      // The row's line in the file, counting the header as line 1.
      ref: String(index + 2),
      projectKey: key,
      projectName: name || key,
      number: items.length + 1,
      title,
      body: cell(record, 'body'),
      status: statuses.find((s) => s.name === cell(record, 'status')) ?? {
        name: '',
        category: 'todo',
      },
      priority: priority(cell(record, 'priority')),
      assignee: cell(record, 'assignee').split(/[;,]/)[0]!.trim() || undefined,
      labels: [
        ...new Set(
          cell(record, 'labels')
            .split(/[;,]/)
            .map((l) => l.trim())
            .filter(Boolean),
        ),
      ],
      startOn: start && due && start > due ? undefined : start,
      dueOn: due,
      estimate: Number.isFinite(estimate)
        ? Math.max(0, Math.min(1000, Math.round(estimate)))
        : undefined,
      createdAt,
      updatedAt: dateTime(cell(record, 'updated')) ?? createdAt,
      comments: [],
    });
  });
  return { items, skipped, statuses: { [key]: statuses } };
}
