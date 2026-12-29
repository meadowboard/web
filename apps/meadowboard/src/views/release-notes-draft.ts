import type { Item, Project, Release, Status } from '../workspace/index.ts';

/**
 * A starting point for a release's notes, in Markdown: one line for each item of the release
 * with a status in the `done` category, in the order they were finished, with its reference.
 * It is only a draft for the person to edit; '' when the release has nothing finished.
 */
export function draftReleaseNotes(options: {
  project: Project;
  release: Release;
  items: Item[];
  statuses: Status[];
}): string {
  const { project, release } = options;
  const done = new Set(options.statuses.filter((s) => s.category === 'done').map((s) => s.id));
  const finished = (item: Item) => Date.parse(item.status_changed_at ?? item.created_at ?? '') || 0;
  return options.items
    .filter(
      (item) => item.release_id === release.id && !item.archived_at && done.has(item.status_id),
    )
    .sort((a, b) => finished(a) - finished(b) || (a.number ?? 0) - (b.number ?? 0))
    .map((item) =>
      typeof item.number === 'number'
        ? `- ${item.title} (${project.key}-${item.number})`
        : `- ${item.title}`,
    )
    .join('\n');
}
