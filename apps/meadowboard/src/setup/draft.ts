import { computed, ref, watch, type Ref } from 'vue';
import {
  getChangeSet,
  previewChangeSet,
  type ChangeSet,
  type ChangeSetPreview,
} from '../connection/change-sets.ts';
import {
  getConfig,
  getConfigSchema,
  type ConfigSchema,
  type WorkspaceConfig,
} from '../connection/config.ts';
import { canApplyChanges, useMe } from '../connection/me.ts';
import { useI18n } from '../i18n/index.ts';
import { describeChangeSet, type DescribedChanges } from '../changes/describe.ts';
import { useRecords, useServerEvents, type Actor } from '../workspace/index.ts';

export interface AssistantDraft {
  set: Ref<ChangeSet | undefined>;
  described: Ref<DescribedChanges | undefined>;
  /** The set or its preview is being loaded. */
  loading: Ref<boolean>;
}

/**
 * The change set the assistant drafts, with a preview, reloaded whenever `revision` changes
 * (after every answer) and when the set changes elsewhere.
 */
export function useAssistantDraft(
  changeSetId: () => string | undefined,
  revision: () => unknown,
): AssistantDraft {
  const i18n = useI18n();
  const me = useMe();
  const actors = useRecords<Actor>('actor');
  const set = ref<ChangeSet>();
  const preview = ref<ChangeSetPreview>();
  const config = ref<WorkspaceConfig>();
  const schema = ref<ConfigSchema>();
  const loading = ref(false);
  let run = 0;

  async function load() {
    const id = changeSetId();
    const current = ++run;
    if (!id) {
      set.value = undefined;
      preview.value = undefined;
      loading.value = false;
      return;
    }
    loading.value = true;
    const [s, c, sc] = await Promise.all([
      getChangeSet(id),
      getConfig(),
      schema.value ? undefined : getConfigSchema(),
    ]);
    if (current !== run) return;
    if (c.kind === 'ok') config.value = c.value;
    if (sc?.kind === 'ok') schema.value = sc.value;
    if (s.kind === 'problem') {
      loading.value = false;
      return;
    }
    if (set.value?.id !== s.value.id) preview.value = undefined;
    set.value = s.value;
    if (s.value.status === 'open') {
      const p = await previewChangeSet(id, fetch, i18n.locale.value);
      if (current !== run) return;
      // A failed preview keeps the last one; the steps alone still describe the set.
      if (p.kind === 'ok') preview.value = p.value;
    } else preview.value = undefined;
    loading.value = false;
  }

  watch([changeSetId, revision], () => void load(), { immediate: true });
  useServerEvents(
    (event) => event.type.startsWith('change_set.') && event.subject.id === changeSetId(),
    () => void load(),
  );

  const described = computed(() => {
    if (!set.value) return undefined;
    const byId = new Map(actors.value.map((a) => [a.id, a]));
    return describeChangeSet(set.value.steps, preview.value, config.value, schema.value, {
      t: (key, values) => i18n.t(key, values),
      has: (key) => i18n.has(key),
      n: (value) => i18n.n(value),
      list: (items) => i18n.list(items),
      actorName: (id) => byId.get(id)?.display_name,
      canApply: canApplyChanges(me.value),
    });
  });

  return { set, described, loading };
}
