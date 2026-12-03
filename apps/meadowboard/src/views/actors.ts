import { computed } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { type Actor, useRecords } from '../workspace/index.ts';

export const ACTOR_KINDS = ['human', 'agent', 'app'] as const;

/** All actors, grouped by kind (people, agents, apps) and sorted by name in the UI locale. */
export function useActorGroups() {
  const i18n = useI18n();
  const actors = useRecords<Actor>('actor');
  const groups = computed(() => {
    const collator = new Intl.Collator(formattingLocale(i18n.locale.value));
    return ACTOR_KINDS.map((kind) => ({
      kind,
      actors: actors.value
        .filter((actor) => actor.kind === kind)
        .toSorted((a, b) => collator.compare(a.display_name, b.display_name)),
    }));
  });
  const byId = computed(() => new Map(actors.value.map((actor) => [actor.id, actor])));
  return { actors, groups, byId };
}
