/**
 * Builds a Meadowboard export document (specs/export.md, `ExportDocument`) from items read
 * out of another tracker, so the server's ordinary import checks and writes them. Nothing
 * here talks to the server; the result goes through `startImport` like any export file.
 */

export type StatusCategory = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done' | 'cancelled';

const CATEGORY_ORDER: StatusCategory[] = [
  'backlog',
  'todo',
  'in_progress',
  'review',
  'done',
  'cancelled',
];

/** One item as another tracker described it. People are names (or emails) as written there. */
/**
 * Guesses a status category from a column's name (a Trello list or an Asana section), in
 * English as most boards are named. A name with no clue makes the first column the backlog and
 * the rest to do.
 */
export function categoryFromName(name: string, index: number): StatusCategory {
  return categoryClue(name) ?? (index === 0 ? 'backlog' : 'todo');
}

/** The status category a name points to, in English, or undefined when it gives no clue. */
export function categoryClue(name: string): StatusCategory | undefined {
  const n = name.trim().toLowerCase();
  if (/^(done|complete|completed|finished|shipped|released|closed)\b/.test(n)) return 'done';
  if (/cancel|won.t|rejected|archive/.test(n)) return 'cancelled';
  if (/review|qa|testing/.test(n)) return 'review';
  if (/doing|progress|working|wip|started/.test(n)) return 'in_progress';
  if (/backlog|ideas|icebox|someday|inbox/.test(n)) return 'backlog';
  if (/^(to ?do|next|up next|ready|planned)\b/.test(n)) return 'todo';
  return undefined;
}

export interface SourceItem {
  /** The other tracker's reference, such as `ENG-12`. */
  ref: string;
  projectKey: string;
  projectName: string;
  number: number;
  title: string;
  body: string;
  /** The status by name; an empty name means the project's default status of the category. */
  status: { name: string; category: StatusCategory };
  /** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: number;
  assignee?: string;
  creator?: string;
  labels: string[];
  cycle?: { key: string; name: string; startsOn: string; endsOn: string };
  release?: string;
  parentRef?: string;
  startOn?: string;
  dueOn?: string;
  estimate?: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  comments: { author?: string; body: string; createdAt: string }[];
}

export interface WorkspacePerson {
  id: string;
  kind: string;
  display_name: string;
  email?: string;
}

export interface BuildContext {
  /** Members of this workspace: people named in the source who match one keep their work. */
  members: WorkspacePerson[];
  /** Whoever imports, credited with items whose author the source doesn't name. */
  importer: WorkspacePerson;
  /** Project keys to use instead of the source's, by source key. */
  keys?: Record<string, string>;
  /** Statuses the source defines, by source project key, kept even when no item uses them. */
  statuses?: Record<string, { name: string; category: StatusCategory }[]>;
  now: string;
  newId: () => string;
}

export interface SourceProject {
  key: string;
  name: string;
  items: number;
}

/** The projects a set of items falls into, in the order they first appear. */
export function projectsOf(items: SourceItem[]): SourceProject[] {
  const projects = new Map<string, SourceProject>();
  for (const it of items) {
    const p = projects.get(it.projectKey);
    if (p) p.items++;
    else projects.set(it.projectKey, { key: it.projectKey, name: it.projectName, items: 1 });
  }
  return [...projects.values()];
}

export const PROJECT_KEY = /^[A-Z][A-Z0-9]{1,9}$/;

/** A valid project key made from another tracker's key, or undefined if there's nothing to use. */
export function projectKey(source: string): string | undefined {
  const key = source
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 10);
  return PROJECT_KEY.test(key) ? key : undefined;
}

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Rank keys in order: `c` starts a three-digit base-62 integer, enough for 238,328 items. */
export function rankAt(index: number): string {
  let rest = index;
  let digits = '';
  for (let i = 0; i < 3; i++) {
    digits = DIGITS[rest % 62] + digits;
    rest = Math.floor(rest / 62);
  }
  return 'c' + digits;
}

const LABEL_COLORS = ['blue', 'green', 'orange', 'purple', 'teal', 'pink', 'yellow', 'red', 'gray'];

function labelColor(name: string): string {
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return LABEL_COLORS[hash % LABEL_COLORS.length]!;
}

const fold = (s: string) => s.trim().toLocaleLowerCase('en');

