import type { I18n } from '../i18n/index.ts';
import type { Item, Project, Status } from '../workspace/index.ts';
import { localToday } from './releases.ts';

/** How many items each part of a draft lists before it says how many more there are. */
const LIMIT = 10;
/** How far ahead a draft looks for due work, in days. */
const AHEAD = 14;

/**
 * A starting point for a project update, in Markdown, from the project's items: what was
 * finished since `since`, what is under way, and what is due in the next two weeks. It is only
 * a draft for the person to edit; '' when there is nothing to say.
 */
export function draftUpdate(options: {
  t: I18n['t'];
  project: Project;
  items: Item[];
  statuses: Status[];
  /** When the last update was posted, or two weeks ago. */
  since: number;
  now?: Date;
}): string {
  const { t, project, since } = options;
  const now = options.now ?? new Date();
  const today = localToday(now);
  const ahead = new Date(now);
  ahead.setDate(ahead.getDate() + AHEAD);
  const until = localToday(ahead);
  const category = new Map(options.statuses.map((s) => [s.id, s.category]));
  const items = options.items.filter((item) => item.project_id === project.id && !item.archived_at);
  const of = (item: Item) => category.get(item.status_id);
  const open = (item: Item) => of(item) !== 'done' && of(item) !== 'cancelled';
  const changed = (item: Item) => Date.parse(item.status_changed_at ?? item.created_at ?? '');

  const finished = items
    .filter((item) => of(item) === 'done' && changed(item) > since)
    .toSorted((a, b) => changed(a) - changed(b));
  const underWay = items
    .filter((item) => of(item) === 'in_progress' || of(item) === 'review')
    .toSorted((a, b) => changed(a) - changed(b));
  const due = items
    .filter((item) => open(item) && item.due_on && item.due_on <= until)
    .toSorted((a, b) => a.due_on!.localeCompare(b.due_on!));

  const line = (item: Item) => {
    const ref = typeof item.number === 'number' ? `${project.key}-${item.number} ` : '';
    const name = `${ref}${item.title}`;
    return `- ${item.due_on && item.due_on < today ? t('updates.draft.overdue', { item: name }) : name}`;
  };
  /** One part of the draft: a heading and its items, or nothing when there are none. */
  const part = (heading: string, list: Item[]): string[] =>
    list.length === 0
      ? []
      : [
          [
            `### ${heading}`,
            '',
            ...list.slice(0, LIMIT).map(line),
            ...(list.length > LIMIT
              ? [`- ${t('updates.draft.more', { count: list.length - LIMIT })}`]
              : []),
          ].join('\n'),
        ];
  return [
    ...part(t('updates.draft.finished'), finished),
    ...part(t('updates.draft.underWay'), underWay),
    ...part(t('updates.draft.due'), due),
  ].join('\n\n');
}
