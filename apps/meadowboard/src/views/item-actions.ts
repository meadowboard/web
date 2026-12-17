import { announce } from '@meadowboard/ui';
import { computed, ref, type Ref } from 'vue';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { offerUndo } from '../undo.ts';
import { useEngine, useRecords, type Actor, type Item } from '../workspace/index.ts';

/** An item a dialog is open for, and the `v-model:open` that closes it. */
function dialogFor(): { item: Ref<Item | undefined>; open: Ref<boolean> } {
  const item = ref<Item>();
  const open = computed({
    get: () => item.value !== undefined,
    set: (isOpen: boolean) => {
      if (!isOpen) item.value = undefined;
    },
  });
  return { item, open };
}

/**
 * What the single-item keys do on a focused row or card outside the list (I, Backspace, E, D):
 * assign to me and archive with Undo, and the item the rename or due date dialog is open for.
 */
export function useItemActions() {
  const i18n = useI18n();
  const t: typeof i18n.t = (...args) => i18n.t(...args);
  const engine = useEngine();
  const account = useAccount();
  const actors = useRecords<Actor>('actor');
  const me = computed(() => actors.value.find((a) => a.id === account?.account.actorId));

  /** Sends the confirmed version, so the server can detect a conflicting change. */
  const baseOf = (item: Item) => {
    const confirmed = engine.getConfirmed('item', item.id);
    return typeof confirmed?.version === 'number'
      ? { base: { item_version: confirmed.version } }
      : {};
  };

  /** Applies a change, offers Undo for it, and Redo applies it again. */
  async function withUndo(message: string, apply: () => Promise<unknown>, undo: () => unknown) {
    const offer = () =>
      offerUndo(t, message, {
        undo: async () => {
          await undo();
        },
        redo: async () => {
          await apply();
          offer();
        },
      });
    await apply();
    offer();
  }

  async function assignToMe(item: Item) {
    const person = me.value;
    if (!person) return;
    const before = item.assignee_actor_id ?? null;
    if (before === person.id) {
      announce(t('items.bulk.assigned', { count: 0, name: person.display_name }));
      return;
    }
    await withUndo(
      t('items.bulk.assigned', { count: 1, name: person.display_name }),
      () =>
        engine.mutate('assign', { item_id: item.id, assignee_actor_id: person.id }, baseOf(item)),
      () => engine.mutate('assign', { item_id: item.id, assignee_actor_id: before }),
    );
  }

  async function archive(item: Item) {
    await withUndo(
      t('items.bulk.archived', { count: 1 }),
      () => engine.mutate('archiveItem', { item_id: item.id }, baseOf(item)),
      () => engine.mutate('unarchiveItem', { item_id: item.id }),
    );
  }

  const rename = dialogFor();
  const due = dialogFor();
  return {
    canAssignToMe: computed(() => me.value !== undefined),
    assignToMe,
    archive,
    rename,
    due,
  };
}
