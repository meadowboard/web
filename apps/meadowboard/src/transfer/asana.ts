import {
  categoryFromName,
  dateOnly,
  dateTime,
  projectKey,
  type SourceItem,
  type StatusCategory,
} from './document.ts';

/**
 * Reads an Asana project exported as JSON (project menu → Export or sync → JSON). The export
 * holds the project's tasks in the shape of Asana's API (`{ "data": [task, …] }`). The project
 * becomes one Meadowboard project, its sections become statuses in the order they first appear,
 * and each task becomes an item, numbered in the order the tasks were created. Subtasks become
 * child items. Tags become labels and a "Priority" custom field sets the priority. A completed
 * task outside a section that reads as done moves to the first done section (or the project's
 * done status), and an open task in a done section to the first to-do one. Asana's export has
 * no comments.
 */

interface AsanaRef {
  gid?: string;
  name?: string;
}

interface AsanaTask {
  gid: string;
  name?: string;
  resource_subtype?: string;
  notes?: string;
  completed?: boolean;
  completed_at?: string | null;
  created_at?: string;
  modified_at?: string;
  due_on?: string | null;
  due_at?: string | null;
  start_on?: string | null;
  assignee?: AsanaRef | null;
  tags?: AsanaRef[];
  memberships?: { project?: AsanaRef; section?: AsanaRef | null }[];
  projects?: AsanaRef[];
  parent?: AsanaRef | null;
  subtasks?: unknown[];
  custom_fields?: { name?: string; enum_value?: { name?: string } | null }[];
}

const isTask = (value: unknown): value is AsanaTask =>
  typeof value === 'object' && value !== null && typeof (value as AsanaTask).gid === 'string';

export function isAsana(value: unknown): value is { data: AsanaTask[] } {
  const data = (value as { data?: unknown } | null)?.data;
  return Array.isArray(data) && data.length > 0 && data.every(isTask);
}

const PRIORITIES: [RegExp, number][] = [
  [/urgent|critical|highest|^p0$/i, 1],
  [/high|^p1$/i, 2],
  [/medium|normal|^p2$/i, 3],
  [/low|^p3$/i, 4],
];

function priorityOf(task: AsanaTask): number {
  const field = task.custom_fields?.find((f) => f.name?.trim().toLowerCase() === 'priority');
  const value = field?.enum_value?.name?.trim() ?? '';
  return PRIORITIES.find(([pattern]) => pattern.test(value))?.[1] ?? 0;
}

export function readAsana(
  exported: { data: AsanaTask[] },
  options: { now: string; projectName: string },
) {
  // Every task once, subtasks after their parents, wherever the export nests them.
  const tasks = new Map<string, AsanaTask & { parentGid?: string }>();
  const visit = (task: AsanaTask, parentGid?: string) => {
    if (tasks.has(task.gid)) return;
    tasks.set(task.gid, { ...task, parentGid: parentGid ?? task.parent?.gid ?? undefined });
    for (const sub of task.subtasks ?? []) if (isTask(sub)) visit(sub, task.gid);
  };
  for (const task of exported.data) visit(task);

  // The project most tasks belong to is the one exported.
  const counts = new Map<string, number>();
  for (const task of tasks.values())
    for (const m of task.memberships ?? [])
      if (m.project?.name?.trim())
        counts.set(m.project.name.trim(), (counts.get(m.project.name.trim()) ?? 0) + 1);
  const name =
    [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? options.projectName.trim() ?? '';
  const key = projectKey(name) ?? projectKey(options.projectName) ?? 'ASANA';
  const sectionOf = (task: AsanaTask) =>
    (
      task.memberships?.find((m) => m.project?.name?.trim() === name) ?? task.memberships?.[0]
    )?.section?.name?.trim() ?? '';

  const sections: { name: string; category: StatusCategory }[] = [];
  for (const task of exported.data) {
    const section = sectionOf(task);
    if (section && !sections.some((s) => s.name === section))
      sections.push({ name: section, category: categoryFromName(section, sections.length) });
  }

  const items: SourceItem[] = [];
  let skipped = 0;
  const kept = [...tasks.values()].filter((task) => {
    const ok = Boolean(task.name?.trim()) && task.resource_subtype !== 'section';
    if (!ok) skipped++;
    return ok;
  });
  const created = (task: AsanaTask) =>
    (task.created_at && dateTime(task.created_at)) || options.now;
  const order = kept.toSorted((a, b) => (created(a) < created(b) ? -1 : 1));
  const numbers = new Map(order.map((task, index) => [task.gid, index + 1]));
  for (const task of kept) {
    // A subtask has no section of its own; it shares its top parent's.
    let top: typeof task | undefined = task;
    while (top?.parentGid && tasks.has(top.parentGid)) top = tasks.get(top.parentGid);
    const sectionName = sectionOf(task) || (top ? sectionOf(top) : '');
    const section = sections.find((s) => s.name === sectionName);
    const finished = section?.category === 'done' || section?.category === 'cancelled';
    // A completed task outside a done section goes to the first done section, or the project's
    // done status; an open task in a done or cancelled section goes to the first to-do one.
    const status = task.completed
      ? finished
        ? section!
        : (sections.find((s) => s.category === 'done') ?? { name: '', category: 'done' as const })
      : section && !finished
        ? section
        : (sections.find((s) => s.category === 'todo') ?? { name: '', category: 'todo' as const });
    const at = created(task);
    const start = task.start_on ? dateOnly(task.start_on) : undefined;
    const due = task.due_on
      ? dateOnly(task.due_on)
      : task.due_at
        ? dateOnly(task.due_at)
        : undefined;
    items.push({
      ref: task.gid,
      projectKey: key,
      projectName: name || options.projectName,
      number: numbers.get(task.gid)!,
      title: task.name!.trim(),
      body: task.notes?.trim() ?? '',
      status,
      priority: priorityOf(task),
      assignee: task.assignee?.name?.trim() || undefined,
      labels: (task.tags ?? []).map((tag) => tag.name?.trim() ?? '').filter(Boolean),
      parentRef: task.parentGid && numbers.has(task.parentGid) ? task.parentGid : undefined,
      startOn: start && due && start > due ? undefined : start,
      dueOn: due,
      createdAt: at,
      updatedAt: (task.modified_at && dateTime(task.modified_at)) || at,
      comments: [],
    });
  }
  return { items, skipped, statuses: { [key]: sections } };
}
