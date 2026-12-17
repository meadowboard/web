import { announce } from '@meadowboard/ui';
import { computed, ref, type Ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from '../connection/account.ts';
import { useI18n } from '../i18n/index.ts';
import { isApple, offerUndo } from '../undo.ts';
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
 * What the single-item keys do on a focused row or card outside the list (I, Backspace, E, D,
 * Ctrl+C): assign to me and archive with Undo, copy the reference or link, and the item the
 * rename or due date dialog is open for.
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

  const router = useRouter();
  /**
   * Copies the item's reference ("WEB-12") or its link. An item without a number yet has no
   * reference to share, so its link is copied instead.
   */
  async function copy(item: Item, projectKey: string, what: 'reference' | 'link') {
    const reference =
      what === 'reference' && item.number != null ? `${projectKey}-${item.number}` : undefined;
    const to = router.resolve({ name: 'item', params: { projectKey, itemId: item.id } });
    try {
      await navigator.clipboard.writeText(reference ?? new URL(to.href, location.href).href);
      announce(reference ? t('items.row.referenceCopied', { reference }) : t('item.linkCopied'));
    } catch {
      announce(t('items.row.notCopied'));
    }
  }

  /**
   * Ctrl+C (⌘C) on a focused row or card copies its reference, with Shift its link. Selected
   * text is copied as usual. True when the key was handled.
   */
  function copyKey(event: KeyboardEvent, item: Item, projectKey: string): boolean {
    const command = isApple ? event.metaKey : event.ctrlKey;
    if (!command || event.altKey || event.key.toLowerCase() !== 'c') return false;
    if (window.getSelection()?.isCollapsed === false) return false;
    event.preventDefault();
    void copy(item, projectKey, event.shiftKey ? 'link' : 'reference');
    return true;
  }

  const rename = dialogFor();
  const due = dialogFor();
  return {
    canAssignToMe: computed(() => me.value !== undefined),
    assignToMe,
    archive,
    copy,
    copyKey,
    rename,
    due,
  };
}
