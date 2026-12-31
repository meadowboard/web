<script setup lang="ts">
import { announce, MbButton, MbHelpTip } from '@meadowboard/ui';
import { computed, ref, shallowRef, useId } from 'vue';
import { useI18n } from '../i18n/index.ts';
import { formattingLocale } from '../i18n/locales.ts';
import { uuidv7 } from '@meadowboard/sync-core';
import { useEngine, useRecords, type Project, type Status } from '../workspace/index.ts';
import { useActorGroups } from './actors.ts';
import { useItemLabels } from './labels.ts';
import { MAX_ROWS, planImport, type ImportPlan, type Unmatched } from './project-import.ts';
import ShowMore from './ShowMore.vue';
import { useShowMore } from './show-more.ts';
import { statusName } from './status-name.ts';

/**
 * Adds an item for each row of a CSV file to this project. The file is read in the browser and
 * shown as a count, with the values that match nothing here; the items are created only when
 * the person confirms, as ordinary `createItem` mutations.
 */
const props = defineProps<{ project: Project }>();
const i18n = useI18n();
const { t } = i18n;
const engine = useEngine();
const id = useId();

const allStatuses = useRecords<Status>('status');
const { byProject } = useItemLabels();
const { groups } = useActorGroups();

// Not deep-reactive: the planned args go to the mutation queue, which clones them.
const plan = shallowRef<ImportPlan>();
const fileName = ref('');
const busy = ref(false);
const result = ref('');
const input = ref<HTMLInputElement>();
const { shown, next, more } = useShowMore(10);

const ready = computed(() => (plan.value?.kind === 'ready' ? plan.value : undefined));
const problem = computed(() => {
  if (plan.value?.kind === 'noTitle') return t('settings.import.noTitle');
  if (plan.value?.kind === 'tooMany')
    return t('settings.import.tooMany', { rows: plan.value.rows, max: MAX_ROWS });
  if (ready.value && ready.value.items.length === 0) return t('settings.import.empty');
  return undefined;
});

async function pick(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  plan.value = undefined;
  result.value = '';
  fileName.value = file?.name ?? '';
  if (!file) return;
  const text = await file.text();
  if (fileName.value !== file.name) return;
  plan.value = planImport(text, {
    statuses: allStatuses.value.filter((s) => s.project_id === props.project.id),
    statusName: (status) => statusName(i18n, status),
    labels: byProject(props.project.id),
    people: groups.value.find((g) => g.kind === 'human')?.actors ?? [],
  });
}

function unmatchedText(entry: Unmatched): string {
  const lines = new Intl.ListFormat(formattingLocale(i18n.locale.value), {
    type: 'conjunction',
  }).format(entry.lines.slice(0, 5).map(String));
  return t(`settings.import.unmatched.${entry.kind}`, {
    value: entry.value,
    lines,
    count: entry.lines.length,
    more: Math.max(0, entry.lines.length - 5),
  });
}

async function add() {
  const current = ready.value;
  if (!current || busy.value) return;
  busy.value = true;
  try {
    for (const { line: _line, ...args } of current.items)
      await engine.mutate('createItem', {
        item_id: uuidv7(),
        project_id: props.project.id,
        ...args,
      });
  } finally {
    busy.value = false;
  }
  result.value = t('settings.import.added', {
    count: current.items.length,
    project: props.project.key,
  });
  announce(result.value);
  plan.value = undefined;
  if (input.value) input.value.value = '';
}
</script>

<template>
  <section class="import" :aria-labelledby="`${id}-heading`">
    <div class="section-head">
      <div class="with-help">
        <h2 :id="`${id}-heading`">{{ t('settings.import.heading') }}</h2>
        <MbHelpTip
          :label="t('help.about', { topic: t('settings.import.heading') })"
          :text="t('settings.import.help')"
        />
      </div>
    </div>
    <div class="field">
      <label :for="`${id}-file`">{{ t('settings.import.file') }}</label>
      <input
        :id="`${id}-file`"
        ref="input"
        type="file"
        accept="text/csv,.csv"
        :aria-describedby="problem ? `${id}-problem` : undefined"
        @change="pick"
      />
    </div>
    <p v-if="problem" :id="`${id}-problem`" class="problem" role="alert">{{ problem }}</p>
    <template v-else-if="ready">
      <p class="found">
        {{ t('settings.import.found', { count: ready.items.length }) }}
        <template v-if="ready.skipped">
          {{ t('settings.import.skipped', { count: ready.skipped }) }}
        </template>
      </p>
      <template v-if="ready.unmatched.length > 0">
        <p :id="`${id}-unmatched`" class="unmatched-intro">
          {{ t('settings.import.unmatchedIntro') }}
        </p>
        <ul class="unmatched" :aria-labelledby="`${id}-unmatched`">
          <li
            v-for="entry in shown(ready.unmatched)"
            :key="`${entry.kind}:${entry.value}`"
            tabindex="-1"
          >
            {{ unmatchedText(entry) }}
          </li>
        </ul>
        <ShowMore :count="next(ready.unmatched)" @more="more()" />
      </template>
      <div class="actions">
        <MbButton variant="secondary" :disabled="busy" @click="add">{{
          t('settings.import.add', { count: ready.items.length })
        }}</MbButton>
      </div>
    </template>
    <p v-if="result" class="result">{{ result }}</p>
  </section>
</template>

<style scoped>
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--mb-space-3);
  margin-block-end: var(--mb-space-3);
}

.section-head h2 {
  margin: 0;
}

.field {
  display: grid;
  gap: var(--mb-space-1);
  max-inline-size: 40rem;
}

.field label {
  font-weight: 600;
}

.field input {
  min-block-size: var(--mb-control-md);
}

.found,
.unmatched-intro,
.result {
  max-inline-size: 40rem;
  margin-block: var(--mb-space-3) 0;
}

.unmatched {
  margin-block: var(--mb-space-1) 0;
  padding-inline-start: var(--mb-space-5);
  color: var(--mb-color-text-muted);
}

.unmatched li {
  overflow-wrap: anywhere;
}

.actions {
  margin-block-start: var(--mb-space-3);
}

.problem {
  margin: var(--mb-space-2) 0 0;
  color: var(--mb-color-danger);
}
</style>
