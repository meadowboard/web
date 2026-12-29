import { type MaybeRefOrGetter } from 'vue';
import type { I18n } from '../i18n/index.ts';
import { offerUndo } from '../undo.ts';
import { useEngine, useRecords, type Cycle, type Item, type Status } from '../workspace/index.ts';
import { useProjectCycles } from './cycles.ts';

/**
 * Moving a cycle's unfinished items on to the project's next cycle, as teams do when a cycle
 * ends. Done and cancelled items stay in the cycle they were finished in, so velocity keeps
 * counting them there.
 */
export function useCarryOver(projectId: MaybeRefOrGetter<string | undefined>, t: I18n['t']) {
  const engine = useEngine();
  const cycles = useProjectCycles(projectId);
  const items = useRecords<Item>('item');
  const statuses = useRecords<Status>('status');

  /** The cycle that starts next after `cycle`, which unfinished work moves on to. */
  function nextCycle(cycle: Cycle): Cycle | undefined {
    return cycles.value.find((c) => c.starts_on > cycle.starts_on);
  }

  /** The items of a cycle that are neither done nor cancelled. */
  function openItems(cycle: Cycle): Item[] {
    const closed = new Set(
      statuses.value
        .filter((s) => s.category === 'done' || s.category === 'cancelled')
        .map((s) => s.id),
    );
    return items.value.filter(
      (item) => item.cycle_id === cycle.id && !item.archived_at && !closed.has(item.status_id),
    );
  }

  /** Moves the cycle's open items to the next cycle, with one Undo for all of them. */
  async function carryOver(cycle: Cycle) {
    const next = nextCycle(cycle);
    if (!next) return;
    const moving = openItems(cycle);
    const move = async (cycleId: string) => {
      for (const item of moving) {
        const confirmed = engine.getConfirmed('item', item.id);
        await engine.mutate(
          'updateItemFields',
          { item_id: item.id, fields: { cycle_id: cycleId } },
          typeof confirmed?.version === 'number'
            ? { base: { item_version: confirmed.version } }
            : {},
        );
      }
    };
    const message = t('settings.cycles.carriedOver', { count: moving.length, name: next.name });
    const offer = () =>
      offerUndo(t, message, {
        undo: async () => {
          for (const item of moving)
            await engine.mutate('updateItemFields', {
              item_id: item.id,
              fields: { cycle_id: cycle.id },
            });
        },
        redo: async () => {
          await move(next.id);
          offer();
        },
      });
    await move(next.id);
    offer();
  }

  return { nextCycle, openItems, carryOver };
}
