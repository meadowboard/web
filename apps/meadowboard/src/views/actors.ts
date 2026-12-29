import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { type Actor, useRecords } from '../workspace/index.ts';

export const ACTOR_KINDS = ['human', 'agent', 'app'] as const;

/**
 * Whether this client knows the kind of an actor. A newer server may send others
 * (`specs/api-conventions.md`): they are shown by name alone, without a kind, and are left out of
 * the lists people are picked from.
 */
export const isKnownKind = (kind: string): kind is Actor['kind'] =>
  (ACTOR_KINDS as readonly string[]).includes(kind);

/**
 * All actors, and the ones to pick from: grouped by kind (people, agents, apps), sorted by name in
 * the UI locale, without the people whose data was erased.
 */
export function useActorGroups() {
  const i18n = useI18n();
  const actors = useRecords<Actor>('actor');
  const groups = computed(() => {
    const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
    return ACTOR_KINDS.map((kind) => ({
      kind,
      actors: actors.value
        .filter((actor) => actor.kind === kind && !actor.erased)
        .toSorted((a, b) => collator.compare(a.display_name, b.display_name)),
    }));
  });
  const byId = computed(() => new Map(actors.value.map((actor) => [actor.id, actor])));
  return { actors, groups, byId };
}
