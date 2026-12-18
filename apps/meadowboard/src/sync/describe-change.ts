import type { Mutation } from '@meadowboard/sync-core';
import type { I18n } from '../i18n/index.ts';
import { statusName } from '../views/status-name.ts';
import type { Actor, Item, Project, Status } from '../workspace/index.ts';

/** The records a description looks names up in. */
export interface ChangeLookups {
  items: ReadonlyMap<string, Item>;
  projects: ReadonlyMap<string, Project>;
  statuses: ReadonlyMap<string, Status>;
  actors: ReadonlyMap<string, Actor>;
}

/** Mutations on one item described by a sentence that only names the item. */
const ITEM_SENTENCES: Record<string, string> = {
  updateItemFields: 'sync.change.updateItemFields',
  moveItem: 'sync.change.moveItem',
  archiveItem: 'sync.change.archiveItem',
  unarchiveItem: 'sync.change.unarchiveItem',
  addComment: 'sync.change.addComment',
  addLabel: 'sync.change.addLabel',
  removeLabel: 'sync.change.removeLabel',
};

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/**
 * A change waiting to sync, in words: "Set the status of WEB-12 to Done". Items are named by
 * their reference, or by their title while they have no number yet. A change this doesn't know
 * is named by its item when it has one, and generically otherwise.
 */
export function describeChange(mutation: Mutation, i18n: I18n, lookups: ChangeLookups): string {
  const { t } = i18n;
  const { name, args } = mutation;
  if (name === 'createItem') {
    const title = str(args.title);
    return title ? t('sync.change.createItem', { title }) : t('sync.change.other');
  }
  if (name === 'setPreferences') return t('sync.change.setPreferences');
  const itemId = str(args.item_id);
  const item = itemId ? lookups.items.get(itemId) : undefined;
  if (!item) return t('sync.change.other');
  const project = lookups.projects.get(item.project_id);
  const ref = item.number != null && project ? `${project.key}-${String(item.number)}` : item.title;
  switch (name) {
    case 'setStatus': {
      const status = lookups.statuses.get(str(args.status_id) ?? '');
      return t('sync.change.setStatus', { item: ref, status: statusName(i18n, status) });
    }
    case 'assign': {
      const assignee = str(args.assignee_actor_id);
      if (!assignee) return t('sync.change.unassign', { item: ref });
      const actor = lookups.actors.get(assignee);
      return actor
        ? t('sync.change.assign', { item: ref, assignee: actor.display_name })
        : t('sync.change.otherItem', { item: ref });
    }
    default: {
      const key = ITEM_SENTENCES[name] ?? 'sync.change.otherItem';
      return t(key, { item: ref });
    }
  }
}