export function buildDocument(items: SourceItem[], ctx: BuildContext) {
  const { newId, now } = ctx;

  // People: a member whose name or email matches keeps the work; anyone else becomes a
  // name on their work, without access (the server's rule for unknown actors).
  const actors = new Map<
    string,
    { id: string; kind: string; display_name: string; status: string }
  >();
  const people = new Map<string, string>();
  const use = (p: WorkspacePerson) => {
    if (!actors.has(p.id))
      actors.set(p.id, { id: p.id, kind: p.kind, display_name: p.display_name, status: 'active' });
    return p.id;
  };
  const person = (name: string | undefined): string | null => {
    if (!name) return null;
    const key = fold(name);
    const known = people.get(key);
    if (known) return known;
    const member = ctx.members.find(
      (m) =>
        m.kind === 'human' && (fold(m.display_name) === key || (m.email && fold(m.email) === key)),
    );
    const actorId = member ? use(member) : newId();
    if (!member)
      actors.set(actorId, {
        id: actorId,
        kind: 'human',
        display_name: name.trim(),
        status: 'disabled',
      });
    people.set(key, actorId);
    return actorId;
  };
  const importerId = use(ctx.importer);

  const sorted = [...items].sort((a, b) =>
    a.projectKey === b.projectKey ? a.number - b.number : 0,
  );
  const projects = new Map<
    string,
    Record<string, unknown> & { id: string; key: string; name: string; created_at: string }
  >();
  const statuses = new Map<
    string,
    { id: string; project_id: string; name: string; category: StatusCategory }
  >();
  const labels = new Map<string, Record<string, unknown> & { id: string }>();
  const cycles = new Map<string, Record<string, unknown> & { id: string }>();
  const releases = new Map<string, Record<string, unknown> & { id: string }>();
  const itemIds = new Map<string, { id: string; project: string }>();
  const hasCycles = new Set<string>();
  const hasEstimates = new Set<string>();
  const hasReleases = new Set<string>();

  for (const it of sorted) {
    if (projects.has(it.projectKey)) continue;
    const created = sorted
      .filter((x) => x.projectKey === it.projectKey)
      .reduce((min, x) => (x.createdAt < min ? x.createdAt : min), now);
    projects.set(it.projectKey, {
      id: newId(),
      key: ctx.keys?.[it.projectKey] ?? it.projectKey,
      name: it.projectName || it.projectKey,
      visibility: 'workspace',
      description_md: '',
      lead_actor_id: null,
      team_id: null,
      archived_at: null,
      version: 1,
      created_at: created,
      updated_at: now,
    });
  }
  for (const it of sorted) itemIds.set(it.ref, { id: newId(), project: it.projectKey });
  for (const [key, declared] of Object.entries(ctx.statuses ?? {})) {
    const project = projects.get(key);
    if (!project) continue;
    for (const status of declared) {
      const statusKey = `${key}\u0000${fold(status.name)}`;
      if (!statuses.has(statusKey) && status.name.trim())
        statuses.set(statusKey, {
          id: newId(),
          project_id: project.id,
          name: status.name.trim(),
          category: status.category,
        });
    }
  }

  const documentItems = sorted.map((it, index) => {
    const project = projects.get(it.projectKey)!;
    // An empty name means the project's default status of that category.
    const statusKey = it.status.name.trim()
      ? `${it.projectKey}\u0000${fold(it.status.name)}`
      : `${it.projectKey}\u0000\u0000${it.status.category}`;
    let status = statuses.get(statusKey);
    if (!status) {
      status = {
        id: newId(),
        project_id: project.id,
        name: it.status.name.trim(),
        category: it.status.category,
      };
      statuses.set(statusKey, status);
    }
    const labelIds = it.labels
      .map((l) => l.trim())
      .filter(Boolean)
      .map((name) => {
        const key = `${it.projectKey}\u0000${fold(name)}`;
        let label = labels.get(key);
        if (!label) {
          label = {
            id: newId(),
            project_id: project.id,
            name,
            color: labelColor(name),
            version: 1,
          };
          labels.set(key, label);
        }
        return label.id;
      })
      .filter((labelId, index, all) => all.indexOf(labelId) === index);
    let cycleId: string | null = null;
    if (it.cycle) {
      const key = `${it.projectKey}\u0000${it.cycle.key}`;
      let cycle = cycles.get(key);
      if (!cycle) {
        cycle = {
          id: newId(),
          project_id: project.id,
          name: it.cycle.name,
          starts_on: it.cycle.startsOn,
          ends_on: it.cycle.endsOn,
          version: 1,
        };
        cycles.set(key, cycle);
      }
      cycleId = cycle.id;
      hasCycles.add(it.projectKey);
    }
    let releaseId: string | null = null;
    if (it.release) {
      const key = `${it.projectKey}\u0000${fold(it.release)}`;
      let release = releases.get(key);
      if (!release) {
        release = {
          id: newId(),
          project_id: project.id,
          name: it.release.trim(),
          description_md: '',
          starts_on: null,
          target_on: null,
          released_at: null,
          version: 1,
        };
        releases.set(key, release);
      }
      releaseId = release.id;
      hasReleases.add(it.projectKey);
    }
    if (it.estimate !== undefined) hasEstimates.add(it.projectKey);
    const parent = it.parentRef ? itemIds.get(it.parentRef) : undefined;
    return {
      id: itemIds.get(it.ref)!.id,
      project_id: project.id,
      number: it.number,
      title: it.title,
      body_md: it.body,
      status_id: status.id,
      priority: it.priority,
      assignee_actor_id: person(it.assignee),
      cycle_id: cycleId,
      release_id: releaseId,
      // A parent in another project can't be kept: an item's parent is in its own project.
      parent_item_id: parent && parent.project === it.projectKey ? parent.id : null,
      // A start after the due date can't be kept.
      start_on: it.startOn && (!it.dueOn || it.startOn <= it.dueOn) ? it.startOn : null,
      due_on: it.dueOn ?? null,
      estimate: it.estimate ?? null,
      label_ids: labelIds,
      custom_fields: {},
      rank: rankAt(index),
      confidential: false,
      embargo_until: null,
      archived_at: it.archivedAt ?? null,
      version: 1,
      created_by_actor_id: person(it.creator) ?? importerId,
      created_at: it.createdAt,
      updated_at: it.updatedAt,
    };
  });

  const comments = sorted.flatMap((it) =>
    it.comments.map((c) => ({
      id: newId(),
      item_id: itemIds.get(it.ref)!.id,
      parent_comment_id: null,
      author_actor_id: person(c.author) ?? importerId,
      body_md: c.body,
      created_at: c.createdAt,
      reactions: [],
    })),
  );

  // Every project keeps a status in each category but review (specs/data-model.md), so a
  // missing one is added from the default set, under its translated default name.
  type Row = {
    id: string;
    project_id: string;
    name: string | null;
    name_key: string | null;
    category: StatusCategory;
  };
  const rows: Row[] = [...statuses.values()].map((s) =>
    s.name ? { ...s, name_key: null } : { ...s, name: null, name_key: `status.${s.category}` },
  );
  for (const project of projects.values())
    for (const category of CATEGORY_ORDER)
      if (
        category !== 'review' &&
        !rows.some((s) => s.project_id === project.id && s.category === category)
      )
        rows.push({
          id: newId(),
          project_id: project.id,
          name: null,
          name_key: `status.${category}`,
          category,
        });
  // Statuses in workflow order, then in the order they first appeared; positions per project.
  const positions = new Map<string, number>();
  const statusList = rows
    .map((s, seen) => ({ s, seen }))
    .sort(
      (a, b) =>
        CATEGORY_ORDER.indexOf(a.s.category) - CATEGORY_ORDER.indexOf(b.s.category) ||
        a.seen - b.seen,
    )
    .map(({ s }) => {
      const position = positions.get(s.project_id) ?? 0;
      positions.set(s.project_id, position + 1);
      return { ...s, position, version: 1 };
    });

  const projectList = [...projects.entries()].map(([key, p]) => {
    const features = [
      ...(hasCycles.has(key) ? ['cycles'] : []),
      ...(hasReleases.has(key) ? ['releases'] : []),
      ...(hasEstimates.has(key) ? ['estimates'] : []),
    ];
    return {
      ...p,
      features,
      method: hasCycles.has(key) ? 'scrum' : 'kanban',
      state: 'active',
      estimate_scale: 'points',
    };
  });

  return {
    format: 'meadowboard.export',
    format_version: 1,
    exported_at: now,
    seq: 0,
    source: { workspace_id: newId() },
    projects: projectList,
    statuses: statusList,
    labels: [...labels.values()],
    cycles: [...cycles.values()],
    releases: [...releases.values()],
    items: documentItems,
    item_links: [],
    comments,
    attachments: [],
    project_members: [],
    item_access: [],
    proposals: [],
    actors: [...actors.values()],
  };
}

/** `YYYY-MM-DD` from a date or date-time string in any format `Date` reads, else undefined. */
export function dateOnly(value: string): string | undefined {
  const plain = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  if (plain) return plain[1];
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().slice(0, 10);
}

/** An RFC 3339 date-time from a string `Date` reads, else undefined. */
export function dateTime(value: string): string | undefined {
  const text = value.trim();
  if (!text) return undefined;
  // `2024-03-05 14:22:11.123 +00:00` and similar: make it ISO 8601 before parsing.
  const spaced =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i.exec(
      text,
    );
  const given = spaced?.[3] ?? 'Z';
  const zone = /^utc$/i.test(given) ? 'Z' : given.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
  const time = Date.parse(spaced ? `${spaced[1]}T${spaced[2]}${zone}` : text);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}
