import {
  dateOnly,
  dateTime,
  projectKey,
  type SourceItem,
  type StatusCategory,
} from './document.ts';

/**
 * Reads a Trello board export (Board menu → Print, export and share → Export as JSON). The
 * board becomes one project, each list a status (in board order) and each card an item, with
 * the card's short number as the item number. Labels with names, the first member, start and due dates,
 * descriptions, checklists (as task lists in the description) and comments are kept. Closed
 * cards, and cards on closed lists, are archived.
 */

interface TrelloBoard {
  name?: string;
  lists?: { id: string; name: string; closed?: boolean; pos?: number }[];
  cards?: {
    id: string;
    idShort?: number;
    name?: string;
    desc?: string;
    idList?: string;
    idLabels?: string[];
    idMembers?: string[];
    due?: string | null;
    start?: string | null;
    closed?: boolean;
    pos?: number;
    dateLastActivity?: string;
    idChecklists?: string[];
  }[];
  labels?: { id: string; name?: string }[];
  members?: { id: string; fullName?: string; username?: string }[];
  checklists?: {
    id: string;
    name?: string;
    checkItems?: { name?: string; state?: string; pos?: number }[];
  }[];
  actions?: {
    type?: string;
    date?: string;
    idMemberCreator?: string;
    memberCreator?: { fullName?: string };
    data?: { text?: string; card?: { id?: string } };
  }[];
}

export function isTrello(value: unknown): value is TrelloBoard {
  const board = value as TrelloBoard | null;
  return (
    typeof board === 'object' &&
    board !== null &&
    Array.isArray(board.cards) &&
    Array.isArray(board.lists)
  );
}

/** Trello ids start with the creation time in seconds, as eight hex digits. */
function createdAt(id: string): string | undefined {
  const seconds = Number.parseInt(id.slice(0, 8), 16);
  return Number.isFinite(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : undefined;
}

function category(name: string, index: number): StatusCategory {
  const n = name.trim().toLowerCase();
  if (/^(done|complete|completed|finished|shipped|released|closed)\b/.test(n)) return 'done';
  if (/cancel|won.t|rejected|archive/.test(n)) return 'cancelled';
  if (/review|qa|testing/.test(n)) return 'review';
  if (/doing|progress|working|wip|started/.test(n)) return 'in_progress';
  if (/backlog|ideas|icebox|someday|inbox/.test(n)) return 'backlog';
  if (/^(to ?do|next|up next|ready|planned)\b/.test(n)) return 'todo';
  return index === 0 ? 'backlog' : 'todo';
}

export function readTrello(board: TrelloBoard, options: { now: string; boardName: string }) {
  const name = board.name?.trim() || options.boardName;
  const key = projectKey(name) ?? projectKey(options.boardName) ?? 'BOARD';
  const lists = new Map(
    (board.lists ?? [])
      .toSorted((a, b) => (a.pos ?? 0) - (b.pos ?? 0))
      .map((list, index) => [list.id, { ...list, category: category(list.name, index) }]),
  );
  const labels = new Map((board.labels ?? []).map((l) => [l.id, l.name?.trim() ?? '']));
  const members = new Map(
    (board.members ?? []).map((m) => [m.id, m.fullName?.trim() || m.username || '']),
  );
  const checklists = new Map((board.checklists ?? []).map((c) => [c.id, c]));
  const comments = new Map<string, SourceItem['comments']>();
  for (const action of board.actions ?? []) {
    const cardId = action.data?.card?.id;
    const text = action.data?.text?.trim();
    const at = action.date ? dateTime(action.date) : undefined;
    if (action.type !== 'commentCard' || !cardId || !text || !at) continue;
    const author =
      members.get(action.idMemberCreator ?? '') || action.memberCreator?.fullName || undefined;
    comments.set(cardId, [...(comments.get(cardId) ?? []), { author, body: text, createdAt: at }]);
  }

  const items: SourceItem[] = [];
  let skipped = 0;
  const used = new Set<number>();
  let next = Math.max(0, ...(board.cards ?? []).map((c) => c.idShort ?? 0)) + 1;
  for (const card of (board.cards ?? []).toSorted((a, b) => (a.pos ?? 0) - (b.pos ?? 0))) {
    const list = lists.get(card.idList ?? '');
    const title = card.name?.trim();
    if (!list || !title) {
      skipped++;
      continue;
    }
    const number =
      card.idShort && card.idShort > 0 && !used.has(card.idShort) ? card.idShort : next++;
    used.add(number);
    const created = createdAt(card.id) ?? options.now;
    const tasks = (card.idChecklists ?? []).flatMap((id) => {
      const checklist = checklists.get(id);
      if (!checklist) return [];
      const lines = (checklist.checkItems ?? [])
        .toSorted((a, b) => (a.pos ?? 0) - (b.pos ?? 0))
        .map((c) => `- [${c.state === 'complete' ? 'x' : ' '}] ${c.name?.trim() ?? ''}`);
      return [
        checklist.name?.trim()
          ? `**${checklist.name.trim()}**\n\n${lines.join('\n')}`
          : lines.join('\n'),
      ];
    });
    const body = [card.desc?.trim() ?? '', ...tasks].filter(Boolean).join('\n\n');
    items.push({
      ref: card.id,
      projectKey: key,
      projectName: name,
      number,
      title,
      body,
      status: { name: list.name, category: list.category },
      priority: 0,
      assignee: (card.idMembers ?? []).map((m) => members.get(m)).find(Boolean),
      labels: (card.idLabels ?? []).map((l) => labels.get(l) ?? '').filter(Boolean),
      startOn: card.start ? dateOnly(card.start) : undefined,
      dueOn: card.due ? dateOnly(card.due) : undefined,
      createdAt: created,
      updatedAt: (card.dateLastActivity && dateTime(card.dateLastActivity)) || created,
      archivedAt: card.closed || list.closed ? options.now : undefined,
      comments: (comments.get(card.id) ?? []).toSorted((a, b) =>
        a.createdAt < b.createdAt ? -1 : 1,
      ),
    });
  }
  // Every open list is a status, even one without cards.
  const statuses = {
    [key]: [...lists.values()]
      .filter((list) => !list.closed)
      .map((list) => ({ name: list.name, category: list.category })),
  };
  return { items, skipped, statuses };
}
