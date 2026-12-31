import { readTable } from '../transfer/csv.ts';
import { categoryClue } from '../transfer/document.ts';
import { isSpreadsheet, readSpreadsheet } from '../transfer/spreadsheet.ts';
import type { Status } from '../workspace/index.ts';

/** At most this many rows are added from one file. */
export const MAX_ROWS = 1000;
const MAX_TITLE = 500;
const MAX_BODY = 100000;
const MAX_LABELS = 50;

/** The `createItem` args of one row, without the new item's id. */
export interface PlannedItem {
  /** The row's line in the file, counting the header as line 1. */
  line: number;
  title: string;
  body_md?: string;
  status_id?: string;
  priority?: number;
  label_ids?: string[];
  assignee_actor_id?: string;
  start_on?: string;
  due_on?: string;
  estimate?: number;
}

/** A value in the file that matches nothing in the project, and the lines that use it. */
export interface Unmatched {
  kind: 'status' | 'label' | 'person';
  value: string;
  lines: number[];
}

export type ImportPlan =
  | { kind: 'noTitle' }
  | { kind: 'tooMany'; rows: number }
  | { kind: 'ready'; items: PlannedItem[]; skipped: number; unmatched: Unmatched[] };

export interface ProjectContext {
  statuses: Status[];
  /** A status's name as people see it. */
  statusName: (status: Status) => string;
  labels: { id: string; name: string; parent_label_id?: string | null }[];
  people: { id: string; display_name: string }[];
}

const fold = (s: string) => s.trim().toLocaleLowerCase();

/**
 * Plans the items a CSV file adds to an existing project. Columns are read as for a workspace
 * import (`transfer/spreadsheet.ts`). A status matches one of the project's statuses by name,
 * or else, when its name points to a category ("In progress", "Closed"), the first status of
 * that category. Labels and people must already exist; values that match nothing are left out
 * and listed, so people can fix the file or add them first. A label group is never put on an
 * item, and of several labels in one group the first is kept.
 */
export function planImport(csv: string, project: ProjectContext): ImportPlan {
  const table = readTable(csv);
  if (!isSpreadsheet(table)) return { kind: 'noTitle' };
  const { items: rows, skipped } = readSpreadsheet(table, { now: '', projectName: '' });
  if (rows.length > MAX_ROWS) return { kind: 'tooMany', rows: rows.length };

  const unmatched = new Map<string, Unmatched>();
  const miss = (kind: Unmatched['kind'], value: string, line: number) => {
    const key = `${kind}:${fold(value)}`;
    const entry = unmatched.get(key) ?? { kind, value, lines: [] };
    entry.lines.push(line);
    unmatched.set(key, entry);
  };

  const statuses = project.statuses.toSorted((a, b) => a.position - b.position);
  const statusFor = (name: string) => {
    const named = statuses.find((s) => fold(project.statusName(s)) === fold(name));
    if (named) return named;
    const category = categoryClue(name);
    return category && statuses.find((s) => s.category === category);
  };
  const groups = new Set(project.labels.map((l) => l.parent_label_id).filter(Boolean));

  const items = rows.map((row): PlannedItem => {
    const line = Number(row.ref);
    const item: PlannedItem = { line, title: row.title.slice(0, MAX_TITLE) };
    if (row.body) item.body_md = row.body.slice(0, MAX_BODY);
    if (row.status.name) {
      const status = statusFor(row.status.name);
      if (status) item.status_id = status.id;
      else miss('status', row.status.name, line);
    }
    if (row.priority) item.priority = row.priority;
    const labelIds: string[] = [];
    const usedGroups = new Set<string>();
    for (const name of row.labels) {
      const label = project.labels.find((l) => fold(l.name) === fold(name));
      if (!label) miss('label', name, line);
      else if (groups.has(label.id)) continue;
      else if (!label.parent_label_id || !usedGroups.has(label.parent_label_id)) {
        if (label.parent_label_id) usedGroups.add(label.parent_label_id);
        if (!labelIds.includes(label.id)) labelIds.push(label.id);
      }
    }
    if (labelIds.length > 0) item.label_ids = labelIds.slice(0, MAX_LABELS);
    if (row.assignee) {
      const person = project.people.find((p) => fold(p.display_name) === fold(row.assignee!));
      if (person) item.assignee_actor_id = person.id;
      else miss('person', row.assignee, line);
    }
    if (row.startOn) item.start_on = row.startOn;
    if (row.dueOn) item.due_on = row.dueOn;
    if (row.estimate !== undefined) item.estimate = row.estimate;
    return item;
  });
  return { kind: 'ready', items, skipped, unmatched: [...unmatched.values()] };
}
