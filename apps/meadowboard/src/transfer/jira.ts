import type { CsvTable } from './csv.ts';
import { jiraToMarkdown } from './jira-markup.ts';
import {
  dateOnly,
  dateTime,
  projectKey,
  type SourceItem,
  type StatusCategory,
} from './document.ts';

/**
 * Reads a Jira issue export: "Export Excel CSV (all fields)" from an issue search. Jira repeats
 * a header once per value (Labels, Components, Fix versions, Sprint, Comment), names people by
 * display name with their account ids in `… Id` columns, and writes dates like
 * `15/Jan/24 9:30 AM` without a time zone (read as UTC). Each Jira project becomes a project
 * with the same key, so PROJ-12 stays item 12 of PROJ. Sprints aren't imported: the export has
 * their names but not their dates. Descriptions and comments are turned from Jira's markup into
 * Markdown. Issue types other than tasks and stories become labels, as
 * do components; the first fix version becomes the release.
 */

export const isJira = (table: CsvTable) =>
  ['Issue key', 'Summary', 'Status'].every((h) => table.headers.includes(h));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Jira's `15/Jan/24 9:30 AM` (or `15/Jan/2024`), else anything `dateTime` reads. */
export function jiraDateTime(value: string): string | undefined {
  const m =
    /^(\d{1,2})\/([A-Za-z]{3})\/(\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AaPp][Mm])?)?$/.exec(
      value.trim(),
    );
  if (!m) return dateTime(value);
  const month = MONTHS.indexOf(m[2]!.toLowerCase());
  if (month < 0) return undefined;
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  let hour = Number(m[4] ?? 0);
  const half = m[6]?.toLowerCase();
  if (half === 'pm' && hour < 12) hour += 12;
  if (half === 'am' && hour === 12) hour = 0;
  const time = Date.UTC(year, month, Number(m[1]), hour, Number(m[5] ?? 0));
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

const jiraDate = (value: string) => {
  const time = jiraDateTime(value);
  return time ? time.slice(0, 10) : dateOnly(value);
};

const PRIORITIES: Record<string, number> = {
  highest: 1,
  blocker: 1,
  critical: 1,
  high: 2,
  major: 2,
  medium: 3,
  low: 4,
  minor: 4,
  lowest: 4,
  trivial: 4,
};

/** Resolutions that mean the work was not done. */
const NOT_DONE = new Set([
  "won't do",
  'won’t do',
  "won't fix",
  'won’t fix',
  'duplicate',
  'cannot reproduce',
  'declined',
  'incomplete',
]);

const PLAIN_TYPES = new Set(['task', 'story', 'sub-task', 'subtask']);

function category(record: { get(name: string): string }): StatusCategory {
  const name = record.get('Status').toLowerCase();
  const group = record.get('Status Category').toLowerCase();
  if (NOT_DONE.has(record.get('Resolution').toLowerCase())) return 'cancelled';
  if (/cancel|reject|declin|won.t/.test(name)) return 'cancelled';
  if (group === 'done' || (!group && (name === 'done' || name === 'closed' || name === 'resolved')))
    return 'done';
  if (/review|qa|testing/.test(name)) return 'review';
  if (group === 'in progress' || (!group && name === 'in progress')) return 'in_progress';
  return name === 'backlog' ? 'backlog' : 'todo';
}

export function readJira(table: CsvTable, options: { now: string }) {
  // Account ids to names, from the people columns, so comment authors get names too.
  const names = new Map<string, string>();
  for (const r of table.records)
    for (const role of ['Assignee', 'Reporter', 'Creator']) {
      const id = r.get(`${role} Id`);
      const name = r.get(role);
      if (id && name) names.set(id, name);
    }
  const items: SourceItem[] = [];
  let skipped = 0;
  for (const r of table.records) {
    const ref = r.get('Issue key');
    const match = /^(.+)-(\d+)$/.exec(ref);
    const key = projectKey(r.get('Project key') || (match?.[1] ?? ''));
    const title = r.get('Summary');
    if (!match || !key || !title) {
      skipped++;
      continue;
    }
    const created = jiraDateTime(r.get('Created')) ?? options.now;
    const type = r.get('Issue Type');
    const points = Number.parseFloat(
      r.get('Custom field (Story point estimate)') || r.get('Custom field (Story Points)'),
    );
    items.push({
      // Jira's Parent column holds the parent's issue id, so items are known by it too.
      ref: r.get('Issue id') || ref,
      projectKey: key,
      projectName: r.get('Project name') || key,
      number: Number(match[2]!),
      title,
      body: jiraToMarkdown(r.get('Description')),
      status: { name: r.get('Status') || 'To Do', category: category(r) },
      priority: PRIORITIES[r.get('Priority').toLowerCase()] ?? 0,
      assignee: r.get('Assignee') || undefined,
      creator: r.get('Reporter') || r.get('Creator') || undefined,
      labels: [
        ...(type && !PLAIN_TYPES.has(type.toLowerCase()) ? [type] : []),
        ...r.all('Labels'),
        ...r.all('Components'),
      ],
      release: r.all('Fix versions')[0] ?? r.all('Fix Version/s')[0],
      parentRef: r.get('Parent') || r.get('Parent id') || undefined,
      dueOn: jiraDate(r.get('Due date')),
      estimate: Number.isFinite(points)
        ? Math.max(0, Math.min(1000, Math.round(points)))
        : undefined,
      createdAt: created,
      updatedAt: jiraDateTime(r.get('Updated')) ?? created,
      comments: r.all('Comment').flatMap((comment) => {
        // `date;author account id;body`, where the body may itself hold semicolons.
        const [when = '', author = '', ...body] = comment.split(';');
        const text = body.join(';').trim();
        const at = jiraDateTime(when);
        if (!text || !at) return [];
        return [
          {
            author: names.get(author) ?? (author || undefined),
            body: jiraToMarkdown(text),
            createdAt: at,
          },
        ];
      }),
    });
  }
  return { items, skipped };
}
