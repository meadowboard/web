import type { ActorKind } from '@meadowboard/sync-core';
import { onScopeDispose, shallowRef, type Ref } from 'vue';
import { useEngine, useServerEvents } from '../workspace/index.ts';

/** How long the fill of a row someone else changed takes to fade. */
export const REMOTE_FADE_MS = 1200;
/** How long the bar that replaces the fade with reduced motion stays. */
export const REMOTE_BAR_MS = 3000;

/** Whether motion is reduced, by the Motion preference or by the system. */
export function motionReduced(root: HTMLElement = document.documentElement): boolean {
  const chosen = root.dataset.motion;
  if (chosen === 'reduced' || chosen === 'off') return true;
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * The items someone else changed while they are shown, each with the kind of actor who changed
 * it, for as long as the row shows it (`data-remote-change` in app.css). Changes made by the
 * signed-in person, on this device or another, are not marked.
 */
export function useRemoteChanges(): Readonly<Ref<ReadonlyMap<string, ActorKind>>> {
  const engine = useEngine();
  const changed = shallowRef<ReadonlyMap<string, ActorKind>>(new Map());
  // Each mark lasts from its latest change: an older timer leaves a newer mark alone.
  const latest = new Map<string, number>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let count = 0;
  useServerEvents(
    (event) => event.subject.kind === 'item' && !event.own && event.actor.id !== engine.actorId,
    (events) => {
      const next = new Map(changed.value);
      const marked = new Map<string, number>();
      for (const event of events) {
        next.set(event.subject.id, event.actor.kind);
        marked.set(event.subject.id, ++count);
        latest.set(event.subject.id, count);
      }
      changed.value = next;
      const timer = setTimeout(
        () => {
          timers.delete(timer);
          const after = new Map(changed.value);
          for (const [id, mark] of marked) {
            if (latest.get(id) !== mark) continue;
            latest.delete(id);
            after.delete(id);
          }
          changed.value = after;
        },
        motionReduced() ? REMOTE_BAR_MS : REMOTE_FADE_MS,
      );
      timers.add(timer);
    },
  );
  onScopeDispose(() => timers.forEach(clearTimeout));
  return changed;
}
